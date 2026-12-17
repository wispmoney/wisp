import {Injectable, Logger} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {BankTransactionCategory} from '@wisp/contracts';
import {EntityManager, Repository, SelectQueryBuilder, UpdateQueryBuilder, WhereExpressionBuilder} from 'typeorm';

import {Clock} from '@core/time/clock';

import {BankTransaction} from '../bank-transaction.entity';
import {safeErrorName} from '../banking.utils';
import {
	type CorrectedCategoryRow,
	addCorrectedRows,
	canBeUndone,
	correctedCategoryRow,
	findCorrection,
	isMerchantCorrectionOpen,
	lockOwnedTransactions,
	lockOwnerCorrections,
	recordCorrection,
} from '../corrections/correction-records';
import {CorrectionUndo} from '../corrections/correction-undo.entity';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {AccountHistoryWriterService} from '../services/account-history-writer.service';
import {createBankTransactionCategorizationInputHash} from './bank-transaction-categorization-input';
import {
	BANK_TRANSACTION_CATEGORIZATION_MANUAL_HISTORY_PROMPT_VERSION,
	BANK_TRANSACTION_CATEGORIZATION_MANUAL_HISTORY_PROVIDER,
} from './bank-transaction-categorization.constants';
import {CategorizationContextLoader, transactionDateSql} from './categorization-context-loader.service';
import {CategorizationScheduler, ManualCategoryFollowUpJobData} from './categorization-scheduler.service';
import {historyCategoryValues, historyRecheckValues, manualCategoryValues} from './category-fields';
import {
	BulkCategoryFollowUps,
	MAX_MANUAL_CATEGORY_FOLLOW_UP_TRANSACTIONS,
	ManualCategoryFollowUp,
	planManualCategoryFollowUp,
	whereBulkCategoryFollowUpCandidates,
	whereManualCategoryFollowUpCandidates,
} from './manual-category-follow-up';

export type ManualCategoryPreview = {
	followUp: ManualCategoryFollowUp | null;
	transactions: BankTransaction[];
	total: number;
};

type WrittenFollowUp = {
	/** How many rows the follow-up is for, the ones it found as it would leave them included. */
	matched: number;
	rows: CorrectedCategoryRow[];
	recheckIds: string[];
};

const NO_FOLLOW_UP: WrittenFollowUp = {matched: 0, rows: [], recheckIds: []};

@Injectable()
export class ManualCategoryService {
	private readonly logger = new Logger(ManualCategoryService.name);

	constructor(
		@InjectRepository(BankTransaction)
		private readonly repository: Repository<BankTransaction>,
		private readonly contextLoader: CategorizationContextLoader,
		private readonly scheduler: CategorizationScheduler,
		private readonly accountHistoryWriter: AccountHistoryWriterService,
		private readonly clock: Clock,
	) {}

	/** The follow-up is planned from the owner's choices as they would be once the correction is saved. */
	async previewManualCategory(
		accountId: string,
		transaction: BankTransaction,
		category: BankTransactionCategory,
	): Promise<ManualCategoryPreview> {
		const {merchantKey} = transaction;
		if (!merchantKey) return {followUp: null, transactions: [], total: 0};
		const counts = (
			await this.contextLoader.loadManualCategoryCounts(accountId, [merchantKey], {
				correction: {transactionIds: [transaction.id], category},
			})
		).get(merchantKey);
		const followUp = planManualCategoryFollowUp(counts, this.scheduler.isEnabled());
		if (!followUp) return {followUp: null, transactions: [], total: 0};

		const query = whereManualCategoryFollowUpCandidates(this.repository.createQueryBuilder('transaction'), {
			accountId,
			merchantKey,
			followUp,
		})
			.select([
				'transaction.id',
				'transaction.transactionDate',
				'transaction.bookingDate',
				'transaction.displayDescription',
				'transaction.amount',
				'transaction.currency',
				'transaction.category',
				'transaction.categoryStatus',
				'transaction.categorySource',
			])
			.andWhere('transaction.id <> :correctedTransactionId', {correctedTransactionId: transaction.id})
			// Newest first by the date the preview shows; pending rows without a booking date are the newest.
			.orderBy(transactionDateSql(), 'DESC', 'NULLS FIRST')
			.addOrderBy('transaction.id', 'DESC')
			.take(MAX_MANUAL_CATEGORY_FOLLOW_UP_TRANSACTIONS);
		const [transactions, total] = await query.getManyAndCount();
		return {followUp, transactions, total};
	}

