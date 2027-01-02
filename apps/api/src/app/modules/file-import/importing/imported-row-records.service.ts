import {Injectable} from '@nestjs/common';
import {type EntityManager, Raw} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {rawQuery} from '@core/database/raw-query';
import {instantSql} from '@core/time/instant-sql';
import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {sqlPending} from '@modules/banking/bank-transaction-row-rules';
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
	ListedPendingPayment,
	PendingPaymentInFile,
	RemovedImportedRow,
	StatementClosingBalance,
	StatementCoverage,
} from '@modules/banking/transactions/imported-row-records';

import {importRequestError} from '../bank-import-request.error';
import {BankImportDoubtfulRow} from './bank-import-doubtful-row.entity';
import {BankImport} from './bank-import.entity';
import {ownedImportSql} from './owned-import-sql';
import {joinLastDays} from './recorded-accounts';
import {toImportedRowSnapshot} from './row-conversion';

const LISTED_PENDING_SQL = `
	SELECT pending->>'transactionId' AS "transactionId", pending->>'bookedOn' AS "bookedOn",
		pending->>'balanceAfter' AS "balanceAfter", ${instantSql('bank_import."createdAt"')} AS "importedAt"
	FROM "bank_imports" bank_import
	CROSS JOIN LATERAL jsonb_array_elements(bank_import."accountLastDays") last_day
	CROSS JOIN LATERAL jsonb_array_elements(last_day->'pending') pending
	WHERE bank_import."accountId" = $1
	UNION ALL
	SELECT doubtful."resolvedTransactionId"::text, COALESCE(doubtful."row"->>'bookingDate', doubtful."row"->>'valueDate'),
		doubtful."row"->>'balanceAfter', ${instantSql('bank_import."createdAt"')}
	FROM "bank_import_doubtful_rows" doubtful
	JOIN "bank_imports" bank_import ON bank_import."id" = doubtful."importId"
	WHERE doubtful."kind" = 'doubtful' AND doubtful."resolution" = 'duplicate' AND bank_import."accountId" = $1`;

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
		await manager
			.createQueryBuilder()
			.delete()
			.from(BankImportDoubtfulRow)
			.where('"importedTransactionId" = ANY(:transactionIds::uuid[])', {transactionIds})
			.andWhere('"bankAccountId" = :bankAccountId', {bankAccountId})
			.andWhere('"resolution" IS NULL')
			.andWhere(ownedImportSql(':ownerId'), {ownerId})
			.execute();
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
		await manager
			.createQueryBuilder()
			.delete()
			.from(BankImportDoubtfulRow)
			.where('"importedTransactionId" = ANY(:ids::uuid[])', {ids})
			.andWhere('"resolution" IS NULL')
			.andWhere(ownedImportSql(':ownerId'), {ownerId})
			.execute();
		await manager
			.createQueryBuilder()
			.update(BankImportDoubtfulRow)
			.set({importedTransactionId: null})
			.where('"importedTransactionId" = ANY(:ids::uuid[])', {ids})
			.andWhere(ownedImportSql(':ownerId'), {ownerId})
			.execute();
		const removedPerImport = new Map<string, number>();
		for (const {row} of removed)
			removedPerImport.set(row.importId!, (removedPerImport.get(row.importId!) ?? 0) + 1);
		for (const [importId, count] of removedPerImport) {
			await manager
				.createQueryBuilder()
				.update(BankImport)
				.set({rowsAdded: () => '"rowsAdded" - :count'})
				.where('"id" = :importId AND "accountId" = :ownerId', {importId, ownerId})
				.setParameter('count', count)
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
			`SELECT closing->>'date' AS "date", closing->>'amount' AS "amount",
				${instantSql('bank_import."createdAt"')} AS "importedAt", closing->>'opening' IS NOT NULL AS "isComplete"
			FROM "bank_imports" bank_import
			CROSS JOIN LATERAL jsonb_array_elements(bank_import."closingBalances") WITH ORDINALITY stored(closing, position)
			WHERE bank_import."accountId" = $2 AND ${ownedBankAccountSql('$2', '$1::uuid')}
				AND closing->>'bankAccountId' = $1::text AND closing->'onlyPastDays' IS NULL
			ORDER BY closing->>'date' DESC, bank_import."createdAt" DESC, position DESC
			LIMIT 1`,
			[bankAccountId, ownerId],
		);
		return statement ?? null;
	}

	async findBalanceImportTime(
		manager: EntityManager,
		ownerId: Account['id'],
		{bankAccountId, day}: {bankAccountId: BankAccount['id']; day: string},
	): Promise<string | undefined> {
		const {
			rows: [found],
		} = await rawQuery<{importedAt: string | null}>(
			manager,
			`SELECT ${instantSql('MAX(bank_import."createdAt")')} AS "importedAt"
			FROM "bank_imports" bank_import
			JOIN "bank_transactions" t ON t."importId" = bank_import."id"
			WHERE bank_import."accountId" = $2 AND ${ownedBankAccountSql('$2', '$1::uuid')}
				AND t."bankAccountId" = $1::uuid AND t."bookingDate" = $3::date AND t."balanceAfterAmount" IS NOT NULL`,
			[bankAccountId, ownerId, day],
		);
		return found?.importedAt ?? undefined;
	}

	async findAmountImportedAfter(
		manager: EntityManager,
		ownerId: Account['id'],
		{bankAccountId, day, after}: {bankAccountId: BankAccount['id']; day: string; after: string},
	): Promise<string> {
		const {
			rows: [added],
		} = await rawQuery<{amount: string}>(
			manager,
			`SELECT COALESCE(SUM(t."amount"), 0)::text AS "amount"
			FROM "bank_imports" bank_import
			JOIN "bank_transactions" t ON t."importId" = bank_import."id"
			WHERE bank_import."accountId" = $2 AND ${ownedBankAccountSql('$2', '$1::uuid')}
				AND t."bankAccountId" = $1::uuid AND t."bookingDate" = $3::date
				AND ${instantSql('bank_import."createdAt"')} > $4::text`,
			[bankAccountId, ownerId, day, after],
		);
		return added.amount;
	}

	async hasPaymentsImportedBetween(
		manager: EntityManager,
		ownerId: Account['id'],
		{
			bankAccountId,
			day,
			after,
			through,
		}: {bankAccountId: BankAccount['id']; day: string; after: string; through: string},
	): Promise<boolean> {
		const importedAt = instantSql('bank_import."createdAt"');
		const {
			rows: [{found}],
		} = await rawQuery<{found: boolean}>(
			manager,
			`SELECT EXISTS (
				SELECT 1 FROM "bank_imports" bank_import
				JOIN "bank_transactions" t ON t."importId" = bank_import."id"
				WHERE bank_import."accountId" = $2 AND ${ownedBankAccountSql('$2', '$1::uuid')}
					AND t."bankAccountId" = $1::uuid AND t."bookingDate" = $3::date
					AND ${importedAt} > $4::text AND ${importedAt} <= $5::text
			) AS "found"`,
			[bankAccountId, ownerId, day, after, through],
		);
		return found;
	}

	// apps/api/docs/file-import.md, "Final days and writing": the days each import covers, per account.
	async findImportCoverage(manager: EntityManager, ownerId: Account['id']): Promise<AccountImportCoverage[]> {
		const {rows} = await rawQuery<AccountImportCoverage>(
			manager,
			`SELECT bank_account."id" AS "bankAccountId",
				to_char(covered."through", 'YYYY-MM-DD') AS "through",
				COALESCE((
					SELECT jsonb_agg(jsonb_build_object('from', gap->>'from', 'to', gap->>'to'))
					FROM jsonb_array_elements(bank_import."statementGaps") gap
					WHERE gap->>'bankAccountId' = written."id"::text
				), '[]'::jsonb) AS "gaps",
				COALESCE(last_day."files", (
					SELECT jsonb_agg(jsonb_build_object('from', closing->>'from', 'to', closing->>'date'))
					FROM jsonb_array_elements(bank_import."closingBalances") closing
					WHERE closing->>'bankAccountId' = written."id"::text AND closing->>'opening' IS NOT NULL
				), '[]'::jsonb) AS "files",
				CASE WHEN last_day."files" IS NULL THEN to_char(
					CASE WHEN cardinality(bank_import."bankAccountIds") = 1 THEN bank_import."dateFrom" ELSE (
						SELECT MIN(t."bookingDate") FROM "bank_transactions" t
						WHERE t."importId" = bank_import."id" AND t."bankAccountId" = written."id"
					) END, 'YYYY-MM-DD'
				) END AS "olderFrom"
			FROM "bank_imports" bank_import
			CROSS JOIN LATERAL unnest(bank_import."bankAccountIds") written("id")
			JOIN "bank_accounts" bank_account ON bank_account."id" = written."id"
				AND ${ownedBankAccountSql('$1', 'bank_account."id"')}
			LEFT JOIN LATERAL (
				SELECT day->>'date' AS "date", day->'files' AS "files"
				FROM jsonb_array_elements(bank_import."accountLastDays") day
				WHERE day->>'bankAccountId' = written."id"::text
			) last_day ON TRUE
			CROSS JOIN LATERAL (
				SELECT CASE WHEN bank_import."accountLastDays" = '[]'::jsonb THEN bank_import."dateTo"
					ELSE last_day."date"::date END AS "through"
			) covered
			WHERE bank_import."accountId" = $1`,
			[ownerId],
		);
		return rows;
	}

	// apps/api/docs/file-import.md, "Balances": what an older import covers comes from its days and its recorded gaps.
	async findStatementCoverage(manager: EntityManager, ownerId: Account['id']): Promise<StatementCoverage[]> {
		const {rows} = await rawQuery<StatementCoverage>(
			manager,
			`WITH imported AS (
				SELECT bank_import.*, bank_account."id" AS "bankAccountId", closing,
					COALESCE(closing ? 'from', FALSE) AS "holdsDays"
				FROM "bank_imports" bank_import
				CROSS JOIN LATERAL unnest(bank_import."bankAccountIds") written("id")
				JOIN "bank_accounts" bank_account ON bank_account."id" = written."id"
					AND ${ownedBankAccountSql('$1', 'bank_account."id"')}
				LEFT JOIN LATERAL jsonb_array_elements(bank_import."closingBalances") closing
					ON closing->>'bankAccountId' = written."id"::text
				WHERE bank_import."accountId" = $1
			), gaps AS (
				SELECT imported."id", imported."bankAccountId", imported."createdAt", (gap->>'from')::date AS "from",
					GREATEST((gap->>'to')::date, (gap->>'from')::date + 1) AS "to"
				FROM imported
				CROSS JOIN LATERAL jsonb_array_elements(imported."statementGaps") gap
				WHERE NOT imported."holdsDays" AND gap->>'bankAccountId' = imported."bankAccountId"::text
			), older AS (
				SELECT imported."bankAccountId", last_gap."to" AS "afterGap",
					COALESCE(
						CASE WHEN cardinality(imported."bankAccountIds") = 1 THEN imported."dateFrom" END,
						(
							SELECT MIN(t."bookingDate") FROM "bank_transactions" t
							WHERE t."importId" = imported."id" AND t."bankAccountId" = imported."bankAccountId"
						)
					) AS "firstPayment",
					COALESCE(closing->>'date', (
						SELECT last_day->>'date' FROM jsonb_array_elements(imported."accountLastDays") last_day
						WHERE last_day->>'bankAccountId' = imported."bankAccountId"::text
					))::date AS "last",
					closing->>'amount' AS "amount", imported."createdAt"
				FROM imported
				LEFT JOIN LATERAL (
					SELECT MAX(gaps."to") AS "to" FROM gaps
					WHERE gaps."id" = imported."id" AND gaps."bankAccountId" = imported."bankAccountId"
				) last_gap ON TRUE
				WHERE NOT imported."holdsDays" AND (closing IS NOT NULL OR last_gap."to" IS NOT NULL)
			), covered AS (
				SELECT "bankAccountId", (closing->>'from')::date AS "from", (closing->>'date')::date AS "through",
					(closing->>'firstPayment')::date AS "firstPayment", closing->>'opening' AS "opening",
					closing->>'amount' AS "amount", "createdAt"
				FROM imported WHERE "holdsDays"
				UNION ALL
				SELECT "bankAccountId", COALESCE("afterGap", "firstPayment", "last"),
					GREATEST("last", COALESCE("afterGap", "firstPayment", "last")),
					CASE WHEN "afterGap" IS NULL THEN "firstPayment" END, NULL, "amount", "createdAt"
				FROM older
				UNION ALL
				SELECT "bankAccountId", day, day, day, NULL, NULL, "createdAt"
				FROM gaps CROSS JOIN LATERAL (SELECT LEAST("from", "to" - 2)) before_gap(day)
			)
			SELECT "bankAccountId", to_char("from", 'YYYY-MM-DD') AS "from", to_char("through", 'YYYY-MM-DD') AS "through",
				to_char("firstPayment", 'YYYY-MM-DD') AS "firstPayment", "opening",
				${instantSql('"createdAt"')} AS "importedAt",
				CASE WHEN "amount" IS NOT NULL
					THEN jsonb_build_object('day', to_char("through", 'YYYY-MM-DD'), 'amount', "amount") END AS "stated"
			FROM covered`,
			[ownerId],
		);
		return rows;
	}

	async findPendingInFiles(manager: EntityManager, ownerId: Account['id']): Promise<PendingPaymentInFile[]> {
		const {rows} = await rawQuery<PendingPaymentInFile>(
			manager,
			`SELECT listed."transactionId", MIN(listed."bookedOn") AS "bookedOn"
			FROM (${LISTED_PENDING_SQL}) listed
			WHERE listed."transactionId" IS NOT NULL AND listed."bookedOn" IS NOT NULL
			GROUP BY listed."transactionId"`,
			[ownerId],
		);
		return rows;
	}

	async findListedPending(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
	): Promise<ListedPendingPayment[]> {
		const {rows} = await rawQuery<ListedPendingPayment>(
			manager,
			`SELECT DISTINCT ON (listed."transactionId") t."amount"::text AS "amount",
				to_char(t."bookingDate", 'YYYY-MM-DD') AS "day", listed."bookedOn", listed."balanceAfter", listed."importedAt"
			FROM (${LISTED_PENDING_SQL}) listed
			JOIN "bank_transactions" t ON t."id"::text = listed."transactionId"
			WHERE t."bankAccountId" = $2::uuid AND ${ownedBankAccountSql('$1', '$2::uuid')} AND ${sqlPending('t')}
				AND t."bookingDate" IS NOT NULL AND listed."bookedOn" IS NOT NULL
			ORDER BY listed."transactionId", listed."bookedOn", listed."balanceAfter" IS NULL, listed."importedAt"`,
			[ownerId, bankAccountId],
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
			WHERE bank_import."bankConnectionId" = $1 AND bank_import."accountId" = $2
				AND closing->'onlyPastDays' IS NULL`,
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
				"bankAccountIds" = array_remove(bank_import."bankAccountIds", $1::uuid),
				"createdBankAccountIds" = array_remove(bank_import."createdBankAccountIds", $1::uuid),
				"closingBalances" = COALESCE((
					SELECT jsonb_agg(entry) FROM jsonb_array_elements(bank_import."closingBalances") entry
					WHERE entry->>'bankAccountId' IS DISTINCT FROM $1::uuid::text
				), '[]'::jsonb),
				"statementGaps" = COALESCE((
					SELECT jsonb_agg(entry) FROM jsonb_array_elements(bank_import."statementGaps") entry
					WHERE entry->>'bankAccountId' IS DISTINCT FROM $1::uuid::text
				), '[]'::jsonb),
				"accountLastDays" = COALESCE((
					SELECT jsonb_agg(entry) FROM jsonb_array_elements(bank_import."accountLastDays") entry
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
			await manager.getRepository(BankImport).update(
				{id: record.id, accountId: ownerId},
				{
					bankAccountIds: [...new Set(record.bankAccountIds.map(renamed))],
					createdBankAccountIds: record.createdBankAccountIds.filter((id) => id !== from),
					closingBalances: record.closingBalances.map((closing) =>
						closing.bankAccountId === from
							? {...closing, bankAccountId: to.bankAccountId, onlyPastDays: true}
							: closing,
					),
					statementGaps: record.statementGaps.map((gap) => ({
						...gap,
						bankAccountId: renamed(gap.bankAccountId),
					})),
					accountLastDays: joinLastDays(
						record.accountLastDays.map((day) => ({...day, bankAccountId: renamed(day.bankAccountId)})),
					),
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
