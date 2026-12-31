import {Injectable, Logger} from '@nestjs/common';
import {
	BANK_TRANSACTION_UNDO_WINDOW_MS,
	type BankAccountJoinUndo as BankAccountJoinUndoResponse,
} from '@wisp/contracts';
import {createHash} from 'node:crypto';
import {DataSource, EntityManager, IsNull, LessThanOrEqual, Not} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {rawQuery} from '@core/database/raw-query';
import {safeErrorName} from '@core/errors/safe-error-name';
import {Clock} from '@core/time/clock';
import type {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BankAccountKeptApart} from '../connections/bank-account-kept-apart.entity';
import {REFERENCE_KEPT_MS, lockOwnerCorrections, undoWindowEnded} from '../corrections/correction-records';
import {DerivedDataRefreshService} from '../derived-data-refresh.service';
import {connectionError} from '../errors/banking.error';
import {ownedBankAccountSql, ownedTransactionSql} from '../owned-rows-sql';
import {
	changedSeriesDecisions,
	copySeriesDecisions,
	restoreSeriesDecisions,
} from '../recurring/recurring-series-decisions';
import {readRemovedBankPeriods, withoutPeriods} from '../sync/removed-bank-periods';
import {AccountHistoryWrite, AccountHistoryWriterService} from '../transactions/account-history-writer.service';
import {AccountRecordsCopy, ImportedRowRecords, ImportedRowRecordsRegistry} from '../transactions/imported-row-records';
import {BankAccountJoinUndoRow} from './bank-account-join-undo-row.entity';
import {BankAccountJoinUndo, JoinedRowsBefore} from './bank-account-join-undo.entity';
import {JoinUndoRefusedError} from './join-undo-refused.error';
import {restoreRows, whileTransactionExistsSql} from './restore-rows';

// apps/api/docs/corrections-and-undo.md, "Undoing a join": what counts as changed.
const DERIVED_TRANSACTION_COLUMNS = [
	'updatedAt',
	'date',
	'amountInBaseCurrency',
	'baseAmountMethod',
	'baseAmountRateDate',
	'displayDescription',
	'merchantKey',
	'ownTransferEvidence',
	'ownTransferCounterpartId',
	'currencyExchangeCounterpartId',
	'financialEventType',
	'financialEventSource',
	'financialEventRuleVersion',
	'category',
	'categoryStatus',
	'categorySource',
	'categoryConfidence',
	'categoryInputHash',
	'categoryAppliedInputHash',
	'categoryProvider',
	'categoryModel',
	'categoryPromptVersion',
	'categoryUpdatedAt',
	'categoryLastError',
	'categorySearchTrace',
	'categorySuggestions',
	'categoryWaitingUntil',
	'categoryRerunAt',
];

type JoinedPair = {imported: Pick<BankAccount, 'id'>; synced: Pick<BankAccount, 'id'>};

@Injectable()
export class BankAccountJoinUndoService {
	private readonly logger = new Logger(BankAccountJoinUndoService.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly historyWriter: AccountHistoryWriterService,
		private readonly importedRowRecords: ImportedRowRecordsRegistry,
		private readonly derivedDataRefresh: DerivedDataRefreshService,
		private readonly clock: Clock,
	) {}

