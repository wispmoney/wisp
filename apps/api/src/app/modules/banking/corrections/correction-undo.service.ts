import {InjectQueue} from '@nestjs/bullmq';
import {Injectable, Logger, NotFoundException, OnModuleInit} from '@nestjs/common';
import type {BankTransactionUndoResult} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {DataSource, EntityManager, IsNull, LessThanOrEqual, Not} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {rawQuery} from '@core/database/raw-query';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {
	CORRECTION_UNDO_CLEANUP_SCHEDULER_ID,
	CORRECTION_UNDO_QUEUE,
	DELETE_OLD_CORRECTION_UNDOS_JOB,
} from '@core/queue/queue.constants';
import {Clock} from '@core/time/clock';
import type {Account} from '@modules/account/account.entity';

import {CORRECTION_NOT_FOUND} from '../api/constants/banking-messages.constants';
import {BankTransaction} from '../bank-transaction.entity';
import {safeErrorName} from '../banking.utils';
import {createBankTransactionCategorizationInputHash} from '../categorization/bank-transaction-categorization-input';
import {isManualCategorySource} from '../categorization/bank-transaction-categorization.types';
import {CategorizationScheduler} from '../categorization/categorization-scheduler.service';
import {restoredCategorySql} from '../categorization/category-fields';
import {ownedBankAccountSql, ownedTransactionSql} from '../owned-rows-sql';
import {AccountHistoryWriterService} from '../services/account-history-writer.service';
import {createOwnerScopedQuery} from '../services/bank-transaction-filters';
import {BANK_CONNECTION_PROVIDERS} from '../services/banking-sync.constants';
import {
	type Correction,
	REFERENCE_KEPT_MS,
	UNDO_WINDOW_MS,
	findCorrection,
	lockOwnedTransactions,
	lockOwnerCorrections,
	undoWindowEnded,
} from './correction-records';
import {CorrectionUndoRefusedException} from './correction-undo-refused.exception';
import {CorrectionUndoRow} from './correction-undo-row.entity';
import {CorrectionUndo} from './correction-undo.entity';

type Restored = {count: number; waitingIds: string[]};

type Undone = {result: BankTransactionUndoResult; waitingIds: string[]};

class LeasesMissing extends Error {
	constructor(readonly connectionIds: string[]) {
		super('Undo needs more sync leases');
	}
}

@Injectable()
export class CorrectionUndoService implements OnModuleInit {
	private readonly logger = new Logger(CorrectionUndoService.name);

	constructor(
		private readonly dataSource: DataSource,
		@InjectQueue(CORRECTION_UNDO_QUEUE) private readonly queue: Queue,
		private readonly accountHistoryWriter: AccountHistoryWriterService,
		private readonly scheduler: CategorizationScheduler,
		private readonly clock: Clock,
		private readonly configurationService: ConfigurationService,
	) {}

	async onModuleInit(): Promise<void> {
		await bootstrapJobScheduler(
			this.queue,
			{
				schedulerId: CORRECTION_UNDO_CLEANUP_SCHEDULER_ID,
				jobName: DELETE_OLD_CORRECTION_UNDOS_JOB,
				pattern: '35 * * * *',
			},
			{enabled: true, configurationService: this.configurationService, logger: this.logger},
		);
	}

	async undo(ownerId: Account['id'], undoId: CorrectionUndo['id']): Promise<BankTransactionUndoResult> {
		const answered = this.answered(await this.findOwned(this.dataSource.manager, ownerId, undoId));
		if (answered) return answered;
		let syncedConnectionIds = await this.findSyncedConnectionIds(this.dataSource.manager, ownerId, undoId);
		let undone: Undone | null = null;
		while (!undone) {
			try {
				undone = await this.accountHistoryWriter.write(ownerId, {syncedConnectionIds}, ({manager}) =>
					this.restoreLocked(manager, ownerId, undoId, syncedConnectionIds),
				);
			} catch (error) {
				if (!(error instanceof LeasesMissing)) throw error;
				syncedConnectionIds = [...syncedConnectionIds, ...error.connectionIds];
			}
		}
		const {result, waitingIds} = undone;
		try {
			await this.scheduler.enqueueForTransactions(waitingIds, undoId);
		} catch (error) {
			this.logger.warn(`Enqueueing rows an undo returned to waiting failed: ${safeErrorName(error)}`);
		}
		return result;
	}

