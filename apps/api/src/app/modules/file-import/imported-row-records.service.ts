import {Injectable, NotFoundException} from '@nestjs/common';
import {type EntityManager, Raw} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BATCH_WRITE_CHUNK_SIZE, chunkArray} from '@modules/banking/banking.utils';
import {restoreRows, whileTransactionExistsSql} from '@modules/banking/join-undo/restore-rows';
import {BANK_CONNECTION_PROVIDERS} from '@modules/banking/services/banking-sync.constants';
import {
	AccountImportCoverage,
	AccountRecordsCopy,
	ImportedRowQuestion,
	ImportedRowRecords,
	ImportedRowRecordsRegistry,
	RemovedImportedRow,
	StatementClosingBalance,
} from '@modules/banking/services/imported-row-records';

import {BankImport} from './bank-import.entity';
import {BANK_IMPORT_NOT_FOUND} from './bank-import.service';
import type {NormalizedRow} from './parsers/parse-result';

@Injectable()
export class ImportedRowRecordsService implements ImportedRowRecords {
	// Registered as the provider is made, before any lifecycle hook starts the queue workers whose syncs use it.
	constructor(registry: ImportedRowRecordsRegistry) {
		registry.register(this);
	}

	async findKeptByOwner(
		manager: EntityManager,
		ownerId: Account['id'],
		transactionIds: readonly string[],
	): Promise<Set<string>> {
		if (transactionIds.length === 0) return new Set();
		const kept: Array<{id: string}> = await manager.query(
			`SELECT DISTINCT answered."resolvedTransactionId" AS "id" FROM "bank_import_doubtful_rows" answered
			INNER JOIN "bank_imports" bank_import ON bank_import."id" = answered."importId"
			WHERE answered."resolvedTransactionId" = ANY($1::uuid[]) AND answered."resolution" = 'new'
				AND bank_import."accountId" = $2`,
			[transactionIds, ownerId],
		);
		return new Set(kept.map(({id}) => id));
	}

	async recordTakenOver(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		transactionIds: readonly string[],
	): Promise<void> {
		if (transactionIds.length === 0) return;
		const [removed]: [Array<{importId: string}>, number] = await manager.query(
			`DELETE FROM "bank_import_doubtful_rows" doubtful
			USING "bank_imports" bank_import
			WHERE doubtful."importedTransactionId" = ANY($1::uuid[]) AND doubtful."bankAccountId" = $2
				AND doubtful."resolution" IS NULL
				AND bank_import."id" = doubtful."importId" AND bank_import."accountId" = $3
			RETURNING doubtful."importId"`,
			[transactionIds, bankAccountId, ownerId],
		);
		for (const {importId} of removed) await this.changeDoubtfulCount(manager, ownerId, importId, -1);
	}

	async askAbout(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		questions: readonly ImportedRowQuestion[],
	): Promise<number> {
		let asked = 0;
		for (const {imported, candidateIds} of questions) {
			const [updated]: [unknown[], number] = await manager.query(
				`UPDATE "bank_import_doubtful_rows" doubtful
				SET "candidateTransactionIds" = ARRAY(SELECT DISTINCT unnest(doubtful."candidateTransactionIds" || $2::uuid[])), "updatedAt" = now()
				FROM "bank_imports" bank_import
				WHERE doubtful."importedTransactionId" = $1 AND doubtful."resolution" IS NULL
					AND bank_import."id" = doubtful."importId" AND bank_import."accountId" = $3
				RETURNING doubtful."id"`,
				[imported.id, candidateIds, ownerId],
			);
			if (updated.length > 0) continue;
			const inserted: unknown[] = await manager.query(
				`INSERT INTO "bank_import_doubtful_rows"
					("importId", "bankAccountId", "row", "candidateTransactionIds", "importedTransactionId")
				SELECT bank_import."id", $2, $3::jsonb, $4::uuid[], $5
				FROM "bank_imports" bank_import WHERE bank_import."id" = $1 AND bank_import."accountId" = $6
				RETURNING "id"`,
				[
					imported.importId,
					bankAccountId,
					JSON.stringify(toImportedRowSnapshot(imported)),
					candidateIds,
					imported.id,
					ownerId,
				],
			);
			if (inserted.length === 0) continue;
			await this.changeDoubtfulCount(manager, ownerId, imported.importId!, 1);
			asked += 1;
		}
		return asked;
	}

