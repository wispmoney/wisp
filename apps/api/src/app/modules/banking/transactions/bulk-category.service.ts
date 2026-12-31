import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {
	BankTransactionBulkCategoryPreview,
	BankTransactionBulkCategoryResult,
	BankTransactionCategory,
	BankTransactionCategoryFollowUp,
} from '@wisp/contracts';
import {EntityManager, Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from '../banking-sync.constants';
import {ManualCategoryService} from '../categorization/manual-category.service';
import {type CorrectionSave, lockOwnedTransactions, lockOwnerCorrections} from '../corrections/correction-records';
import {CorrectionSaveService} from '../corrections/correction-save.service';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {RecurringSeriesService} from '../recurring/recurring-series.service';
import {AccountHistoryWriterService} from './account-history-writer.service';
import {createOwnerScopedQuery} from './bank-transaction-filters';
import {toCategoryImpactTransactions} from './bank-transaction.service';
import type {BulkSelection} from './bulk-selection';
import {type ResolvedBulkSelection, findSelectedTransactions, resolveBulkSelection} from './bulk-selection';

@Injectable()
export class BulkCategoryService {
	constructor(
		@InjectRepository(BankTransaction)
		private readonly repository: Repository<BankTransaction>,
		private readonly manualCategoryService: ManualCategoryService,
		private readonly accountHistoryWriter: AccountHistoryWriterService,
		private readonly recurringSeriesService: RecurringSeriesService,
		private readonly correctionSaves: CorrectionSaveService,
	) {}

	async preview(
		accountId: Account['id'],
		selection: BulkSelection,
		category: BankTransactionCategory,
	): Promise<BankTransactionBulkCategoryPreview> {
		const {selected, followUps} = await this.plan(accountId, selection, category);
		const {transactions, total} = await this.manualCategoryService.findBulkCategoryFollowUps(
			accountId,
			followUps,
			selected.map(({id}) => id),
		);
		const listed = await toCategoryImpactTransactions(this.repository.manager, accountId, transactions);
		return {
			transactions: listed.map((row, index) => {
				const apply = followUps.applyMerchantKeys.includes(transactions[index].merchantKey ?? '');
				return {
					...row,
					action: apply ? 'APPLY' : 'RECHECK',
					appliedCategory: apply ? category : null,
				};
			}),
			total,
			selected: selected.length,
		};
	}

	async update(
		accountId: Account['id'],
		selection: BulkSelection,
		category: BankTransactionCategory,
		followUps: readonly BankTransactionCategoryFollowUp[] = [],
		save?: CorrectionSave,
	): Promise<BankTransactionBulkCategoryResult> {
		const planned = await this.correctionSaves.chooseUnlessSaved(this.repository.manager, accountId, save, () =>
			this.choose(accountId, selection),
		);
		if (planned.saved) return planned.saved;
		const {resolved, selected} = planned.chosen;
		const followUpRows = await createOwnerScopedQuery(this.repository, accountId)
			.andWhere('transaction.id = ANY(:followUpIds)', {
				followUpIds: followUps.map(({transactionId}) => transactionId),
			})
			.getMany();
		const syncedConnectionIds = await findSyncedConnectionIds(this.repository.manager, accountId, [
			...selected.map(({bankAccountId}) => bankAccountId),
			...followUpRows.map(({bankAccountId}) => bankAccountId),
		]);

		const {saved, recheckIds} = await this.accountHistoryWriter.write(
			accountId,
			{syncedConnectionIds},
			({manager}) => this.writeSelection(manager, accountId, resolved, category, followUps, save),
		);
		await this.manualCategoryService.enqueueRechecked(recheckIds);
		return saved;
	}

	private async choose(accountId: Account['id'], selection: BulkSelection) {
		const resolved = await resolveBulkSelection(this.recurringSeriesService, accountId, selection);
		return {resolved, selected: await findSelectedTransactions(this.repository.manager, accountId, resolved)};
	}

	private async plan(accountId: Account['id'], selection: BulkSelection, category: BankTransactionCategory) {
		const {selected} = await this.choose(accountId, selection);
		const followUps = await this.manualCategoryService.planBulkCategory(
			this.repository.manager,
			accountId,
			selected,
			category,
		);
		return {selected, followUps};
	}

	private async writeSelection(
		manager: EntityManager,
		accountId: Account['id'],
		selection: ResolvedBulkSelection,
		category: BankTransactionCategory,
		followUps: readonly BankTransactionCategoryFollowUp[],
		save?: CorrectionSave,
	) {
		await lockOwnerCorrections(manager, accountId);
		const saved = await this.correctionSaves.findSaved(manager, accountId, save);
		if (saved) return {saved, recheckIds: []};
		const matched = await findSelectedTransactions(manager, accountId, selection);
		const previewedAsFollowUps = new Set(followUps.map(({transactionId}) => transactionId));
		const selected = await lockOwnedTransactions(
			manager,
			accountId,
			matched.map(({id}) => id).filter((id) => !previewedAsFollowUps.has(id)),
		);
		return this.manualCategoryService.writeBulkCategory(manager, accountId, selected, category, followUps, save);
	}
}

async function findSyncedConnectionIds(
	manager: EntityManager,
	accountId: Account['id'],
	bankAccountIds: readonly string[],
): Promise<string[]> {
	const rows = await manager
		.getRepository(BankAccount)
		.createQueryBuilder('bankAccount')
		.innerJoin('bankAccount.bankConnection', 'connection')
		.select('DISTINCT connection.id', 'id')
		.where('bankAccount.id = ANY(:bankAccountIds::uuid[])', {bankAccountIds: [...new Set(bankAccountIds)]})
		.andWhere(ownedBankAccountSql(':accountId', '"bankAccount"."id"'), {accountId})
		.andWhere('connection.provider <> :fileProvider', {fileProvider: BANK_CONNECTION_PROVIDERS.FILE})
		.getRawMany<{id: string}>();
	return rows.map(({id}) => id);
}