	async recordJoin(
		{ownerId, manager}: AccountHistoryWrite,
		{imported, synced}: JoinedPair,
		join: () => Promise<void>,
	): Promise<string> {
		await lockOwnerCorrections(manager, ownerId);
		const records = this.importedRowRecords.records;
		const importRecords = await records.copyAccountRecords(manager, ownerId, [imported.id, synced.id]);
		const seriesHides = await copySeriesDecisions(manager, 'hidden', ownerId);
		const seriesCancellations = await copySeriesDecisions(manager, 'cancelled', ownerId);
		const {
			rows: [{id: undoId}],
		} = await rawQuery<{id: string}>(
			manager,
			`INSERT INTO "bank_account_join_undos" ("accountId", "importedBankAccountId", "syncedBankAccountId", "before")
			SELECT $1, $2, $3, jsonb_build_object(
				'account', (
					SELECT to_jsonb(bank_account) FROM "bank_accounts" bank_account
					WHERE bank_account."id" = $2 AND ${ownedBankAccountSql('$1', 'bank_account."id"')}
				),
				'importRecords', $4::jsonb,
				'keptApart', COALESCE((
					SELECT jsonb_agg(to_jsonb(pair)) FROM "bank_account_kept_apart" pair
					WHERE pair."importedBankAccountId" = $2 AND pair."accountId" = $1
				), '[]'::jsonb),
				'correctionRows', COALESCE((
					SELECT jsonb_agg(to_jsonb(recorded)) FROM "correction_undo_rows" recorded
					JOIN "bank_transactions" transaction ON transaction."id" = recorded."transactionId"
					WHERE transaction."bankAccountId" IN ($2, $3) AND ${ownedBankAccountSql('$1', 'transaction."bankAccountId"')}
				), '[]'::jsonb)
			)
			RETURNING "id"`,
			[ownerId, imported.id, synced.id, JSON.stringify(importRecords)],
		);
		await rawQuery(
			manager,
			`INSERT INTO "bank_account_join_undo_rows" ("undoId", "transactionId", "before", "tagIds")
			SELECT $1, transaction."id", to_jsonb(transaction), ${tagIdsSql('transaction."id"')}
			FROM "bank_transactions" transaction
			WHERE transaction."bankAccountId" = ANY($2::uuid[])
				AND ${ownedBankAccountSql('$3', 'transaction."bankAccountId"')}`,
			[undoId, [imported.id, synced.id], ownerId],
		);

		await join();

		await rawQuery(
			manager,
			`DELETE FROM "bank_account_join_undo_rows" kept USING "bank_transactions" transaction
			WHERE kept."undoId" = $1 AND transaction."id" = kept."transactionId"
				AND to_jsonb(transaction) = kept."before" AND kept."tagIds" = ${tagIdsSql('transaction."id"')}`,
			[undoId],
		);
		await rawQuery(
			manager,
			`UPDATE "bank_account_join_undos" SET "fingerprint" = $3, "before" = "before" || jsonb_build_object(
				'seriesHides', $4::jsonb,
				'seriesCancellations', $5::jsonb,
				'correctionRows', COALESCE((
					SELECT jsonb_agg(to_jsonb(earlier))
					FROM jsonb_populate_recordset(NULL::"correction_undo_rows", "before"->'correctionRows') earlier
					WHERE NOT EXISTS (
						SELECT 1 FROM "correction_undo_rows" recorded
						WHERE recorded."undoId" = earlier."undoId" AND recorded."transactionId" = earlier."transactionId"
					)
				), '[]'::jsonb)
			)
			WHERE "id" = $1 AND "accountId" = $2`,
			[
				undoId,
				ownerId,
				await joinedAccountFingerprint(manager, records, ownerId, synced.id, importRecords),
				JSON.stringify(await changedSeriesDecisions(manager, 'hidden', ownerId, seriesHides)),
				JSON.stringify(await changedSeriesDecisions(manager, 'cancelled', ownerId, seriesCancellations)),
			],
		);
		return undoId;
	}

