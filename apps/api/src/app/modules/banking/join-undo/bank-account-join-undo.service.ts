import {Injectable, Logger, NotFoundException} from '@nestjs/common';
import type {BankAccountJoinUndo as BankAccountJoinUndoResponse} from '@wisp/contracts';
import {createHash} from 'node:crypto';
import {DataSource, EntityManager} from 'typeorm';

import {Clock} from '@core/time/clock';
import type {Account} from '@modules/account/account.entity';

import {JOIN_UNDO_NOT_FOUND} from '../api/constants/banking-messages.constants';
import type {BankAccount} from '../bank-account.entity';
import {safeErrorName} from '../banking.utils';
import {REFERENCE_KEPT_MS, UNDO_WINDOW_MS, lockOwnerCorrections} from '../corrections/correction-records';
import {ownedBankAccountSql, ownedTransactionSql} from '../owned-rows-sql';
import {changedSeriesHides, copySeriesHides, restoreSeriesHides} from '../recurring/recurring-series-hides';
import {AccountHistoryWrite, AccountHistoryWriterService} from '../services/account-history-writer.service';
import {DerivedDataRefreshService} from '../services/derived-data-refresh.service';
import {AccountRecordsCopy, ImportedRowRecords, ImportedRowRecordsRegistry} from '../services/imported-row-records';
import {BankAccountJoinUndo, JoinedRowsBefore} from './bank-account-join-undo.entity';
import {JoinUndoRefusedException} from './join-undo-refused.exception';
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
		const seriesHides = await copySeriesHides(manager, ownerId);
		const [{id: undoId}] = await manager.query<Array<{id: string}>>(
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
					WHERE transaction."bankAccountId" = $2 AND ${ownedBankAccountSql('$1', 'transaction."bankAccountId"')}
				), '[]'::jsonb)
			)
			RETURNING "id"`,
			[ownerId, imported.id, synced.id, JSON.stringify(importRecords)],
		);
		await manager.query(
			`INSERT INTO "bank_account_join_undo_rows" ("undoId", "transactionId", "before", "tagIds")
			SELECT $1, transaction."id", to_jsonb(transaction), ${tagIdsSql('transaction."id"')}
			FROM "bank_transactions" transaction
			WHERE transaction."bankAccountId" = ANY($2::uuid[])
				AND ${ownedBankAccountSql('$3', 'transaction."bankAccountId"')}`,
			[undoId, [imported.id, synced.id], ownerId],
		);

		await join();

		await manager.query(
			`DELETE FROM "bank_account_join_undo_rows" kept USING "bank_transactions" transaction
			WHERE kept."undoId" = $1 AND transaction."id" = kept."transactionId"
				AND to_jsonb(transaction) = kept."before" AND kept."tagIds" = ${tagIdsSql('transaction."id"')}`,
			[undoId],
		);
		await manager.query(
			`UPDATE "bank_account_join_undos" SET "fingerprint" = $3, "before" = "before" || jsonb_build_object('seriesHides', $4::jsonb)
			WHERE "id" = $1 AND "accountId" = $2`,
			[
				undoId,
				ownerId,
				await joinedAccountFingerprint(manager, records, ownerId, synced.id, importRecords),
				JSON.stringify(await changedSeriesHides(manager, ownerId, seriesHides)),
			],
		);
		return undoId;
	}

	async undo(ownerId: Account['id'], undoId: string): Promise<void> {
		const found = await this.findOwned(this.dataSource.manager, ownerId, undoId);
		const connectionId = await this.findSyncedConnectionId(ownerId, found.syncedBankAccountId);
		if (!connectionId) {
			if (this.undoneOrRefuseExpired(found)) return;
			throw new JoinUndoRefusedException('undo_changed');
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
					throw new JoinUndoRefusedException('undo_changed');
				const before = undo.before!;
				const {importIds} = before.importRecords;
				const locked = await this.importedRowRecords.records.lockImports(manager, ownerId, importIds);
				await manager.query(
					`SELECT transaction."id" FROM "bank_transactions" transaction
					WHERE transaction."bankAccountId" = $1 AND ${ownedBankAccountSql('$2', 'transaction."bankAccountId"')}
					ORDER BY transaction."id" FOR UPDATE`,
					[undo.syncedBankAccountId, ownerId],
				);
				if (
					locked.size !== importIds.length ||
					(await joinedAccountFingerprint(
						manager,
						this.importedRowRecords.records,
						ownerId,
						undo.syncedBankAccountId,
						before.importRecords,
					)) !== undo.fingerprint
				)
					throw new JoinUndoRefusedException('undo_changed');

				await restore(manager, this.importedRowRecords.records, ownerId, undo, fileConnection.id);
				await manager.query(
					`INSERT INTO "bank_account_kept_apart" ("accountId", "importedBankAccountId", "syncedBankAccountId")
					VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
					[ownerId, undo.importedBankAccountId, undo.syncedBankAccountId],
				);
				await manager.query(`DELETE FROM "bank_account_join_undo_rows" WHERE "undoId" = $1`, [undoId]);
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
		const undos = await this.dataSource
			.getRepository(BankAccountJoinUndo)
			.createQueryBuilder('undo')
			.select(['undo.id', 'undo.importedBankAccountId', 'undo.syncedBankAccountId', 'undo.createdAt'])
			.where('undo.accountId = :ownerId', {ownerId})
			.andWhere('undo.fingerprint IS NOT NULL AND undo.createdAt > :since', {
				since: new Date(this.clock.now().getTime() - UNDO_WINDOW_MS),
			})
			.orderBy('undo.createdAt', 'DESC')
			.getMany();
		const newest = new Map<string, BankAccountJoinUndoResponse>();
		for (const undo of undos) {
			if (newest.has(undo.syncedBankAccountId)) continue;
			newest.set(undo.syncedBankAccountId, {
				undoId: undo.id,
				importedAccountId: undo.importedBankAccountId,
				undoableUntil: new Date(undo.createdAt.getTime() + UNDO_WINDOW_MS).toISOString(),
			});
		}
		return newest;
	}

	async deleteOld(): Promise<void> {
		const pastHour = new Date(this.clock.now().getTime() - UNDO_WINDOW_MS);
		await this.dataSource.transaction(async (manager) => {
			await manager.query(
				`UPDATE "bank_account_join_undos" SET "before" = NULL, "fingerprint" = NULL
				WHERE "createdAt" <= $1 AND "before" IS NOT NULL`,
				[pastHour],
			);
			await manager.query(
				`DELETE FROM "bank_account_join_undo_rows" kept USING "bank_account_join_undos" undo
				WHERE undo."id" = kept."undoId" AND undo."before" IS NULL`,
			);
		});
		await this.dataSource.query(`DELETE FROM "bank_account_join_undos" WHERE "createdAt" <= $1`, [
			new Date(pastHour.getTime() - REFERENCE_KEPT_MS),
		]);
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
		if (!undo) throw new NotFoundException(JOIN_UNDO_NOT_FOUND);
		return undo;
	}

	private undoneOrRefuseExpired({undoneAt, before, createdAt}: BankAccountJoinUndo): boolean {
		if (undoneAt) return true;
		if (!before || createdAt.getTime() + UNDO_WINDOW_MS <= this.clock.now().getTime())
			throw new JoinUndoRefusedException('undo_expired');
		return false;
	}

	private async findSyncedConnectionId(
		ownerId: Account['id'],
		syncedBankAccountId: string,
		manager: EntityManager = this.dataSource.manager,
	): Promise<string | null> {
		const [found] = await manager.query<Array<{id: string}>>(
			`SELECT connection."id" FROM "bank_accounts" bank_account
			JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
			WHERE bank_account."id" = $1 AND connection."accountId" = $2 AND connection."provider" <> 'file'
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
	const [{transactions}] = await manager.query<Array<{transactions: string}>>(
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
	{id: undoId, before}: BankAccountJoinUndo,
	fileConnectionId: string,
): Promise<void> {
	const {account, importRecords, keptApart, seriesHides, correctionRows} = before as JoinedRowsBefore;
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
	await manager.query(
		`DELETE FROM "bank_transaction_tags" tagged USING "bank_account_join_undo_rows" kept
		WHERE kept."undoId" = $1 AND tagged."transactionId" = kept."transactionId"
			AND ${ownedTransactionSql('$2', 'tagged."transactionId"')}`,
		[undoId, ownerId],
	);
	await manager.query(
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
	await restoreSeriesHides(manager, ownerId, seriesHides);
	await restoreRows(manager, {
		table: 'correction_undo_rows',
		rowsAsEarlier: `jsonb_populate_recordset(NULL::"correction_undo_rows", $1::jsonb) earlier`,
		where: `earlier."undoId" IN (SELECT "id" FROM "correction_undos" WHERE "accountId" = $2)
			AND ${ownedTransactionSql('$2', 'earlier."transactionId"')}`,
		onConflict: 'keep',
		params: [JSON.stringify(correctionRows), ownerId],
	});
}
