import {Injectable, Logger} from '@nestjs/common';
import {DataSource} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {safeErrorName} from '../banking.utils';
import {CategorizationScheduler} from '../categorization/categorization-scheduler.service';
import {recomputeCurrencyExchanges} from '../currency-exchange/currency-exchange-recompute';
import {MerchantLogoService} from '../merchant-logos/merchant-logo.service';
import {recomputeOwnTransfersAndCategories} from '../own-transfer/own-transfer-category';
import type {OwnTransferRecomputeScope} from '../own-transfer/own-transfer-recompute';
import {ReportingCurrencyService} from './reporting-currency.service';

export type DerivedDataChange =
	| {
			kind: 'sync-write';
			writtenIds: readonly string[];
			formerCounterpartIds: readonly string[];
	  }
	| {kind: 'failed-sync-write'}
	| {kind: 'file-write'; writtenIds: readonly string[]}
	| {kind: 'authorization'}
	| {kind: 'removal'}
	| {kind: 'converted-amounts'; amountsConverted: boolean; reportingCurrencyChanged: boolean};

type RefreshPlan = {
	reconcile: {historySettled: boolean} | null;
	ownTransferIds: readonly string[] | 'all' | 'all-if-reclassified';
	writtenIds: readonly string[];
	logoTransactionIds: readonly string[] | 'all';
};

// apps/api/docs/derived-data-writes.md, "Refresh after a write": a write whose changed rows are unknown refreshes the whole history.
function planRefresh(change: DerivedDataChange): RefreshPlan | null {
	switch (change.kind) {
		case 'sync-write':
			return {
				reconcile: {historySettled: true},
				ownTransferIds: [...change.writtenIds, ...change.formerCounterpartIds],
				writtenIds: change.writtenIds,
				logoTransactionIds: change.writtenIds,
			};
		case 'failed-sync-write':
			return {
				reconcile: null,
				ownTransferIds: 'all',
				writtenIds: [],
				logoTransactionIds: [],
			};
		case 'file-write':
			return {
				reconcile: {historySettled: true},
				ownTransferIds: 'all',
				writtenIds: change.writtenIds,
				logoTransactionIds: 'all',
			};
		case 'authorization':
		case 'removal':
			return {
				reconcile: {historySettled: false},
				ownTransferIds: 'all',
				writtenIds: [],
				logoTransactionIds: [],
			};
		case 'converted-amounts':
			if (!change.amountsConverted && !change.reportingCurrencyChanged) return null;
			return {
				reconcile: null,
				ownTransferIds: 'all-if-reclassified',
				writtenIds: [],
				logoTransactionIds: [],
			};
	}
}

function ownTransferScope(
	ownTransferIds: RefreshPlan['ownTransferIds'],
	reclassifiedIds: readonly string[] | null,
): OwnTransferRecomputeScope | undefined | 'skip' {
	if (ownTransferIds === 'all') return undefined;
	if (reclassifiedIds === null) return undefined;
	if (ownTransferIds === 'all-if-reclassified') return reclassifiedIds.length > 0 ? undefined : 'skip';
	return {transactionIds: [...new Set([...ownTransferIds, ...reclassifiedIds])]};
}

@Injectable()
export class DerivedDataRefreshService {
	private readonly logger = new Logger(DerivedDataRefreshService.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly reportingCurrencyService: ReportingCurrencyService,
		private readonly categorizationService: CategorizationScheduler,
		private readonly merchantLogoService: MerchantLogoService,
	) {}

	async refresh(ownerId: Account['id'], change: DerivedDataChange): Promise<void> {
		const plan = planRefresh(change);
		if (!plan) return;
		if (plan.reconcile) await this.reportingCurrencyService.reconcileSafely(ownerId, plan.reconcile);
		await this.recomputeLabels(ownerId, plan);
		if (plan.writtenIds.length === 0) return;
		await this.merchantLogoService.enqueueForOwnerSafely(
			ownerId,
			plan.logoTransactionIds === 'all' ? undefined : plan.logoTransactionIds,
		);
	}

