import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {
	BankTransactionBulkCategoryPreview,
	BankTransactionBulkCategoryResult,
	BankTransactionBulkCategoryScope,
	BankTransactionCategory,
} from '@wisp/contracts';
import {EntityManager, Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import type {BulkSelection} from '../api/dtos/bank-transaction-bulk-selection.dto';
import {BankAccount} from '../bank-account.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {ManualCategoryService} from '../categorization/manual-category.service';
import {lockOwnedTransactions, lockOwnerCorrections} from '../corrections/correction-records';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {RecurringSeriesService} from '../recurring/recurring-series.service';
import {AccountHistoryWriterService} from './account-history-writer.service';
import {toCategoryImpactTransaction} from './bank-transaction.service';
import {BANK_CONNECTION_PROVIDERS} from './banking-sync.constants';
import {type ResolvedBulkSelection, findSelectedTransactions, resolveBulkSelection} from './bulk-selection';

@Injectable()
export class BulkCategoryService {
	constructor(
		@InjectRepository(BankTransaction)
		private readonly repository: Repository<BankTransaction>,
		private readonly manualCategoryService: ManualCategoryService,
		private readonly accountHistoryWriter: AccountHistoryWriterService,
		private readonly recurringSeriesService: RecurringSeriesService,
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
		return {
			transactions: transactions.map((row) => {
				const apply = followUps.applyMerchantKeys.includes(row.merchantKey ?? '');
				return {
					...toCategoryImpactTransaction(row),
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
		scope: BankTransactionBulkCategoryScope,
	): Promise<BankTransactionBulkCategoryResult> {
		const {resolved, selected, followUps} = await this.plan(accountId, selection, category);
		const followUpRows =
			scope === 'ALL'
				? (
						await this.manualCategoryService.findBulkCategoryFollowUps(
							accountId,
							followUps,
							selected.map(({id}) => id),
						)
					).transactions
				: [];
		const syncedConnectionIds = await findSyncedConnectionIds(this.repository.manager, accountId, [
			...selected.map(({bankAccountId}) => bankAccountId),
			...followUpRows.map(({bankAccountId}) => bankAccountId),
		]);

		const {updated, recheckIds, undoId} = await this.accountHistoryWriter.write(
			accountId,
			{syncedConnectionIds},
			({manager}) =>
				this.writeSelection(
					manager,
					accountId,
					resolved,
					category,
					followUpRows.map(({id}) => id),
				),
		);
		await this.manualCategoryService.enqueueRechecked(recheckIds);
		return {updated, undoId};
	}

	private async plan(accountId: Account['id'], selection: BulkSelection, category: BankTransactionCategory) {
		const resolved = await resolveBulkSelection(this.recurringSeriesService, accountId, selection);
		const selected = await findSelectedTransactions(this.repository.manager, accountId, resolved);
		const followUps = await this.manualCategoryService.planBulkCategory(
			this.repository.manager,
			accountId,
			selected,
			category,
		);
		return {resolved, selected, followUps};
	}

	private async writeSelection(
		manager: EntityManager,
		accountId: Account['id'],
		selection: ResolvedBulkSelection,
		category: BankTransactionCategory,
		followUpIds: readonly string[],
	) {
		await lockOwnerCorrections(manager, accountId);
		const matched = await findSelectedTransactions(manager, accountId, selection);
		const selected = await lockOwnedTransactions(
			manager,
			accountId,
			matched.map(({id}) => id),
		);
		return this.manualCategoryService.writeBulkCategory(manager, accountId, selected, category, followUpIds);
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
