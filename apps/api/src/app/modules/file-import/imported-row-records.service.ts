import {Injectable} from '@nestjs/common';
import {type EntityManager, Raw} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {rawQuery} from '@core/database/raw-query';
import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from '@modules/banking/banking-sync.constants';
import {BATCH_WRITE_CHUNK_SIZE, chunkArray} from '@modules/banking/banking.utils';
import {restoreRows, whileTransactionExistsSql} from '@modules/banking/join-undo/restore-rows';
import {ownedBankAccountSql} from '@modules/banking/owned-rows-sql';
import {
	AccountImportCoverage,
	AccountRecordsCopy,
	ImportedRowQuestion,
	ImportedRowRecords,
	ImportedRowRecordsRegistry,
	RemovedImportedRow,
	StatementClosingBalance,
} from '@modules/banking/transactions/imported-row-records';

import {BankImportDoubtfulRow} from './bank-import-doubtful-row.entity';
import {importRequestError} from './bank-import-request.error';
import {BankImport} from './bank-import.entity';
import {ownedImportSql} from './owned-import-sql';
import type {NormalizedRow} from './parsers/parse-result';

type ImportOfRow = Pick<BankImportDoubtfulRow, 'importId'>;

@Injectable()
export class ImportedRowRecordsService implements ImportedRowRecords {
	// apps/api/docs/file-import.md, "Imported rows and later syncs": it registers as constructed, before the queue
	// workers start.
	constructor(registry: ImportedRowRecordsRegistry) {
		registry.register(this);
	}

	async findKeptByOwner(
		manager: EntityManager,
		ownerId: Account['id'],
		transactionIds: readonly string[],
	): Promise<Set<string>> {
		if (transactionIds.length === 0) return new Set();
		const kept = await manager
			.getRepository(BankImportDoubtfulRow)
			.createQueryBuilder('answered')
			.innerJoin('answered.bankImport', 'bank_import')
			.select('DISTINCT answered.resolvedTransactionId', 'id')
			.where('answered.resolvedTransactionId = ANY(:transactionIds::uuid[])', {transactionIds})
			.andWhere("answered.resolution = 'new'")
			.andWhere('bank_import.accountId = :ownerId', {ownerId})
			.getRawMany<{id: string}>();
		return new Set(kept.map(({id}) => id));
	}

	async recordTakenOver(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		transactionIds: readonly string[],
	): Promise<void> {
		if (transactionIds.length === 0) return;
		const removed = await manager
			.createQueryBuilder()
			.delete()
			.from(BankImportDoubtfulRow)
			.where('"importedTransactionId" = ANY(:transactionIds::uuid[])', {transactionIds})
			.andWhere('"bankAccountId" = :bankAccountId', {bankAccountId})
			.andWhere('"resolution" IS NULL')
			.andWhere(ownedImportSql(':ownerId'), {ownerId})
			.returning('"importId"')
			.execute();
		for (const {importId} of removed.raw as ImportOfRow[])
			await this.changeDoubtfulCount(manager, ownerId, importId, -1);
	}