	async lockImports(
		manager: EntityManager,
		ownerId: Account['id'],
		importIds: readonly string[],
	): Promise<Set<string>> {
		if (importIds.length === 0) return new Set();
		const locked: Array<{id: string}> = await manager.query(
			`SELECT "id" FROM "bank_imports" WHERE "id" = ANY($1::uuid[]) AND "accountId" = $2 ORDER BY "id" FOR UPDATE`,
			[importIds, ownerId],
		);
		return new Set(locked.map(({id}) => id));
	}

	async recordRemovedBySync(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		removed: readonly RemovedImportedRow[],
	): Promise<void> {
		if (removed.length === 0) return;
		for (const chunk of chunkArray(removed, BATCH_WRITE_CHUNK_SIZE)) {
			await manager.query(
				`INSERT INTO "bank_import_doubtful_rows"
					("importId", "bankAccountId", "kind", "row", "candidateTransactionIds", "ownerEdits")
				SELECT snapshot."importId", $1, 'removed_by_sync', snapshot."row", '{}', snapshot."ownerEdits"
				FROM jsonb_to_recordset($2::jsonb) AS snapshot("importId" uuid, "row" jsonb, "ownerEdits" jsonb)
				INNER JOIN "bank_imports" bank_import ON bank_import."id" = snapshot."importId"
				WHERE bank_import."accountId" = $3`,
				[
					bankAccountId,
					JSON.stringify(
						chunk.map(({row, ownerEdits}) => ({
							importId: row.importId,
							row: toImportedRowSnapshot(row),
							ownerEdits,
						})),
					),
					ownerId,
				],
			);
		}

		// Open questions go with their rows; answered ones stop pointing at a row that is gone.
		const ids = removed.map(({row}) => row.id);
		const [closed]: [Array<{importId: string}>, number] = await manager.query(
			`DELETE FROM "bank_import_doubtful_rows" doubtful
			USING "bank_imports" bank_import
			WHERE doubtful."importedTransactionId" = ANY($1::uuid[]) AND doubtful."resolution" IS NULL
				AND bank_import."id" = doubtful."importId" AND bank_import."accountId" = $2
			RETURNING doubtful."importId"`,
			[ids, ownerId],
		);
		await manager.query(
			`UPDATE "bank_import_doubtful_rows" doubtful SET "importedTransactionId" = NULL, "updatedAt" = now()
			FROM "bank_imports" bank_import
			WHERE doubtful."importedTransactionId" = ANY($1::uuid[])
				AND bank_import."id" = doubtful."importId" AND bank_import."accountId" = $2`,
			[ids, ownerId],
		);
		const perImport = new Map<string, {removed: number; closed: number}>();
		const tally = (importId: string, field: 'removed' | 'closed') => {
			const counts = perImport.get(importId) ?? {removed: 0, closed: 0};
			counts[field] += 1;
			perImport.set(importId, counts);
		};
		for (const {row} of removed) tally(row.importId!, 'removed');
		for (const {importId} of closed) tally(importId, 'closed');
		for (const [importId, counts] of perImport) {
			await manager.query(
				`UPDATE "bank_imports"
				SET "rowsRemovedBySync" = "rowsRemovedBySync" + $2, "rowsAdded" = "rowsAdded" - $2,
					"rowsDoubtful" = "rowsDoubtful" - $3
				WHERE "id" = $1 AND "accountId" = $4`,
				[importId, counts.removed, counts.closed, ownerId],
			);
		}
	}

	async findNewestClosingBalance(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
	): Promise<StatementClosingBalance | null> {
		// Joined through the account's own connection, so only its owner's imports count.
		const [statement]: StatementClosingBalance[] = await manager.query(
			`SELECT closing->>'date' AS "date", closing->>'amount' AS "amount"
			FROM "bank_accounts" bank_account
			JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
			JOIN "bank_imports" bank_import ON bank_import."accountId" = connection."accountId"
			CROSS JOIN LATERAL jsonb_array_elements(bank_import."closingBalances") closing
			WHERE bank_account."id" = $1 AND connection."accountId" = $2 AND closing->>'bankAccountId' = $1::text
			ORDER BY closing->>'date' DESC, bank_import."createdAt" DESC
			LIMIT 1`,
			[bankAccountId, ownerId],
		);
		return statement ?? null;
	}

