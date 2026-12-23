import {Injectable, Logger} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {type BankTransactionCategory, MAX_MANUAL_CATEGORY_FOLLOW_UP_TRANSACTIONS} from '@wisp/contracts';
import {EntityManager, Repository, SelectQueryBuilder, UpdateQueryBuilder} from 'typeorm';

import {safeErrorName} from '@core/errors/safe-error-name';
import {Clock} from '@core/time/clock';

import {BankTransaction} from '../bank-transaction.entity';
import {
	type CorrectedCategoryRow,
	type CorrectionSave,
	type SavedCorrection,
	addCorrectedRows,
	canBeUndone,
	correctedCategoryRow,
	findCorrection,
	isMerchantCorrectionOpen,
	lockOwnedTransactions,
	lockOwnerCorrections,
	recordCorrection,
} from '../corrections/correction-records';
import {CorrectionSaveService} from '../corrections/correction-save.service';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {AccountHistoryWriterService} from '../transactions/account-history-writer.service';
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
	ManualCategoryFollowUp,
	UnjoinedBankTransactionQuery,
	planManualCategoryFollowUp,
	whereBulkCategoryFollowUpCandidates,
	whereManualCategoryFollowUpCandidates,
} from './manual-category-follow-up';

type ManualCategoryPreview = {
	followUp: ManualCategoryFollowUp | null;
	transactions: BankTransaction[];
	total: number;
};

type WrittenFollowUp = {
	rows: CorrectedCategoryRow[];
	recheckIds: string[];
};

const NO_FOLLOW_UP: WrittenFollowUp = {rows: [], recheckIds: []};
const NO_PREVIEW: ManualCategoryPreview = {followUp: null, transactions: [], total: 0};

@Injectable()
export class ManualCategoryService {
	private readonly logger = new Logger(ManualCategoryService.name);

	constructor(
		@InjectRepository(BankTransaction)
		private readonly repository: Repository<BankTransaction>,
		private readonly contextLoader: CategorizationContextLoader,
		private readonly scheduler: CategorizationScheduler,
		private readonly accountHistoryWriter: AccountHistoryWriterService,
		private readonly correctionSaves: CorrectionSaveService,
		private readonly clock: Clock,
	) {}