	async undo(ownerId: Account['id'], undoId: string): Promise<void> {
		const found = await this.findOwned(this.dataSource.manager, ownerId, undoId);
		const connectionId = await this.findSyncedConnectionId(ownerId, found.syncedBankAccountId);
		if (!connectionId) {
			if (this.undoneOrRefuseExpired(found)) return;
			throw new JoinUndoRefusedError('undo_changed');
		}

		const undone = await this.historyWriter.write(
			ownerId,
			{syncedConnectionIds: [connectionId], fileConnection: 'create'},
			async ({manager, fileConnection}) => {
				await lockOwnerCorrections(manager, ownerId);
				const undo = await this.findOwned(manager, ownerId, undoId, {lock: true});
				if (this.undoneOrRefuseExpired(undo)) return false;
				if (
					!fileConnection ||
					(await this.findSyncedConnectionId(ownerId, undo.syncedBankAccountId, manager)) !== connectionId
				)
					throw new JoinUndoRefusedError('undo_changed');
				const before = undo.before!;
				const {importIds} = before.importRecords;
				const records = this.importedRowRecords.records;
				const locked = await records.lockImports(manager, ownerId, importIds);
				await rawQuery(
					manager,
					`SELECT transaction."id" FROM "bank_transactions" transaction
					WHERE transaction."bankAccountId" = $1 AND ${ownedBankAccountSql('$2', 'transaction."bankAccountId"')}
					ORDER BY transaction."id" FOR UPDATE`,
					[undo.syncedBankAccountId, ownerId],
				);
				if (
					locked.size !== importIds.length ||
					(await joinedAccountFingerprint(
						manager,
						records,
						ownerId,
						undo.syncedBankAccountId,
						before.importRecords,
					)) !== undo.fingerprint
				)
					throw new JoinUndoRefusedError('undo_changed');

				await restore(manager, records, ownerId, undo.id, before, fileConnection.id);
				await takeBackRemovedBankPeriods(manager, ownerId, undo.syncedBankAccountId, before.account);
				await manager
					.createQueryBuilder()
					.insert()
					.into(BankAccountKeptApart)
					.values({
						accountId: ownerId,
						importedBankAccountId: undo.importedBankAccountId,
						syncedBankAccountId: undo.syncedBankAccountId,
					})
					.orIgnore()
					.execute();
				await manager.delete(BankAccountJoinUndoRow, {undoId});
				await manager.update(
					BankAccountJoinUndo,
					{id: undoId, accountId: ownerId},
					{undoneAt: this.clock.now(), fingerprint: null, before: null},
				);
				return true;
			},
		);
		if (!undone) return;
		try {
			await this.derivedDataRefresh.refresh(ownerId, {kind: 'removal'});
		} catch (error) {
			this.logger.warn(`Derived data refresh after a join undo failed: ${safeErrorName(error)}`);
		}
	}

	async findUndoable(ownerId: Account['id']): Promise<Map<string, BankAccountJoinUndoResponse>> {
		const now = this.clock.now().getTime();
		const undos = await this.dataSource
			.getRepository(BankAccountJoinUndo)
			.createQueryBuilder('undo')
			.select(['undo.id', 'undo.importedBankAccountId', 'undo.syncedBankAccountId', 'undo.createdAt'])
			.where('undo.accountId = :ownerId', {ownerId})
			.andWhere('undo.fingerprint IS NOT NULL AND undo.createdAt > :since', {
				since: new Date(now - BANK_TRANSACTION_UNDO_WINDOW_MS),
			})
			.orderBy('undo.createdAt', 'DESC')
			.getMany();
		const newest = new Map<string, BankAccountJoinUndoResponse>();
		for (const undo of undos) {
			if (newest.has(undo.syncedBankAccountId)) continue;
			const undoableUntil = undo.createdAt.getTime() + BANK_TRANSACTION_UNDO_WINDOW_MS;
			newest.set(undo.syncedBankAccountId, {
				undoId: undo.id,
				importedAccountId: undo.importedBankAccountId,
				undoableUntil: new Date(undoableUntil).toISOString(),
				undoableForMs: undoableUntil - now,
			});
		}
		return newest;
	}

	async deleteOld(): Promise<void> {
		const pastHour = new Date(this.clock.now().getTime() - BANK_TRANSACTION_UNDO_WINDOW_MS);
		await this.dataSource.transaction(async (manager) => {
			await manager.update(
				BankAccountJoinUndo,
				{createdAt: LessThanOrEqual(pastHour), before: Not(IsNull())},
				{before: null, fingerprint: null},
			);
			await manager
				.createQueryBuilder()
				.delete()
				.from(BankAccountJoinUndoRow)
				.where(
					'"undoId" IN (SELECT join_undo."id" FROM "bank_account_join_undos" join_undo WHERE join_undo."before" IS NULL)',
				)
				.execute();
		});
		await this.dataSource
			.getRepository(BankAccountJoinUndo)
			.delete({createdAt: LessThanOrEqual(new Date(pastHour.getTime() - REFERENCE_KEPT_MS))});
	}