	async findImportCoverage(manager: EntityManager, ownerId: Account['id']): Promise<AccountImportCoverage[]> {
		// Joined through each account's own connection, so only the owner's accounts that still exist count.
		return manager.query(
			`SELECT bank_account."id" AS "bankAccountId",
				to_char(
					MAX(CASE WHEN bank_import."accountLastDays" = '[]'::jsonb THEN bank_import."dateTo" ELSE last_day."date"::date END),
					'YYYY-MM-DD'
				) AS "through",
				COALESCE(
					jsonb_agg(jsonb_build_object('from', gap->>'from', 'to', gap->>'to')) FILTER (WHERE gap IS NOT NULL),
					'[]'::jsonb
				) AS "gaps"
			FROM "bank_imports" bank_import
			CROSS JOIN LATERAL unnest(bank_import."bankAccountIds") written("id")
			JOIN "bank_accounts" bank_account ON bank_account."id" = written."id"
			JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
				AND connection."accountId" = $1
			LEFT JOIN LATERAL jsonb_array_elements(bank_import."statementGaps") gap
				ON gap->>'bankAccountId' = written."id"::text
			-- An import recorded before last days were kept takes its own last day for each account; one that kept them
			-- gives an account without a dated row none.
			LEFT JOIN LATERAL (
				SELECT day->>'date' AS "date" FROM jsonb_array_elements(bank_import."accountLastDays") day
				WHERE day->>'bankAccountId' = written."id"::text
			) last_day ON TRUE
			WHERE bank_import."accountId" = $1
			GROUP BY bank_account."id"`,
			[ownerId],
		);
	}

	async findAccountsWithClosingBalances(
		manager: EntityManager,
		ownerId: Account['id'],
		connectionId: BankConnection['id'],
	): Promise<BankAccount['id'][]> {
		const rows: Array<{bankAccountId: string}> = await manager.query(
			`SELECT DISTINCT closing->>'bankAccountId' AS "bankAccountId"
			FROM "bank_imports" bank_import
			CROSS JOIN LATERAL jsonb_array_elements(bank_import."closingBalances") closing
			WHERE bank_import."bankConnectionId" = $1 AND bank_import."accountId" = $2`,
			[connectionId, ownerId],
		);
		return rows.map(({bankAccountId}) => bankAccountId);
	}

	async refuseUnownedImport(manager: EntityManager, ownerId: Account['id'], importId: string): Promise<void> {
		const owned: Array<{id: string}> = await manager.query(
			`SELECT "id" FROM "bank_imports" WHERE "id" = $1 AND "accountId" = $2`,
			[importId, ownerId],
		);
		if (owned.length === 0) throw new NotFoundException(BANK_IMPORT_NOT_FOUND);
	}