	/** A merchant whose choices then disagree is rechecked, or left alone with AI categorization off. */
	async planBulkCategory(
		manager: EntityManager,
		accountId: string,
		selected: readonly Pick<BankTransaction, 'id' | 'merchantKey'>[],
		category: BankTransactionCategory,
	): Promise<BulkCategoryFollowUps> {
		const merchantKeys = [...new Set(selected.flatMap(({merchantKey}) => (merchantKey ? [merchantKey] : [])))];
		const followUps = {category, applyMerchantKeys: [] as string[], recheckMerchantKeys: [] as string[]};
		if (merchantKeys.length === 0) return followUps;
		const counts = await this.contextLoader.loadManualCategoryCounts(accountId, merchantKeys, {
			correction: {transactionIds: selected.map(({id}) => id), category},
			manager,
		});
		for (const merchantKey of merchantKeys) {
			const followUp = planManualCategoryFollowUp(counts.get(merchantKey), this.scheduler.isEnabled());
			if (followUp?.action === 'APPLY') followUps.applyMerchantKeys.push(merchantKey);
			else if (followUp) followUps.recheckMerchantKeys.push(merchantKey);
		}
		return followUps;
	}

	async findBulkCategoryFollowUps(
		accountId: string,
		followUps: BulkCategoryFollowUps,
		selectedIds: readonly string[],
	): Promise<{transactions: BankTransaction[]; total: number}> {
		const [transactions, total] = await whereBulkCategoryFollowUpCandidates(
			this.repository.createQueryBuilder('transaction'),
			{accountId, followUps, selectedIds},
		)
			.select([
				'transaction.id',
				'transaction.bankAccountId',
				'transaction.merchantKey',
				'transaction.transactionDate',
				'transaction.bookingDate',
				'transaction.displayDescription',
				'transaction.amount',
				'transaction.currency',
				'transaction.category',
				'transaction.categoryStatus',
				'transaction.categorySource',
			])
			.orderBy(transactionDateSql(), 'DESC', 'NULLS FIRST')
			.addOrderBy('transaction.id', 'DESC')
			.take(MAX_MANUAL_CATEGORY_FOLLOW_UP_TRANSACTIONS)
			.getManyAndCount();
		return {transactions, total};
	}

	/**
	 * Follow-ups are planned here, under the caller's correction lock, so they follow the choices already saved; a row
	 * that changed since the preview is left alone.
	 */
	async writeBulkCategory(
		manager: EntityManager,
		accountId: string,
		selected: readonly BankTransaction[],
		category: BankTransactionCategory,
		followUpIds: readonly string[],
	): Promise<{updated: number; recheckIds: string[]; undoId?: string}> {
		const choices = await this.writeChoices(manager, accountId, selected, category);
		const followed = await this.writeBulkFollowUps(manager, accountId, selected, category, followUpIds);
		return {
			updated: selected.length + followed.matched,
			recheckIds: followed.recheckIds,
			undoId: await recordCorrection(manager, accountId, {kind: 'CATEGORY'}, [...choices, ...followed.rows]),
		};
	}

	/** Gives the rows, which the caller has locked, the owner's category. One that has it already is not written. */
	private async writeChoices(
		manager: EntityManager,
		accountId: string,
		selected: readonly BankTransaction[],
		category: BankTransactionCategory,
	): Promise<CorrectedCategoryRow[]> {
		if (selected.length === 0) return [];
		// One statement for the whole selection, however large: each row takes its own input hash from the map.
		const inputHashes = Object.fromEntries(
			selected.map((transaction) => [transaction.id, createBankTransactionCategorizationInputHash(transaction)]),
		);
		const rowInputHashSql = () => 'CAST(:inputHashes AS jsonb) ->> CAST("id" AS text)';
		const writtenIds = await returnIds(
			updateOwnedRows(manager, accountId, selected, {
				...manualCategoryValues(category, ''),
				categoryInputHash: rowInputHashSql,
				categoryAppliedInputHash: rowInputHashSql,
			})
				.andWhere(
					`("categorySource" IS DISTINCT FROM 'MANUAL' OR "category" IS DISTINCT FROM :choiceCategory)`,
					{
						choiceCategory: category,
					},
				)
				.setParameter('inputHashes', JSON.stringify(inputHashes)),
		);
		return selected
			.filter(({id}) => writtenIds.has(id))
			.map((row) => correctedCategoryRow(row, {role: 'CHOICE', category}));
	}