	async askAbout(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		questions: readonly ImportedRowQuestion[],
	): Promise<number> {
		let asked = 0;
		for (const {imported, candidateIds} of questions) {
			const {rows: updated} = await rawQuery(
				manager,
				`UPDATE "bank_import_doubtful_rows" doubtful
				SET "candidateTransactionIds" = ARRAY(SELECT DISTINCT unnest(doubtful."candidateTransactionIds" || $2::uuid[])), "updatedAt" = now()
				FROM "bank_imports" bank_import
				WHERE doubtful."importedTransactionId" = $1 AND doubtful."resolution" IS NULL
					AND bank_import."id" = doubtful."importId" AND bank_import."accountId" = $3
				RETURNING doubtful."id"`,
				[imported.id, candidateIds, ownerId],
			);
			if (updated.length > 0) continue;
			const {rows: inserted} = await rawQuery(
				manager,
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
		const {rows: locked} = await rawQuery<{id: string}>(
			manager,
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
			await rawQuery(
				manager,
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

		const ids = removed.map(({row}) => row.id);
		const closed = await manager
			.createQueryBuilder()
			.delete()
			.from(BankImportDoubtfulRow)
			.where('"importedTransactionId" = ANY(:ids::uuid[])', {ids})
			.andWhere('"resolution" IS NULL')
			.andWhere(ownedImportSql(':ownerId'), {ownerId})
			.returning('"importId"')
			.execute();
		await manager
			.createQueryBuilder()
			.update(BankImportDoubtfulRow)
			.set({importedTransactionId: null})
			.where('"importedTransactionId" = ANY(:ids::uuid[])', {ids})
			.andWhere(ownedImportSql(':ownerId'), {ownerId})
			.execute();
		const perImport = new Map<string, {removed: number; closed: number}>();
		const tally = (importId: string, field: 'removed' | 'closed') => {
			const counts = perImport.get(importId) ?? {removed: 0, closed: 0};
			counts[field] += 1;
			perImport.set(importId, counts);
		};
		for (const {row} of removed) tally(row.importId!, 'removed');
		for (const {importId} of closed.raw as ImportOfRow[]) tally(importId, 'closed');
		for (const [importId, counts] of perImport) {
			await manager
				.createQueryBuilder()
				.update(BankImport)
				.set({
					rowsRemovedBySync: () => '"rowsRemovedBySync" + :removed',
					rowsAdded: () => '"rowsAdded" - :removed',
					rowsDoubtful: () => '"rowsDoubtful" - :closed',
				})
				.where('"id" = :importId AND "accountId" = :ownerId', {importId, ownerId})
				.setParameters({removed: counts.removed, closed: counts.closed})
				.execute();
		}
	}

	async findNewestClosingBalance(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
	): Promise<StatementClosingBalance | null> {
		const {
			rows: [statement],
		} = await rawQuery<StatementClosingBalance>(
			manager,
			`SELECT closing->>'date' AS "date", closing->>'amount' AS "amount"
			FROM "bank_imports" bank_import
			CROSS JOIN LATERAL jsonb_array_elements(bank_import."closingBalances") closing
			WHERE bank_import."accountId" = $2 AND ${ownedBankAccountSql('$2', '$1::uuid')}
				AND closing->>'bankAccountId' = $1::text
			ORDER BY closing->>'date' DESC, bank_import."createdAt" DESC
			LIMIT 1`,
			[bankAccountId, ownerId],
		);
		return statement ?? null;
	}

	// apps/api/docs/file-import.md, "Final days and writing": an import covers each account through its day in
	// `accountLastDays`.
	async findImportCoverage(manager: EntityManager, ownerId: Account['id']): Promise<AccountImportCoverage[]> {
		const {rows} = await rawQuery<AccountImportCoverage>(
			manager,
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
				AND ${ownedBankAccountSql('$1', 'bank_account."id"')}
			LEFT JOIN LATERAL jsonb_array_elements(bank_import."statementGaps") gap
				ON gap->>'bankAccountId' = written."id"::text
			LEFT JOIN LATERAL (
				SELECT day->>'date' AS "date" FROM jsonb_array_elements(bank_import."accountLastDays") day
				WHERE day->>'bankAccountId' = written."id"::text
			) last_day ON TRUE
			WHERE bank_import."accountId" = $1
			GROUP BY bank_account."id"`,
			[ownerId],
		);
		return rows;
	}

	async findAccountsWithClosingBalances(
		manager: EntityManager,
		ownerId: Account['id'],
		connectionId: BankConnection['id'],
	): Promise<BankAccount['id'][]> {
		const {rows} = await rawQuery<{bankAccountId: string}>(
			manager,
			`SELECT DISTINCT closing->>'bankAccountId' AS "bankAccountId"
			FROM "bank_imports" bank_import
			CROSS JOIN LATERAL jsonb_array_elements(bank_import."closingBalances") closing
			WHERE bank_import."bankConnectionId" = $1 AND bank_import."accountId" = $2`,
			[connectionId, ownerId],
		);
		return rows.map(({bankAccountId}) => bankAccountId);
	}

	async refuseUnownedImport(manager: EntityManager, ownerId: Account['id'], importId: string): Promise<void> {
		const owned = await manager.getRepository(BankImport).existsBy({id: importId, accountId: ownerId});
		if (!owned) throw importRequestError(404, 'import_not_found');
	}

	async forgetAccount(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
	): Promise<void> {
		await rawQuery(
			manager,
			`DELETE FROM "bank_imports" bank_import
			WHERE bank_import."accountId" = $2 AND $1 = ANY(bank_import."bankAccountIds")
				AND NOT EXISTS (
					SELECT 1 FROM unnest(bank_import."bankAccountIds") named("id")
					INNER JOIN "bank_accounts" other ON other."id" = named."id"
					WHERE named."id" <> $1
				)`,
			[bankAccountId, ownerId],
		);
		await rawQuery(
			manager,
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
		await rawQuery(
			manager,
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
		await manager
			.getRepository(BankImport)
			.update({bankConnectionId: from, accountId: ownerId}, {bankConnectionId: to});
	}

	async findImportsOfAccount(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
	): Promise<string[]> {
		const rows = await manager
			.getRepository(BankImport)
			.createQueryBuilder('bank_import')
			.select('bank_import.id', 'id')
			.where('bank_import.accountId = :ownerId', {ownerId})
			.andWhere(
				`(:bankAccountId = ANY(bank_import."bankAccountIds") OR EXISTS (
					SELECT 1 FROM "bank_transactions" row
					WHERE row."importId" = bank_import."id" AND row."bankAccountId" = :bankAccountId
				))`,
				{bankAccountId},
			)
			.orderBy('bank_import.id')
			.getRawMany<{id: string}>();
		return rows.map(({id}) => id);
	}

	async moveAccount(
		manager: EntityManager,
		ownerId: Account['id'],
		from: BankAccount['id'],
		to: {bankAccountId: BankAccount['id']; connectionId: BankConnection['id']},
	): Promise<void> {
		await manager
			.createQueryBuilder()
			.update(BankImportDoubtfulRow)
			.set({...KEEP_UPDATED_AT, bankAccountId: to.bankAccountId})
			.where('"bankAccountId" = :from', {from})
			.andWhere(ownedImportSql(':ownerId'), {ownerId})
			.execute();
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
		const {
			rows: [{imports, rows}],
		} = await rawQuery<{imports: unknown[]; rows: unknown[]}>(
			manager,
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
		const {
			rows: [{fingerprint}],
		} = await rawQuery<{fingerprint: string}>(
			manager,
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
		await manager
			.createQueryBuilder()
			.delete()
			.from(BankImportDoubtfulRow)
			.where('"bankAccountId" = ANY(:bankAccountIds::uuid[])', {bankAccountIds})
			.andWhere(ownedImportSql(':ownerId'), {ownerId})
			.execute();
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
		await rawQuery(
			manager,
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
		await manager
			.createQueryBuilder()
			.update(BankImport)
			.set({rowsDoubtful: () => '"rowsDoubtful" + :change'})
			.where('"id" = :importId AND "accountId" = :ownerId', {importId, ownerId})
			.setParameter('change', change)
			.execute();
	}
}

function toImportedRowSnapshot(transaction: BankTransaction): NormalizedRow {
	const decimal = (value: string | null) => value?.replace(/^(-?\d+\.\d{2}\d*?)0+$/, '$1') ?? null;
	return {
		bookingDate: transaction.bookingDateFilled ? null : transaction.bookingDate,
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

async function findImportsWithOtherFileAccounts(
	manager: EntityManager,
	ownerId: Account['id'],
	importIds: readonly string[],
	except: BankAccount['id'],
): Promise<Set<string>> {
	if (importIds.length === 0) return new Set();
	const rows = await manager
		.getRepository(BankImport)
		.createQueryBuilder('bank_import')
		.select('bank_import.id', 'id')
		.where('bank_import.id = ANY(:importIds::uuid[])', {importIds})
		.andWhere('bank_import.accountId = :ownerId', {ownerId})
		.andWhere(
			`EXISTS (
				SELECT 1 FROM "bank_accounts" bank_account
				JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
				WHERE ${ownedBankAccountSql(':ownerId', 'bank_account."id"')}
					AND connection."provider" = :provider AND bank_account."id" <> :except
					AND (
						bank_account."id" = ANY(bank_import."bankAccountIds")
						OR EXISTS (
							SELECT 1 FROM "bank_transactions" row
							WHERE row."importId" = bank_import."id" AND row."bankAccountId" = bank_account."id"
						)
					)
			)`,
			{provider: BANK_CONNECTION_PROVIDERS.FILE, except},
		)
		.getRawMany<{id: string}>();
	return new Set(rows.map(({id}) => id));
}