	async forgetAccount(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
	): Promise<void> {
		await manager.query(
			`DELETE FROM "bank_imports" bank_import
			WHERE bank_import."accountId" = $2 AND $1 = ANY(bank_import."bankAccountIds")
				AND NOT EXISTS (
					SELECT 1 FROM unnest(bank_import."bankAccountIds") named("id")
					INNER JOIN "bank_accounts" other ON other."id" = named."id"
					WHERE named."id" <> $1
				)`,
			[bankAccountId, ownerId],
		);
		// An open row of the account leaves its import's counts as it goes with the account.
		await manager.query(
			`UPDATE "bank_imports" bank_import SET
				"rowsDoubtful" = GREATEST(0, bank_import."rowsDoubtful" - open."doubtful"),
				"rowsNotInBank" = GREATEST(0, bank_import."rowsNotInBank" - open."notInBank"),
				"rowsRemovedBySync" = GREATEST(0, bank_import."rowsRemovedBySync" - open."removedBySync")
			FROM (
				SELECT doubtful."importId",
					COUNT(*) FILTER (WHERE doubtful."kind" = 'doubtful')::int AS "doubtful",
					COUNT(*) FILTER (WHERE doubtful."kind" = 'not_in_bank')::int AS "notInBank",
					COUNT(*) FILTER (WHERE doubtful."kind" = 'removed_by_sync')::int AS "removedBySync"
				FROM "bank_import_doubtful_rows" doubtful
				WHERE doubtful."bankAccountId" = $1 AND doubtful."resolution" IS NULL
				GROUP BY doubtful."importId"
			) open
			WHERE bank_import."id" = open."importId" AND bank_import."accountId" = $2`,
			[bankAccountId, ownerId],
		);
		await manager.query(
			`UPDATE "bank_imports" bank_import SET
				"bankAccountIds" = array_remove(bank_import."bankAccountIds", $1::uuid),
				"createdBankAccountIds" = array_remove(bank_import."createdBankAccountIds", $1::uuid),
				"closingBalances" = COALESCE((
					SELECT jsonb_agg(entry) FROM jsonb_array_elements(bank_import."closingBalances") entry
					WHERE entry->>'bankAccountId' IS DISTINCT FROM $1::uuid::text
				), '[]'::jsonb),
				"statementGaps" = COALESCE((
					SELECT jsonb_agg(entry) FROM jsonb_array_elements(bank_import."statementGaps") entry
					WHERE entry->>'bankAccountId' IS DISTINCT FROM $1::uuid::text
				), '[]'::jsonb)
			WHERE bank_import."accountId" = $2 AND $1 = ANY(bank_import."bankAccountIds")`,
			[bankAccountId, ownerId],
		);
	}

	async moveToConnection(
		manager: EntityManager,
		ownerId: Account['id'],
		from: BankConnection['id'],
		to: BankConnection['id'],
	): Promise<void> {
		await manager.query(
			`UPDATE "bank_imports" SET "bankConnectionId" = $1 WHERE "bankConnectionId" = $2 AND "accountId" = $3`,
			[to, from, ownerId],
		);
	}

	async findImportsOfAccount(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
	): Promise<string[]> {
		const rows: Array<{id: string}> = await manager.query(
			`SELECT bank_import."id" FROM "bank_imports" bank_import
			WHERE bank_import."accountId" = $2 AND (
				$1 = ANY(bank_import."bankAccountIds")
				OR EXISTS (
					SELECT 1 FROM "bank_transactions" row
					WHERE row."importId" = bank_import."id" AND row."bankAccountId" = $1
				)
			)
			ORDER BY bank_import."id"`,
			[bankAccountId, ownerId],
		);
		return rows.map(({id}) => id);
	}

	async moveAccount(
		manager: EntityManager,
		ownerId: Account['id'],
		from: BankAccount['id'],
		to: {bankAccountId: BankAccount['id']; connectionId: BankConnection['id']},
	): Promise<void> {
		await manager.query(
			`UPDATE "bank_import_doubtful_rows" doubtful SET "bankAccountId" = $2
			FROM "bank_imports" bank_import
			WHERE doubtful."bankAccountId" = $1 AND bank_import."id" = doubtful."importId" AND bank_import."accountId" = $3`,
			[from, to.bankAccountId, ownerId],
		);
		const records = await manager.getRepository(BankImport).find({
			where: {accountId: ownerId, bankAccountIds: Raw((column) => `:from = ANY(${column})`, {from})},
			relations: {bankConnection: true},
		});
		const renamed = (id: string) => (id === from ? to.bankAccountId : id);
		const stillFiled = await findImportsWithOtherFileAccounts(
			manager,
			ownerId,
			records.map(({id}) => id),
			from,
		);
		for (const record of records) {
			const lastDays = new Map<string, string>();
			for (const {bankAccountId, date} of record.accountLastDays) {
				const id = renamed(bankAccountId);
				if (!lastDays.has(id) || date > lastDays.get(id)!) lastDays.set(id, date);
			}
			await manager.getRepository(BankImport).update(
				{id: record.id, accountId: ownerId},
				{
					bankAccountIds: [...new Set(record.bankAccountIds.map(renamed))],
					createdBankAccountIds: record.createdBankAccountIds.filter((id) => id !== from),
					closingBalances: record.closingBalances.filter(({bankAccountId}) => bankAccountId !== from),
					statementGaps: record.statementGaps.map((gap) => ({
						...gap,
						bankAccountId: renamed(gap.bankAccountId),
					})),
					accountLastDays: [...lastDays].map(([bankAccountId, date]) => ({bankAccountId, date})),
					// Filed under the synced connection, whose removal would take it along, only once it holds no other
					// imported-files account's rows: those keep their undo, closing balance and covered days.
					...(record.bankConnection?.provider === BANK_CONNECTION_PROVIDERS.FILE && !stillFiled.has(record.id)
						? {bankConnectionId: to.connectionId}
						: {}),
				},
			);
		}
	}

