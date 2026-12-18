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
import {BankTransaction} from '../bank-transaction.entity';
import {ManualCategoryService} from '../categorization/manual-category.service';
import {lockOwnedTransactions, lockOwnerCorrections} from '../corrections/correction-records';
import {RecurringSeriesService} from '../recurring/recurring-series.service';
import {AccountHistoryWriterService} from './account-history-writer.service';
import {toCategoryImpactTransaction} from './bank-transaction.service';
import {BANK_CONNECTION_PROVIDERS} from './banking-sync.constants';
import {type ResolvedBulkSelection, findSelectedTransactions, resolveBulkSelection} from './bulk-selection';

// apps/api/docs/derived-data-writes.md, "User choices": a bulk category follows a manual category's rules for several rows at once.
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
		const resolved = await resolveBulkSelection(this.recurringSeriesService, accountId, selection);
		const selected = await findSelectedTransactions(this.repository.manager, accountId, resolved);
		const followUps = await this.manualCategoryService.planBulkCategory(
			this.repository.manager,
			accountId,
			selected,
			category,
		);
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

	// apps/api/docs/derived-data-writes.md, "User choices": another owner's row or an empty filter is refused (404) unwritten; a filter is matched again inside the write.
	async update(
		accountId: Account['id'],
		selection: BulkSelection,
		category: BankTransactionCategory,
		scope: BankTransactionBulkCategoryScope,
	): Promise<BankTransactionBulkCategoryResult> {
		const resolved = await resolveBulkSelection(this.recurringSeriesService, accountId, selection);
		const selected = await findSelectedTransactions(this.repository.manager, accountId, resolved);
		const followUps = await this.manualCategoryService.planBulkCategory(
			this.repository.manager,
			accountId,
			selected,
			category,
		);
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
			async ({manager}) =>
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
	const rows: {id: string}[] = await manager.query(
		`SELECT DISTINCT connection."id" FROM "bank_accounts" bank_account
		INNER JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
		WHERE bank_account."id" = ANY($1::uuid[]) AND connection."accountId" = $2 AND connection."provider" <> $3`,
		[[...new Set(bankAccountIds)], accountId, BANK_CONNECTION_PROVIDERS.FILE],
	);
	return rows.map(({id}) => id);
}