	private async writeBulkFollowUps(
		manager: EntityManager,
		accountId: string,
		selected: readonly BankTransaction[],
		category: BankTransactionCategory,
		transactionIds: readonly string[],
	): Promise<WrittenFollowUp> {
		if (transactionIds.length === 0) return NO_FOLLOW_UP;
		const followUps = await this.planBulkCategory(manager, accountId, selected, category);
		const locked = await lockOwnedTransactions(manager, accountId, transactionIds);
		const candidates = {accountId, selectedIds: selected.map(({id}) => id), transactionIds};
		const applied = await this.writeFollowUp(manager, locked, {action: 'APPLY', category}, (query) =>
			whereBulkCategoryFollowUpCandidates(query, {
				...candidates,
				followUps: {...followUps, recheckMerchantKeys: []},
			}),
		);
		const rechecked = await this.writeFollowUp(manager, locked, {action: 'RECHECK'}, (query) =>
			whereBulkCategoryFollowUpCandidates(query, {
				...candidates,
				followUps: {...followUps, applyMerchantKeys: []},
			}),
		);
		return {
			matched: applied.matched + rechecked.matched,
			rows: [...applied.rows, ...rechecked.rows],
			recheckIds: rechecked.recheckIds,
		};
	}

	/** Planned from the choices as `manager` sees them, the correction's own included. */
	private async writeMerchantFollowUp(
		manager: EntityManager,
		accountId: string,
		merchantKey: string,
		transactionIds: readonly string[],
	): Promise<WrittenFollowUp> {
		const counts = await this.contextLoader.loadManualCategoryCounts(accountId, [merchantKey], {manager});
		const followUp = planManualCategoryFollowUp(counts.get(merchantKey), this.scheduler.isEnabled());
		if (!followUp) return NO_FOLLOW_UP;
		return this.writeFollowUp(
			manager,
			await lockOwnedTransactions(manager, accountId, transactionIds),
			followUp,
			(query) => whereManualCategoryFollowUpCandidates(query, {accountId, merchantKey, followUp, transactionIds}),
		);
	}

	/**
	 * `candidates` sets the rules a row must meet, on the read that counts the matches and on the write. A row already
	 * waiting for the model matches a recheck without being written.
	 */
	private async writeFollowUp(
		manager: EntityManager,
		locked: readonly BankTransaction[],
		followUp: ManualCategoryFollowUp,
		candidates: <T extends WhereExpressionBuilder>(query: T) => T,
	): Promise<WrittenFollowUp> {
		const matched = await candidates(selectTransactionIds(manager)).getMany();
		const apply = followUp.action === 'APPLY';
		const write = candidates(
			manager
				.createQueryBuilder()
				.update(BankTransaction)
				.set(
					apply
						? historyCategoryValues(
								followUp.category,
								BANK_TRANSACTION_CATEGORIZATION_MANUAL_HISTORY_PROVIDER,
								BANK_TRANSACTION_CATEGORIZATION_MANUAL_HISTORY_PROMPT_VERSION,
							)
						: // The category stays until the model replaces it, so a failed enqueue never leaves a row empty.
							historyRecheckValues(),
				),
		).andWhere('id = ANY(:lockedIds)', {lockedIds: locked.map(({id}) => id)});
		if (!apply) write.andWhere(`"categoryStatus" IS DISTINCT FROM 'PENDING'`);
		const writtenIds = await returnIds(write);
		return {
			matched: matched.length,
			rows: locked
				.filter(({id}) => writtenIds.has(id))
				.map((row) =>
					correctedCategoryRow(
						row,
						apply ? {role: 'APPLIED', category: followUp.category} : {role: 'RECHECKED', category: null},
					),
				),
			recheckIds: apply ? [] : matched.map(({id}) => id),
		};
	}

	/**
	 * Rows that are not selected keep their category and are not remembered, so a later correction offers them again.
	 * The owner's choice is kept even when the follow-up fails; the follow-up is then queued and retried with backoff,
	 * under an undo reference that is returned even when the save itself changed nothing. Resolves null when the owner
	 * no longer has the row.
	 */
	async setManualCategory(
		accountId: string,
		transaction: BankTransaction,
		category: BankTransactionCategory,
		followUpTransactionIds: readonly string[],
	): Promise<{undoId?: string} | null> {
		const {merchantKey} = transaction;
		const transactionIds = [...new Set(followUpTransactionIds)].filter((id) => id !== transaction.id);
		const saved = await this.accountHistoryWriter.write(accountId, {}, async ({manager}) => {
			await lockOwnerCorrections(manager, accountId);
			const selected = await lockOwnedTransactions(manager, accountId, [transaction.id]);
			if (selected.length === 0) return null;
			const choices = await this.writeChoices(manager, accountId, selected, category);
			const followed =
				merchantKey && transactionIds.length > 0
					? await this.tryMerchantFollowUp(manager, accountId, merchantKey, transactionIds)
					: NO_FOLLOW_UP;
			const undoId = await recordCorrection(
				manager,
				accountId,
				{kind: 'CATEGORY'},
				[...choices, ...(followed?.rows ?? [])],
				{changesFollow: followed === null},
			);
			return {undoId, followed};
		});
		if (!saved) return null;
		Object.assign(
			transaction,
			manualCategoryValues(category, createBankTransactionCategorizationInputHash(transaction)),
		);
		const {undoId, followed} = saved;
		if (followed) await this.enqueueRechecked(followed.recheckIds);
		else
			await this.scheduler.enqueueManualCategoryFollowUp({
				accountId,
				merchantKey: merchantKey!,
				transactionIds,
				undoId,
			});
		return {undoId};
	}