	async copyAccountRecords(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountIds: readonly BankAccount['id'][],
	): Promise<AccountRecordsCopy> {
		const importIds = [
			...new Set(
				(await Promise.all(bankAccountIds.map((id) => this.findImportsOfAccount(manager, ownerId, id)))).flat(),
			),
		].sort();
		const [{imports, rows}] = await manager.query<Array<{imports: unknown[]; rows: unknown[]}>>(
			`SELECT COALESCE((
				SELECT jsonb_agg(to_jsonb(bank_import) ORDER BY bank_import."id") FROM "bank_imports" bank_import
				WHERE bank_import."id" = ANY($1::uuid[]) AND bank_import."accountId" = $3
			), '[]'::jsonb) AS "imports", COALESCE((
				SELECT jsonb_agg(to_jsonb(kept) ORDER BY kept."id") FROM "bank_import_doubtful_rows" kept
				JOIN "bank_imports" bank_import ON bank_import."id" = kept."importId"
				WHERE kept."bankAccountId" = ANY($2::uuid[]) AND bank_import."accountId" = $3
			), '[]'::jsonb) AS "rows"`,
			[importIds, bankAccountIds, ownerId],
		);
		return {bankAccountIds: [...bankAccountIds], importIds, imports, rows};
	}

	async fingerprintAccountRecords(
		manager: EntityManager,
		ownerId: Account['id'],
		{bankAccountIds, importIds}: AccountRecordsCopy,
	): Promise<string> {
		const [{fingerprint}] = await manager.query<Array<{fingerprint: string}>>(
			`SELECT md5(COALESCE((
				SELECT string_agg(to_jsonb(bank_import)::text, '|' ORDER BY bank_import."id") FROM "bank_imports" bank_import
				WHERE bank_import."id" = ANY($1::uuid[]) AND bank_import."accountId" = $3
			), '') || '#' || COALESCE((
				SELECT string_agg(to_jsonb(kept)::text, '|' ORDER BY kept."id") FROM "bank_import_doubtful_rows" kept
				JOIN "bank_imports" bank_import ON bank_import."id" = kept."importId"
				WHERE kept."bankAccountId" = ANY($2::uuid[]) AND bank_import."accountId" = $3
			), '')) AS "fingerprint"`,
			[importIds, bankAccountIds, ownerId],
		);
		return fingerprint;
	}

	async restoreAccountRecords(
		manager: EntityManager,
		ownerId: Account['id'],
		{bankAccountIds, imports, rows}: AccountRecordsCopy,
		fileConnection: {from: BankConnection['id']; to: BankConnection['id']},
	): Promise<void> {
		await restoreRows(manager, {
			table: 'bank_imports',
			rowsAsEarlier: `jsonb_populate_recordset(NULL::"bank_imports", $1::jsonb) earlier`,
			where: `earlier."accountId" = $4`,
			values: {
				bankConnectionId: `CASE WHEN earlier."bankConnectionId" = $2::uuid THEN $3::uuid
					ELSE earlier."bankConnectionId" END`,
			},
			onConflict: 'replace',
			params: [JSON.stringify(imports), fileConnection.from, fileConnection.to, ownerId],
		});
		await manager.query(
			`DELETE FROM "bank_import_doubtful_rows" kept USING "bank_imports" bank_import
			WHERE kept."bankAccountId" = ANY($1::uuid[]) AND bank_import."id" = kept."importId"
				AND bank_import."accountId" = $2`,
			[bankAccountIds, ownerId],
		);
		await restoreRows(manager, {
			table: 'bank_import_doubtful_rows',
			rowsAsEarlier: `jsonb_populate_recordset(NULL::"bank_import_doubtful_rows", $1::jsonb) earlier`,
			where: `earlier."importId" IN (SELECT "id" FROM "bank_imports" WHERE "accountId" = $2)
				AND (earlier."importedTransactionId" IS NULL
					OR earlier."importedTransactionId" IN (SELECT "id" FROM "bank_transactions"))`,
			values: {resolvedTransactionId: whileTransactionExistsSql('earlier."resolvedTransactionId"')},
			onConflict: 'replace',
			params: [JSON.stringify(rows), ownerId],
		});
	}

