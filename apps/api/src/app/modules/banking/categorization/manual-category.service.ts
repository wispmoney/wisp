import {Injectable, Logger} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {BankTransactionCategory} from '@wisp/contracts';
import {EntityManager, Repository, UpdateQueryBuilder} from 'typeorm';

import {BankTransaction} from '../bank-transaction.entity';
import {safeErrorName} from '../banking.utils';
import {
	type CorrectedRow,
	addCorrectedRows,
	correctedCategoryRow,
	findCorrection,
	lockOwnedTransactions,
	lockOwnerCorrections,
	recordCorrection,
} from '../corrections/correction-records';
import {createBankTransactionCategorizationInputHash} from './bank-transaction-categorization-input';
import {
	BANK_TRANSACTION_CATEGORIZATION_MANUAL_HISTORY_PROMPT_VERSION,
	BANK_TRANSACTION_CATEGORIZATION_MANUAL_HISTORY_PROVIDER,
} from './bank-transaction-categorization.constants';
import {isManualCategorySource} from './bank-transaction-categorization.types';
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

@Injectable()
export class ManualCategoryService {
	private readonly logger = new Logger(ManualCategoryService.name);

	constructor(
		@InjectRepository(BankTransaction)
		private readonly repository: Repository<BankTransaction>,
		private readonly contextLoader: CategorizationContextLoader,
		private readonly scheduler: CategorizationScheduler,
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
				transactionIds: [transaction.id],
				category,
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
		accountId: string,
		selected: readonly Pick<BankTransaction, 'id' | 'merchantKey'>[],
		category: BankTransactionCategory,
	): Promise<BulkCategoryFollowUps> {
		const merchantKeys = [...new Set(selected.flatMap(({merchantKey}) => (merchantKey ? [merchantKey] : [])))];
		const followUps = {category, applyMerchantKeys: [] as string[], recheckMerchantKeys: [] as string[]};
		if (merchantKeys.length === 0) return followUps;
		const counts = await this.contextLoader.loadManualCategoryCounts(accountId, merchantKeys, {
			transactionIds: selected.map(({id}) => id),
			category,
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

	/** Follow-up rows are checked again against their rules, so a row that changed since the preview is left alone. */
	async writeBulkCategory(
		manager: EntityManager,
		accountId: string,
		selected: readonly BankTransaction[],
		followUps: BulkCategoryFollowUps,
		followUpIds: readonly string[],
	): Promise<{updated: number; recheckIds: string[]; undoId?: string}> {
		const choices = await this.writeChoices(manager, accountId, selected, followUps.category);
		const followed = await this.writeFollowUps(
			manager,
			accountId,
			followUps,
			selected.map(({id}) => id),
			followUpIds,
		);
		return {
			updated: choices.updated + followed.rows.length,
			recheckIds: followed.recheckIds,
			undoId: await recordCorrection(manager, accountId, {kind: 'CATEGORY', category: followUps.category}, [
				...choices.rows,
				...followed.rows,
			]),
		};
	}

	/** Gives the rows, which the caller has locked, the owner's category. */
	private async writeChoices(
		manager: EntityManager,
		accountId: string,
		selected: readonly BankTransaction[],
		category: BankTransactionCategory,
	): Promise<{updated: number; rows: CorrectedRow[]}> {
		// One statement for the whole selection, however large: each row takes its own input hash from the map.
		const inputHashes = Object.fromEntries(
			selected.map((transaction) => [transaction.id, createBankTransactionCategorizationInputHash(transaction)]),
		);
		const rowInputHashSql = () => 'CAST(:inputHashes AS jsonb) ->> CAST("id" AS text)';
		const result = await manager
			.getRepository(BankTransaction)
			.createQueryBuilder()
			.update(BankTransaction)
			.set({
				...manualCategoryValues(category, ''),
				categoryInputHash: rowInputHashSql,
				categoryAppliedInputHash: rowInputHashSql,
			})
			.where('id = ANY(:selectedIds)', {selectedIds: selected.map(({id}) => id)})
			.andWhere(
				`"bankAccountId" IN (
					SELECT bank_account.id FROM bank_accounts bank_account
					INNER JOIN bank_connections connection ON connection.id = bank_account."bankConnectionId"
					WHERE connection."accountId" = :accountId
				)`,
				{accountId},
			)
			.setParameter('inputHashes', JSON.stringify(inputHashes))
			.execute();
		return {
			updated: result.affected ?? 0,
			// Choosing the same category again changes nothing to take back.
			rows: selected
				.filter((row) => !isManualCategorySource(row.categorySource) || row.category !== category)
				.map((row) => correctedCategoryRow(row, 'CHOICE')),
		};
	}

	private async writeFollowUps(
		manager: EntityManager,
		accountId: string,
		followUps: BulkCategoryFollowUps,
		selectedIds: readonly string[],
		transactionIds: readonly string[],
	): Promise<{rows: CorrectedRow[]; recheckIds: string[]}> {
		if (transactionIds.length === 0) return {rows: [], recheckIds: []};
		const locked = await lockOwnedTransactions(manager, accountId, transactionIds);
		const candidates = {accountId, selectedIds, transactionIds};
		const applied =
			followUps.applyMerchantKeys.length > 0
				? await this.writeFollowUp(
						locked,
						{action: 'APPLY', category: followUps.category},
						whereBulkCategoryFollowUpCandidates(manager.createQueryBuilder().update(BankTransaction), {
							...candidates,
							followUps: {...followUps, recheckMerchantKeys: []},
						}),
					)
				: [];
		const rechecked =
			followUps.recheckMerchantKeys.length > 0
				? await this.writeFollowUp(
						locked,
						{action: 'RECHECK'},
						whereBulkCategoryFollowUpCandidates(manager.createQueryBuilder().update(BankTransaction), {
							...candidates,
							followUps: {...followUps, applyMerchantKeys: []},
						}),
					)
				: [];
		return {
			rows: [...applied, ...rechecked],
			recheckIds: rechecked.map(({transactionId}) => transactionId),
		};
	}

	/** Returns the rows `query` changed, as they were in `locked`. */
	private async writeFollowUp(
		locked: readonly BankTransaction[],
		followUp: ManualCategoryFollowUp,
		query: UpdateQueryBuilder<BankTransaction>,
	): Promise<CorrectedRow[]> {
		const result = await query
			.set(
				followUp.action === 'APPLY'
					? historyCategoryValues(
							followUp.category,
							BANK_TRANSACTION_CATEGORIZATION_MANUAL_HISTORY_PROVIDER,
							BANK_TRANSACTION_CATEGORIZATION_MANUAL_HISTORY_PROMPT_VERSION,
						)
					: // The category stays until the model replaces it, so a failed enqueue never leaves a row empty.
						historyRecheckValues(),
			)
			.returning(['id'])
			.execute();
		const changedIds = new Set((result.raw as {id: string}[]).map(({id}) => id));
		return locked
			.filter(({id}) => changedIds.has(id))
			.map((row) => correctedCategoryRow(row, followUp.action === 'APPLY' ? 'APPLIED' : 'RECHECKED'));
	}

	/**
	 * Rows that are not selected keep their category and are not remembered, so a later correction offers them again.
	 * The owner's choice is kept even when the follow-up fails; the follow-up is then queued and retried with backoff.
	 * `write` runs the work in one account-history write. Resolves null when the owner no longer has the row.
	 */
	async setManualCategory(
		accountId: string,
		transaction: BankTransaction,
		category: BankTransactionCategory,
		followUpTransactionIds: readonly string[],
		write: <T>(work: (manager: EntityManager) => Promise<T>) => Promise<T>,
	): Promise<{undoId?: string} | null> {
		const {merchantKey} = transaction;
		const transactionIds = merchantKey
			? [...new Set(followUpTransactionIds)].filter((id) => id !== transaction.id)
			: [];
		const followUps =
			transactionIds.length > 0
				? await this.tryFollowUp(() => this.planBulkCategory(accountId, [transaction], category))
				: null;
		const saved = await write(async (manager) => {
			await lockOwnerCorrections(manager, accountId);
			const selected = await lockOwnedTransactions(manager, accountId, [transaction.id]);
			if (selected.length === 0) return null;
			const choice = await this.writeChoices(manager, accountId, selected, category);
			// A savepoint: a failed statement would otherwise abort the owner's choice with it.
			const followed =
				followUps &&
				(await this.tryFollowUp(() =>
					manager.transaction((savepoint) =>
						this.writeFollowUps(savepoint, accountId, followUps, [transaction.id], transactionIds),
					),
				));
			const undoId = await recordCorrection(manager, accountId, {kind: 'CATEGORY', category}, [
				...choice.rows,
				...(followed?.rows ?? []),
			]);
			return {undoId, followed};
		});
		if (!saved) return null;
		Object.assign(
			transaction,
			manualCategoryValues(category, createBankTransactionCategorizationInputHash(transaction)),
		);
		const {undoId, followed} = saved;
		if (followed) await this.enqueueRechecked(followed.recheckIds);
		else if (merchantKey && transactionIds.length > 0)
			await this.scheduler.enqueueManualCategoryFollowUp({accountId, merchantKey, transactionIds, undoId});
		return {undoId};
	}

	/** Null when the follow-up failed; the owner's choice stands without it. */
	private async tryFollowUp<T>(followUp: () => Promise<T>): Promise<T | null> {
		try {
			return await followUp();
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
	 * rules as the preview, so a stale or foreign id changes nothing. Queued retries read the owner's current choices,
	 * so a late retry applies the latest state; one whose correction was undone changes nothing.
	 */
	async processManualCategoryFollowUp({
		accountId,
		merchantKey,
		transactionIds,
		undoId,
	}: ManualCategoryFollowUpJobData): Promise<void> {
		if (transactionIds.length === 0) return;
		const rows = await this.repository.manager.transaction(async (manager) => {
			await lockOwnerCorrections(manager, accountId);
			const undo = undoId ? await findCorrection(manager, accountId, undoId) : null;
			if (undo && undo.restored !== null) return [];
			const counts = await this.contextLoader.loadManualCategoryCounts(accountId, [merchantKey]);
			const followUp = planManualCategoryFollowUp(counts.get(merchantKey), this.scheduler.isEnabled());
			if (!followUp) return [];
			const changed = await this.writeFollowUp(
				await lockOwnedTransactions(manager, accountId, transactionIds),
				followUp,
				whereManualCategoryFollowUpCandidates(manager.createQueryBuilder().update(BankTransaction), {
					accountId,
					merchantKey,
					followUp,
					transactionIds,
				}),
			);
			if (undo && !undo.replacedAt) await addCorrectedRows(manager, accountId, undo.id, changed);
			return changed;
		});
		const recheckIds = rows.filter(({role}) => role === 'RECHECKED').map(({transactionId}) => transactionId);
		if (recheckIds.length > 0) await this.scheduler.enqueueForTransactions(recheckIds);
	}
}