	private async findOwned(
		manager: EntityManager,
		ownerId: Account['id'],
		undoId: string,
		{lock = false}: {lock?: boolean} = {},
	): Promise<BankAccountJoinUndo> {
		const undo = await manager.getRepository(BankAccountJoinUndo).findOne({
			where: {id: undoId, accountId: ownerId},
			...(lock ? {lock: {mode: 'pessimistic_write' as const}} : {}),
		});
		if (!undo) throw connectionError(404, 'join_not_found');
		return undo;
	}

	private undoneOrRefuseExpired({undoneAt, before, createdAt}: BankAccountJoinUndo): boolean {
		if (undoneAt) return true;
		if (!before || undoWindowEnded(createdAt, this.clock.now())) throw new JoinUndoRefusedError('undo_expired');
		return false;
	}

	private async findSyncedConnectionId(
		ownerId: Account['id'],
		syncedBankAccountId: string,
		manager: EntityManager = this.dataSource.manager,
	): Promise<string | null> {
		const {
			rows: [found],
		} = await rawQuery<{id: string}>(
			manager,
			`SELECT connection."id" FROM "bank_accounts" bank_account
			JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
			WHERE bank_account."id" = $1 AND ${ownedBankAccountSql('$2', 'bank_account."id"')} AND connection."provider" <> 'file'
			FOR KEY SHARE OF bank_account`,
			[syncedBankAccountId, ownerId],
		);
		return found?.id ?? null;
	}
}

function tagIdsSql(transactionId: string): string {
	return `ARRAY(
		SELECT tagged."tagId" FROM "bank_transaction_tags" tagged WHERE tagged."transactionId" = ${transactionId} ORDER BY 1
	)`;
}

async function joinedAccountFingerprint(
	manager: EntityManager,
	records: ImportedRowRecords,
	ownerId: Account['id'],
	bankAccountId: string,
	importRecords: AccountRecordsCopy,
): Promise<string> {
	const {
		rows: [{transactions}],
	} = await rawQuery<{transactions: string}>(
		manager,
		`SELECT md5(COALESCE(string_agg(state, '|' ORDER BY "id"), '')) AS "transactions" FROM (
			SELECT transaction."id", ((to_jsonb(transaction) - $3::text[]) || jsonb_build_object(
				'manualCategory', CASE WHEN transaction."categorySource" = 'MANUAL' THEN transaction."category" END,
				'tagIds', to_jsonb(${tagIdsSql('transaction."id"')})
			))::text AS state
			FROM "bank_transactions" transaction
			WHERE transaction."bankAccountId" = $1 AND ${ownedBankAccountSql('$2', 'transaction."bankAccountId"')}
		) states`,
		[bankAccountId, ownerId, DERIVED_TRANSACTION_COLUMNS],
	);
	const imports = await records.fingerprintAccountRecords(manager, ownerId, importRecords);
	return createHash('sha256').update(`${transactions}|${imports}`).digest('hex');
}

async function takeBackRemovedBankPeriods(
	manager: EntityManager,
	ownerId: Account['id'],
	syncedBankAccountId: BankAccount['id'],
	imported: JoinedRowsBefore['account'],
): Promise<void> {
	const added = readRemovedBankPeriods(imported.removedBankPeriods);
	if (added.length === 0) return;
	const accounts = manager.getRepository(BankAccount);
	const owned = {id: syncedBankAccountId, bankConnection: {accountId: ownerId}};
	const synced = await accounts.findOneOrFail({
		select: {id: true, removedBankPeriods: true},
		where: owned,
	});
	const left = withoutPeriods(readRemovedBankPeriods(synced.removedBankPeriods), added);
	await accounts
		.createQueryBuilder()
		.update()
		.set({...KEEP_UPDATED_AT, removedBankPeriods: left.length > 0 ? left : null})
		.where('"id" = :id', {id: syncedBankAccountId})
		.andWhere(ownedBankAccountSql(':ownerId', '"id"'), {ownerId})
		.execute();
}