	async replaceSavedTag(manager: EntityManager, ownerId: Account['id'], from: string, into: string): Promise<void> {
		await manager.query(
			`UPDATE "bank_import_doubtful_rows" saved
			SET "ownerEdits" = jsonb_set(saved."ownerEdits", '{tagIds}', (
				SELECT jsonb_agg(DISTINCT CASE WHEN tag_id = $2 THEN $3 ELSE tag_id END)
				FROM jsonb_array_elements_text(saved."ownerEdits"->'tagIds') tag_id
			))
			FROM "bank_imports" bank_import
			WHERE bank_import."id" = saved."importId" AND bank_import."accountId" = $1
				AND saved."ownerEdits"->'tagIds' ? $2`,
			[ownerId, from, into],
		);
	}

	private async changeDoubtfulCount(
		manager: EntityManager,
		ownerId: Account['id'],
		importId: string,
		change: 1 | -1,
	): Promise<void> {
		await manager.query(
			`UPDATE "bank_imports" SET "rowsDoubtful" = "rowsDoubtful" + $2 WHERE "id" = $1 AND "accountId" = $3`,
			[importId, change, ownerId],
		);
	}
}

/** The imported row as a statement row, the shape a question shows; amounts keep at least two decimals. */
function toImportedRowSnapshot(transaction: BankTransaction): NormalizedRow {
	const decimal = (value: string | null) => value?.replace(/^(-?\d+\.\d{2}\d*?)0+$/, '$1') ?? null;
	return {
		bookingDate: transaction.bookingDate,
		valueDate: transaction.valueDate,
		transactionDate: transaction.transactionDate,
		amount: decimal(transaction.amount)!,
		creditDebitIndicator: transaction.creditDebitIndicator === 'CRDT' ? 'CRDT' : 'DBIT',
		currency: transaction.currency,
		balanceAfter: decimal(transaction.balanceAfterAmount),
		bankReference: transaction.entryReference,
		counterpartyName: transaction.counterpartyName,
		counterpartyIban: transaction.counterpartyIban,
		remittanceInformation: transaction.remittanceInformation,
		description: transaction.description,
		bankTransactionCode: transaction.bankTransactionCode,
		bankTransactionSubCode: transaction.bankTransactionSubCode,
		referenceNumber: transaction.referenceNumber,
	};
}

/** Of these imports, the ones naming, or holding rows of, an imported-files account other than `except`. */
async function findImportsWithOtherFileAccounts(
	manager: EntityManager,
	ownerId: Account['id'],
	importIds: readonly string[],
	except: BankAccount['id'],
): Promise<Set<string>> {
	if (importIds.length === 0) return new Set();
	const rows: Array<{id: string}> = await manager.query(
		`SELECT bank_import."id" FROM "bank_imports" bank_import
		WHERE bank_import."id" = ANY($1::uuid[]) AND bank_import."accountId" = $2
			AND EXISTS (
				SELECT 1 FROM "bank_accounts" bank_account
				JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
				WHERE connection."accountId" = $2 AND connection."provider" = $4 AND bank_account."id" <> $3
					AND (
						bank_account."id" = ANY(bank_import."bankAccountIds")
						OR EXISTS (
							SELECT 1 FROM "bank_transactions" row
							WHERE row."importId" = bank_import."id" AND row."bankAccountId" = bank_account."id"
						)
					)
			)`,
		[importIds, ownerId, except, BANK_CONNECTION_PROVIDERS.FILE],
	);
	return new Set(rows.map(({id}) => id));
}