	private async restoreLocked(
		manager: EntityManager,
		ownerId: Account['id'],
		undoId: CorrectionUndo['id'],
		heldConnectionIds: readonly string[],
	): Promise<Undone> {
		await lockOwnerCorrections(manager, ownerId);
		const undo = await this.findOwned(manager, ownerId, undoId);
		const answeredMeanwhile = this.answered(undo);
		if (answeredMeanwhile) return {result: answeredMeanwhile, waitingIds: []};
		const recorded = await manager
			.getRepository(CorrectionUndoRow)
			.createQueryBuilder('recorded')
			.innerJoin('recorded.undo', 'undo')
			.where('recorded.undoId = :undoId AND undo.accountId = :ownerId', {undoId, ownerId})
			.getMany();
		const rows = await lockOwnedTransactions(
			manager,
			ownerId,
			recorded.map(({transactionId}) => transactionId),
		);
		const missing = [
			...new Set(
				rows
					.map(({bankAccount}) => bankAccount.bankConnection)
					.filter(({provider}) => provider !== BANK_CONNECTION_PROVIDERS.FILE)
					.map(({id}) => id),
			),
		].filter((id) => !heldConnectionIds.includes(id));
		if (missing.length > 0) throw new LeasesMissing(missing);
		const restored = await restoreCorrectedRows(manager, ownerId, undo.id, undo.correction!, recorded, rows);
		await manager
			.createQueryBuilder()
			.delete()
			.from(CorrectionUndoRow)
			.where(
				'"undoId" IN (SELECT correction_undo."id" FROM "correction_undos" correction_undo WHERE correction_undo."id" = :undoId AND correction_undo."accountId" = :ownerId)',
				{undoId, ownerId},
			)
			.execute();
		await manager.update(
			CorrectionUndo,
			{id: undoId, accountId: ownerId},
			{restored: restored.count, correction: null},
		);
		return {result: toResult(undo.changed, restored.count), waitingIds: restored.waitingIds};
	}

	async deleteOld(): Promise<void> {
		const pastHour = new Date(this.clock.now().getTime() - UNDO_WINDOW_MS);
		await this.dataSource
			.createQueryBuilder()
			.delete()
			.from(CorrectionUndoRow)
			.where(
				'"undoId" IN (SELECT correction_undo."id" FROM "correction_undos" correction_undo WHERE correction_undo."createdAt" <= :pastHour)',
				{
					pastHour,
				},
			)
			.execute();
		const undos = this.dataSource.getRepository(CorrectionUndo);
		await undos.update({createdAt: LessThanOrEqual(pastHour), correction: Not(IsNull())}, {correction: null});
		await undos.delete({createdAt: LessThanOrEqual(new Date(pastHour.getTime() - REFERENCE_KEPT_MS))});
	}

	private async findOwned(manager: EntityManager, ownerId: Account['id'], undoId: string): Promise<CorrectionUndo> {
		const undo = await findCorrection(manager, ownerId, undoId);
		if (!undo) throw new NotFoundException(CORRECTION_NOT_FOUND);
		return undo;
	}

	private answered({changed, restored, replacedAt, createdAt}: CorrectionUndo): BankTransactionUndoResult | null {
		if (restored !== null) return toResult(changed, restored);
		if (replacedAt) throw new CorrectionUndoRefusedException('undo_replaced');
		if (undoWindowEnded(createdAt, this.clock.now())) throw new CorrectionUndoRefusedException('undo_expired');
		return null;
	}

	private async findSyncedConnectionIds(
		manager: EntityManager,
		ownerId: Account['id'],
		undoId: string,
	): Promise<string[]> {
		const rows = await createOwnerScopedQuery(manager.getRepository(BankTransaction), ownerId)
			.innerJoin(CorrectionUndoRow, 'recorded', 'recorded.transactionId = transaction.id')
			.select('DISTINCT connection.id', 'id')
			.andWhere('recorded.undoId = :undoId', {undoId})
			.andWhere('connection.provider <> :fileProvider', {fileProvider: BANK_CONNECTION_PROVIDERS.FILE})
			.getRawMany<{id: string}>();
		return rows.map(({id}) => id);
	}
}