	async previewManualCategory(
		accountId: string,
		transaction: BankTransaction,
		category: BankTransactionCategory,
	): Promise<ManualCategoryPreview> {
		const {merchantKey} = transaction;
		if (!merchantKey) return NO_PREVIEW;
		const followUp = await this.planMerchantFollowUp(accountId, merchantKey, {
			correction: {transactionIds: [transaction.id], category},
		});
		if (!followUp) return NO_PREVIEW;

		const query = whereManualCategoryFollowUpCandidates(this.repository.createQueryBuilder('transaction'), {
			accountId,
			merchantKey,
			followUp,
		})
			.select([
				'transaction.id',
				'transaction.bankAccountId',
				'transaction.date',
				'transaction.transactionDate',
				'transaction.bookingDate',
				'transaction.displayDescription',
				'transaction.amount',
				'transaction.currency',
				'transaction.amountInBaseCurrency',
				'transaction.category',
				'transaction.categoryStatus',
				'transaction.categorySource',
				'transaction.leftOutOfTotals',
			])
			.andWhere('transaction.id <> :correctedTransactionId', {correctedTransactionId: transaction.id})
			.orderBy(transactionDateSql(), 'DESC', 'NULLS FIRST')
			.addOrderBy('transaction.id', 'DESC')
			.take(MAX_MANUAL_CATEGORY_FOLLOW_UP_TRANSACTIONS);
		const [transactions, total] = await query.getManyAndCount();
		return {followUp, transactions, total};
	}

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
				'transaction.date',
				'transaction.transactionDate',
				'transaction.bookingDate',
				'transaction.displayDescription',
				'transaction.amount',
				'transaction.currency',
				'transaction.amountInBaseCurrency',
				'transaction.category',
				'transaction.categoryStatus',
				'transaction.categorySource',
				'transaction.leftOutOfTotals',
			])
			.orderBy(transactionDateSql(), 'DESC', 'NULLS FIRST')
			.addOrderBy('transaction.id', 'DESC')
			.take(MAX_MANUAL_CATEGORY_FOLLOW_UP_TRANSACTIONS)
			.getManyAndCount();
		return {transactions, total};
	}

	async writeBulkCategory(
		manager: EntityManager,
		accountId: string,
		selected: readonly BankTransaction[],
		category: BankTransactionCategory,
		followUpIds: readonly string[],
		save?: CorrectionSave,
	): Promise<{saved: SavedCorrection; recheckIds: string[]}> {
		const choices = await this.writeChoices(manager, accountId, selected, category);
		const followed = await this.writeBulkFollowUps(manager, accountId, selected, category, followUpIds);
		return {
			saved: await recordCorrection(manager, accountId, {kind: 'CATEGORY'}, [...choices, ...followed.rows], {
				save,
			}),
			recheckIds: followed.recheckIds,
		};
	}

	private async writeChoices(
		manager: EntityManager,
		accountId: string,
		selected: readonly BankTransaction[],
		category: BankTransactionCategory,
	): Promise<CorrectedCategoryRow[]> {
		if (selected.length === 0) return [];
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
			rows: [...applied.rows, ...rechecked.rows],
			recheckIds: rechecked.recheckIds,
		};
	}

	private async writeMerchantFollowUp(
		manager: EntityManager,
		accountId: string,
		merchantKey: string,
		transactionIds: readonly string[],
	): Promise<WrittenFollowUp> {
		const followUp = await this.planMerchantFollowUp(accountId, merchantKey, {manager});
		if (!followUp) return NO_FOLLOW_UP;
		return this.writeFollowUp(
			manager,
			await lockOwnedTransactions(manager, accountId, transactionIds),
			followUp,
			(query) => whereManualCategoryFollowUpCandidates(query, {accountId, merchantKey, followUp, transactionIds}),
		);
	}

	private async planMerchantFollowUp(
		accountId: string,
		merchantKey: string,
		options: Parameters<CategorizationContextLoader['loadManualCategoryCounts']>[2],
	): Promise<ManualCategoryFollowUp | null> {
		const counts = await this.contextLoader.loadManualCategoryCounts(accountId, [merchantKey], options);
		return planManualCategoryFollowUp(counts.get(merchantKey), this.scheduler.isEnabled());
	}

	private async writeFollowUp(
		manager: EntityManager,
		locked: readonly BankTransaction[],
		followUp: ManualCategoryFollowUp,
		candidates: <T extends UnjoinedBankTransactionQuery>(query: T) => T,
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
						: historyRecheckValues(),
				),
		).andWhere('id = ANY(:lockedIds)', {lockedIds: locked.map(({id}) => id)});
		if (!apply) write.andWhere(`"categoryStatus" IS DISTINCT FROM 'PENDING'`);
		const writtenIds = await returnIds(write);
		return {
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

	async setManualCategory(
		accountId: string,
		transaction: BankTransaction,
		category: BankTransactionCategory,
		followUpTransactionIds: readonly string[],
		save?: CorrectionSave,
	): Promise<{saved: SavedCorrection; repeated: boolean} | null> {
		const {merchantKey} = transaction;
		const transactionIds = [...new Set(followUpTransactionIds)].filter((id) => id !== transaction.id);
		const written = await this.accountHistoryWriter.write(accountId, {}, async ({manager}) => {
			await lockOwnerCorrections(manager, accountId);
			const savedBefore = await this.correctionSaves.findSaved(manager, accountId, save);
			if (savedBefore) return {saved: savedBefore, repeated: true as const};
			const selected = await lockOwnedTransactions(manager, accountId, [transaction.id]);
			if (selected.length === 0) return null;
			const choices = await this.writeChoices(manager, accountId, selected, category);
			const followed =
				merchantKey && transactionIds.length > 0
					? await this.tryMerchantFollowUp(manager, accountId, merchantKey, transactionIds)
					: NO_FOLLOW_UP;
			const saved = await recordCorrection(
				manager,
				accountId,
				{kind: 'CATEGORY'},
				[...choices, ...(followed?.rows ?? [])],
				{changesFollow: followed === null, save},
			);
			return {saved, repeated: false as const, followed};
		});
		if (!written || written.repeated) return written;
		Object.assign(
			transaction,
			manualCategoryValues(category, createBankTransactionCategorizationInputHash(transaction)),
		);
		const {saved, followed} = written;
		if (followed) await this.enqueueRechecked(followed.recheckIds);
		else
			await this.scheduler.enqueueManualCategoryFollowUp({
				accountId,
				merchantKey: merchantKey!,
				transactionIds,
				undoId: saved.undoId,
			});
		return {saved, repeated: false};
	}

	// PostgreSQL: a failed statement aborts the whole transaction.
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

	async enqueueRechecked(transactionIds: readonly string[]): Promise<void> {
		try {
			await this.scheduler.enqueueForTransactions(transactionIds);
		} catch (error) {
			this.logger.warn(`Enqueueing rows a correction rechecks failed: ${safeErrorName(error)}`);
		}
	}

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
			if (undoId && (!undo || undo.restored !== null)) return NO_FOLLOW_UP;
			if (undo?.replacedAt && (await isMerchantCorrectionOpen(manager, accountId, merchantKey, now)))
				return NO_FOLLOW_UP;
			const followed = await this.writeMerchantFollowUp(manager, accountId, merchantKey, transactionIds);
			if (undo && canBeUndone(undo, now)) await addCorrectedRows(manager, accountId, undo.id, followed.rows);
			return followed;
		});
		if (recheckIds.length > 0) await this.scheduler.enqueueForTransactions(recheckIds);
	}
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
