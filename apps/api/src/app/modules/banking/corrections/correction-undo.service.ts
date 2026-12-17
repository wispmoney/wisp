import {InjectQueue} from '@nestjs/bullmq';
import {Injectable, Logger, NotFoundException, OnModuleInit} from '@nestjs/common';
import type {BankTransactionUndoResult} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {DataSource, EntityManager} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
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
import {BANK_CONNECTION_PROVIDERS} from '../services/banking-sync.constants';
import {UNDO_WINDOW_MS, findCorrection, lockOwnedTransactions, lockOwnerCorrections} from './correction-records';
import {CorrectionUndoRefusedException} from './correction-undo-refused.exception';
import {CorrectionUndoRow} from './correction-undo-row.entity';
import {CorrectionUndo} from './correction-undo.entity';

/** How long a reference that can't be used any more is still answered with the reason. */
const REFERENCE_KEPT_MS = 24 * 60 * 60 * 1000;

type Restored = {count: number; waitingIds: string[]};

/** Rows a retry recorded while the undo waited are at banks it holds no sync lease for. */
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

	/**
	 * Puts every row that is still as the correction left it back to what it was, and leaves the others alone. Undoing
	 * again answers as the first time and writes nothing.
	 */
	async undo(ownerId: Account['id'], undoId: CorrectionUndo['id']): Promise<BankTransactionUndoResult> {
		// Before any lock, so another owner's reference is answered 404 and nothing else.
		const answered = this.answered(await this.findOwned(this.dataSource.manager, ownerId, undoId));
		if (answered) return answered;
		let syncedConnectionIds = await this.findSyncedConnectionIds(this.dataSource.manager, ownerId, undoId);
		let undone: {result: BankTransactionUndoResult; waitingIds: string[]} | null = null;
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
		// The write is committed: a failed enqueue leaves the rows waiting for the scheduler's sweep.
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
	): Promise<{result: BankTransactionUndoResult; waitingIds: string[]}> {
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
		// Read from the locked rows: a retry may have recorded rows, or a join moved one to another bank, since the
		// leases were taken, and neither can change them now.
		const missing = [
			...new Set(
				rows
					.map(({bankAccount}) => bankAccount.bankConnection)
					.filter(({provider}) => provider !== BANK_CONNECTION_PROVIDERS.FILE)
					.map(({id}) => id),
			),
		].filter((id) => !heldConnectionIds.includes(id));
		if (missing.length > 0) throw new LeasesMissing(missing);
		const restored = await restoreRows(manager, ownerId, undo, recorded, rows);
		await manager.query(
			`DELETE FROM "correction_undo_rows" recorded USING "correction_undos" undo
			WHERE undo."id" = recorded."undoId" AND undo."id" = $1 AND undo."accountId" = $2`,
			[undoId, ownerId],
		);
		await manager.update(
			CorrectionUndo,
			{id: undoId, accountId: ownerId},
			{restored: restored.count, correction: null},
		);
		return {result: toResult(undo.changed, restored.count), waitingIds: restored.waitingIds};
	}

	async deleteOld(): Promise<void> {
		const now = this.clock.now().getTime();
		await this.dataSource.query(
			`DELETE FROM "correction_undo_rows" recorded USING "correction_undos" undo
			WHERE undo."id" = recorded."undoId" AND undo."createdAt" <= $1`,
			[new Date(now - UNDO_WINDOW_MS)],
		);
		await this.dataSource.query(
			`UPDATE "correction_undos" SET "correction" = NULL WHERE "createdAt" <= $1 AND "correction" IS NOT NULL`,
			[new Date(now - UNDO_WINDOW_MS)],
		);
		await this.dataSource.query(`DELETE FROM "correction_undos" WHERE "createdAt" <= $1`, [
			new Date(now - UNDO_WINDOW_MS - REFERENCE_KEPT_MS),
		]);
	}

	private async findOwned(manager: EntityManager, ownerId: Account['id'], undoId: string): Promise<CorrectionUndo> {
		const undo = await findCorrection(manager, ownerId, undoId);
		if (!undo) throw new NotFoundException(CORRECTION_NOT_FOUND);
		return undo;
	}

	/** The answer of a correction undone before, or null when it can be undone now; otherwise refuses it. */
	private answered({changed, restored, replacedAt, createdAt}: CorrectionUndo): BankTransactionUndoResult | null {
		if (restored !== null) return toResult(changed, restored);
		if (replacedAt) throw new CorrectionUndoRefusedException('undo_replaced');
		if (createdAt.getTime() + UNDO_WINDOW_MS <= this.clock.now().getTime())
			throw new CorrectionUndoRefusedException('undo_expired');
		return null;
	}

	private async findSyncedConnectionIds(
		manager: EntityManager,
		ownerId: Account['id'],
		undoId: string,
	): Promise<string[]> {
		const rows = await manager.query<Array<{id: string}>>(
			`SELECT DISTINCT connection."id" FROM "correction_undo_rows" recorded
			JOIN "bank_transactions" transaction ON transaction."id" = recorded."transactionId"
			JOIN "bank_accounts" bank_account ON bank_account."id" = transaction."bankAccountId"
			JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
			WHERE recorded."undoId" = $1 AND connection."accountId" = $2 AND connection."provider" <> $3`,
			[undoId, ownerId, BANK_CONNECTION_PROVIDERS.FILE],
		);
		return rows.map(({id}) => id);
	}
}

const toResult = (changed: number, restored: number): BankTransactionUndoResult => ({
	restored,
	skipped: changed - restored,
});

async function restoreRows(
	manager: EntityManager,
	ownerId: Account['id'],
	{id: undoId, correction}: CorrectionUndo,
	recorded: readonly CorrectionUndoRow[],
	rows: readonly BankTransaction[],
): Promise<Restored> {
	if (correction!.kind === 'CATEGORY') return restoreCategories(manager, ownerId, undoId, recorded, rows);
	const ids = rows.map(({id}) => id);
	if (correction!.kind === 'TAG') {
		const [removed] = await manager.query<[unknown[], number]>(
			`DELETE FROM "bank_transaction_tags" tagged USING "tags" tag
			WHERE tag."id" = tagged."tagId" AND tag."id" = $1 AND tag."accountId" = $3
				AND tagged."transactionId" = ANY($2::uuid[]) AND ${ownedTransactionSql('$3', 'tagged."transactionId"')}
			RETURNING tagged."transactionId"`,
			[correction!.tagId, ids, ownerId],
		);
		return {count: removed.length, waitingIds: []};
	}
	const [counted] = await manager.query<[unknown[], number]>(
		`UPDATE "bank_transactions" transaction SET "leftOutOfTotals" = NOT $1::boolean
		WHERE transaction."id" = ANY($2::uuid[]) AND transaction."leftOutOfTotals" = $1
			AND ${ownedBankAccountSql('$3', 'transaction."bankAccountId"')}
		RETURNING transaction."id"`,
		[correction!.leftOutOfTotals, ids, ownerId],
	);
	return {count: counted.length, waitingIds: []};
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
	const [restored] = await manager.query<[Array<{id: string; categoryStatus: string}>, number]>(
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

/**
 * Whether nothing but the correction decided the row's category. The model's answer to a row the correction sent back to
 * it is part of the correction; a transfer or exchange recognized since is not.
 */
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