function restoredTransactionSql(column: string, undoId: string): string {
	return whileTransactionExistsSql(
		column,
		`SELECT "transactionId" FROM "bank_account_join_undo_rows" WHERE "undoId" = ${undoId}`,
	);
}

async function restore(
	manager: EntityManager,
	records: ImportedRowRecords,
	ownerId: Account['id'],
	undoId: BankAccountJoinUndo['id'],
	{account, importRecords, keptApart, seriesHides, seriesCancellations = [], correctionRows}: JoinedRowsBefore,
	fileConnectionId: string,
): Promise<void> {
	await restoreRows(manager, {
		table: 'bank_accounts',
		rowsAsEarlier: `jsonb_populate_record(NULL::"bank_accounts", $1::jsonb) earlier`,
		values: {bankConnectionId: '$2::uuid'},
		onConflict: 'keep',
		params: [account, fileConnectionId],
	});
	await restoreRows(manager, {
		table: 'bank_transactions',
		rowsAsEarlier: `"bank_account_join_undo_rows" kept
			CROSS JOIN LATERAL jsonb_populate_record(NULL::"bank_transactions", kept."before") earlier`,
		where: `kept."undoId" = $1 AND ${ownedBankAccountSql('$2', 'earlier."bankAccountId"')}`,
		values: {
			ownTransferCounterpartId: restoredTransactionSql('earlier."ownTransferCounterpartId"', '$1'),
			currencyExchangeCounterpartId: restoredTransactionSql('earlier."currencyExchangeCounterpartId"', '$1'),
		},
		onConflict: 'replace',
		params: [undoId, ownerId],
	});
	await manager
		.createQueryBuilder()
		.delete()
		.from('bank_transaction_tags')
		.where(
			'"transactionId" IN (SELECT kept."transactionId" FROM "bank_account_join_undo_rows" kept WHERE kept."undoId" = :undoId)',
			{
				undoId,
			},
		)
		.andWhere(ownedTransactionSql(':ownerId', '"transactionId"'), {ownerId})
		.execute();
	await rawQuery(
		manager,
		`INSERT INTO "bank_transaction_tags" ("transactionId", "tagId")
		SELECT kept."transactionId", tag."id" FROM "bank_account_join_undo_rows" kept
		JOIN "tags" tag ON tag."id" = ANY(kept."tagIds") AND tag."accountId" = $2
		WHERE kept."undoId" = $1 AND ${ownedTransactionSql('$2', 'kept."transactionId"')}`,
		[undoId, ownerId],
	);

	await records.restoreAccountRecords(manager, ownerId, importRecords, {
		from: account.bankConnectionId as string,
		to: fileConnectionId,
	});
	await restoreRows(manager, {
		table: 'bank_account_kept_apart',
		rowsAsEarlier: `jsonb_populate_recordset(NULL::"bank_account_kept_apart", $1::jsonb) earlier`,
		where: `earlier."accountId" = $2 AND ${ownedBankAccountSql('$2', 'earlier."syncedBankAccountId"')}`,
		onConflict: 'keep',
		params: [JSON.stringify(keptApart), ownerId],
	});
	await restoreSeriesDecisions(manager, 'hidden', ownerId, seriesHides);
	await restoreSeriesDecisions(manager, 'cancelled', ownerId, seriesCancellations);
	await restoreRows(manager, {
		table: 'correction_undo_rows',
		rowsAsEarlier: `jsonb_populate_recordset(NULL::"correction_undo_rows", $1::jsonb) earlier`,
		where: `earlier."undoId" IN (
				SELECT "id" FROM "correction_undos" WHERE "accountId" = $2 AND "replacedAt" IS NULL AND "restored" IS NULL
			)
			AND ${ownedTransactionSql('$2', 'earlier."transactionId"')}`,
		onConflict: 'keep',
		params: [JSON.stringify(correctionRows), ownerId],
	});
}