	/** Null when the follow-up failed. Its savepoint keeps a failed statement from aborting the owner's choice. */
	private async tryMerchantFollowUp(
		manager: EntityManager,
		accountId: string,
		merchantKey: string,
		transactionIds: readonly string[],
	): Promise<WrittenFollowUp | null> {
		try {
			return await manager.transaction((savepoint) =>
				this.writeMerchantFollowUp(savepoint, accountId, merchantKey, transactionIds),
			);
		} catch (error) {
			this.logger.warn(`Applying a manual category to the same merchant failed: ${safeErrorName(error)}`);
			return null;
		}
	}

	/** The rows are committed as PENDING, so a failed enqueue leaves them for the scheduler's sweep. */
	async enqueueRechecked(transactionIds: readonly string[]): Promise<void> {
		try {
			await this.scheduler.enqueueForTransactions(transactionIds);
		} catch (error) {
			this.logger.warn(`Enqueueing rows a correction rechecks failed: ${safeErrorName(error)}`);
		}
	}

	/**
	 * When the choices disagree, or no reusable choice is left (for example after a correction to NEEDS_REVIEW),
	 * selected rows that were filled from history go back to the model. Every selected id is checked against the same
	 * rules as the preview, so a stale or foreign id changes nothing. Queued retries read the owner's current choices.
	 * A retry carrying an undo reference changes nothing once that correction is undone, can no longer be undone, or is
	 * gone; nor while a newer correction of the same merchant can still be undone: the result would rest on a choice its
	 * undo takes back.
	 */
	async processManualCategoryFollowUp({
		accountId,
		merchantKey,
		transactionIds,
		undoId,
	}: ManualCategoryFollowUpJobData): Promise<void> {
		if (transactionIds.length === 0) return;
		const {recheckIds} = await this.accountHistoryWriter.write(accountId, {}, async ({manager}) => {
			await lockOwnerCorrections(manager, accountId);
			const now = this.clock.now();
			const undo = undoId ? await findCorrection(manager, accountId, undoId) : null;
			if (undoId && !canStillApply(undo, now)) return NO_FOLLOW_UP;
			if (undo?.replacedAt && (await isMerchantCorrectionOpen(manager, accountId, merchantKey)))
				return NO_FOLLOW_UP;
			const followed = await this.writeMerchantFollowUp(manager, accountId, merchantKey, transactionIds);
			if (undo && !undo.replacedAt) await addCorrectedRows(manager, accountId, undo.id, followed.rows);
			return followed;
		});
		if (recheckIds.length > 0) await this.scheduler.enqueueForTransactions(recheckIds);
	}
}

/** Undone, expired or deleted by cleanup, the correction takes no more rows. A replaced one still can. */
function canStillApply(undo: CorrectionUndo | null, now: Date): boolean {
	return undo !== null && canBeUndone({...undo, replacedAt: null}, now);
}

async function returnIds(write: UpdateQueryBuilder<BankTransaction>): Promise<Set<string>> {
	const written = (await write.returning('id').execute()).raw as Array<{id: string}>;
	return new Set(written.map(({id}) => id));
}

function selectTransactionIds(manager: EntityManager): SelectQueryBuilder<BankTransaction> {
	return manager.getRepository(BankTransaction).createQueryBuilder('transaction').select('transaction.id');
}

function updateOwnedRows(
	manager: EntityManager,
	accountId: string,
	rows: readonly BankTransaction[],
	values: Parameters<UpdateQueryBuilder<BankTransaction>['set']>[0],
): UpdateQueryBuilder<BankTransaction> {
	return manager
		.createQueryBuilder()
		.update(BankTransaction)
		.set(values)
		.where('id = ANY(:writtenIds)', {writtenIds: rows.map(({id}) => id)})
		.andWhere(ownedBankAccountSql(':accountId'), {accountId});
}