	async recomputeAllLabels(): Promise<void> {
		const owners: Array<{accountId: string}> = await this.dataSource.query(
			'SELECT DISTINCT "accountId" FROM "bank_connections" ORDER BY "accountId"',
		);
		for (const {accountId} of owners) {
			await this.recomputeLabels(accountId, {ownTransferIds: 'all', writtenIds: []});
		}
	}

	// apps/api/docs/banking-invariants.md, "Concurrency patterns used here": exchanges, then own transfers, then the categorization enqueues.
	private async recomputeLabels(
		ownerId: Account['id'],
		{ownTransferIds, writtenIds}: Pick<RefreshPlan, 'ownTransferIds' | 'writtenIds'>,
	): Promise<void> {
		const exchanges = await this.recomputeExchanges(ownerId);
		const scope = ownTransferScope(ownTransferIds, exchanges?.reclassifiedIds ?? null);
		if (scope !== 'skip') await this.recomputeOwnTransfers(ownerId, scope);
		const writtenQueued = await this.enqueueCategorization(writtenIds, 'Transaction');
		const queued = new Set(writtenQueued ? writtenIds : []);
		const formerLegIds = (exchanges?.requeuedIds ?? []).filter((id) => !queued.has(id));
		await this.enqueueCategorization(formerLegIds, 'Former exchange');
	}

	private async recomputeExchanges(
		ownerId: Account['id'],
	): Promise<{reclassifiedIds: string[]; requeuedIds: string[]} | null> {
		try {
			const result = await this.dataSource.transaction((manager) => recomputeCurrencyExchanges(manager, ownerId));
			if (result.transactionsChanged > 0) {
				this.logger.log(`Currency exchanges recomputed: ${result.transactionsChanged} transactions changed`);
			}
			return {reclassifiedIds: result.reclassifiedIds, requeuedIds: result.requeuedIds};
		} catch (error) {
			this.logger.warn(`Currency exchange recompute failed: ${safeErrorName(error)}`);
			return null;
		}
	}

	private async recomputeOwnTransfers(ownerId: Account['id'], scope?: OwnTransferRecomputeScope): Promise<void> {
		try {
			await this.recomputeOwnTransfersOnce(ownerId, scope);
			return;
		} catch (error) {
			this.logger.warn(`Own-transfer recompute failed: ${safeErrorName(error)}`);
			if (!scope) return;
		}
		try {
			await this.recomputeOwnTransfersOnce(ownerId);
		} catch (error) {
			this.logger.warn(`Own-transfer recompute failed: ${safeErrorName(error)}`);
		}
	}

	private async recomputeOwnTransfersOnce(ownerId: Account['id'], scope?: OwnTransferRecomputeScope): Promise<void> {
		if (scope?.transactionIds.length === 0) return;
		const startedAt = Date.now();
		const {result, requeuedIds} = await this.dataSource.transaction((manager) =>
			recomputeOwnTransfersAndCategories(manager, ownerId, scope),
		);
		await this.enqueueCategorization(requeuedIds, 'Former own-transfer');
		if (result.transactionsChanged > 0 || result.accountIbansAdded > 0) {
			this.logger.log(
				`Own transfers recomputed${scope ? ' in scope' : ''}: ${result.transactionsChanged} transactions ` +
					`changed, ${result.accountIbansAdded} account IBANs added in ${Date.now() - startedAt} ms`,
			);
		}
	}

	private async enqueueCategorization(transactionIds: readonly string[], logLabel: string): Promise<boolean> {
		if (transactionIds.length === 0) return true;
		try {
			await this.categorizationService.enqueueForTransactions(transactionIds);
			return true;
		} catch (error) {
			this.logger.warn(`${logLabel} categorization enqueue failed: ${safeErrorName(error)}`);
			return false;
		}
	}
}