const toResult = (changed: number, restored: number): BankTransactionUndoResult => ({
	restored,
	skipped: changed - restored,
});

async function restoreCorrectedRows(
	manager: EntityManager,
	ownerId: Account['id'],
	undoId: CorrectionUndo['id'],
	correction: Correction,
	recorded: readonly CorrectionUndoRow[],
	rows: readonly BankTransaction[],
): Promise<Restored> {
	if (correction.kind === 'CATEGORY') return restoreCategories(manager, ownerId, undoId, recorded, rows);
	const ids = rows.map(({id}) => id);
	if (correction.kind === 'TAG') {
		const {affected} = await manager
			.createQueryBuilder()
			.delete()
			.from('bank_transaction_tags')
			.where(
				'"tagId" IN (SELECT owned_tag."id" FROM "tags" owned_tag WHERE owned_tag."id" = :tagId AND owned_tag."accountId" = :ownerId)',
				{
					tagId: correction.tagId,
					ownerId,
				},
			)
			.andWhere('"transactionId" = ANY(:ids::uuid[])', {ids})
			.andWhere(ownedTransactionSql(':ownerId', '"transactionId"'))
			.execute();
		return {count: affected ?? 0, waitingIds: []};
	}
	const {affected} = await manager
		.createQueryBuilder()
		.update(BankTransaction)
		.set({...KEEP_UPDATED_AT, leftOutOfTotals: !correction.leftOutOfTotals})
		.where('"id" = ANY(:ids::uuid[])', {ids})
		.andWhere('"leftOutOfTotals" = :leftOutOfTotals', {leftOutOfTotals: correction.leftOutOfTotals})
		.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
		.execute();
	return {count: affected ?? 0, waitingIds: []};
}

async function restoreCategories(
	manager: EntityManager,
	ownerId: Account['id'],
	undoId: string,
	recorded: readonly CorrectionUndoRow[],
	rows: readonly BankTransaction[],
): Promise<Restored> {
	const recordedById = new Map(recorded.map((row) => [row.transactionId, row]));
	const asLeft = rows.filter((row) => isAsLeft(row, recordedById.get(row.id)!));
	const inputChangedIds = asLeft
		.filter((row) => createBankTransactionCategorizationInputHash(row) !== recordedById.get(row.id)!.inputHash)
		.map(({id}) => id);
	const {rows: restored} = await rawQuery<{id: string; categoryStatus: string}>(
		manager,
		`UPDATE "bank_transactions" current
		SET ${restoredCategorySql({current: 'current', earlier: 'earlier', inputChanged: 'current."id" = ANY($3::uuid[])'})}
		FROM "correction_undo_rows" recorded
		CROSS JOIN LATERAL jsonb_populate_record(NULL::"bank_transactions", recorded."before") earlier
		WHERE recorded."undoId" = $1 AND recorded."transactionId" = current."id" AND current."id" = ANY($2::uuid[])
			AND ${ownedBankAccountSql('$4', 'current."bankAccountId"')}
		RETURNING current."id", current."categoryStatus"`,
		[undoId, asLeft.map(({id}) => id), inputChangedIds, ownerId],
	);
	return {
		count: restored.length,
		waitingIds: restored
			.filter(({categoryStatus}) => ['PENDING', 'SKIPPED'].includes(categoryStatus))
			.map(({id}) => id),
	};
}

function isAsLeft(row: BankTransaction, {role, category, before}: CorrectionUndoRow): boolean {
	if (
		row.ownTransferEvidence !== before!.ownTransferEvidence ||
		row.financialEventType !== before!.financialEventType
	)
		return false;
	if (role === 'CHOICE') return isManualCategorySource(row.categorySource) && row.category === category;
	if (role === 'APPLIED') return row.categorySource === 'HISTORY' && row.category === category;
	return !isManualCategorySource(row.categorySource);
}
