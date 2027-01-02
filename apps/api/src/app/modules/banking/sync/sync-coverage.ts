import {addDays, earlierDate, laterDate} from '@core/time/days';

import {BANK_CONNECTION_PROVIDERS} from '../banking-sync.constants';
import type {EnableBankingTransaction, EnableBankingTransactionFetchOptions} from './enable-banking.types';

export const INCREMENTAL_OVERLAP_DAYS = 7;

// apps/api/docs/bank-sync-and-alerts.md, "Background and foreground sync": add a provider only once its fetch time, re-read window and partial syncs are known.
const SYNC_COVERAGE_PROVIDERS: ReadonlySet<string> = new Set([BANK_CONNECTION_PROVIDERS.ENABLE_BANKING]);

export function recordsSyncCoverage(provider: string): boolean {
	return SYNC_COVERAGE_PROVIDERS.has(provider);
}

// apps/api/docs/bank-sync-and-alerts.md, "Background and foreground sync": one day past the re-read keeps a payment a file dates by purchase day and sync by booking day on one side of the edge.
export const SYNC_FINAL_MARGIN_DAYS = INCREMENTAL_OVERLAP_DAYS + 1;

export type FinalSyncDays = {from: string; through: string};

export function finalSyncDays({
	provider,
	syncCoveredFrom,
	syncCoveredThrough,
	oldestPendingDay,
}: {
	provider: string;
	syncCoveredFrom: string | null;
	syncCoveredThrough: string | null;
	oldestPendingDay: string | null;
}): FinalSyncDays | null {
	if (!recordsSyncCoverage(provider) || !syncCoveredFrom || !syncCoveredThrough) return null;
	const from = addDays(syncCoveredFrom, SYNC_FINAL_MARGIN_DAYS);
	const beforeMargin = addDays(syncCoveredThrough, -SYNC_FINAL_MARGIN_DAYS);
	const beforePending = oldestPendingDay ? addDays(oldestPendingDay, -1) : null;
	const through = beforePending && beforePending < beforeMargin ? beforePending : beforeMargin;
	return through >= from ? {from, through} : null;
}

export function isFinalSyncDay(day: string | null, finalDays: FinalSyncDays | null): boolean {
	return day !== null && finalDays !== null && day >= finalDays.from && day <= finalDays.through;
}

export type SyncCoverage = {from: string; through: string};

type CompleteTransactionFetch = {
	options: EnableBankingTransactionFetchOptions;
	transactions: readonly EnableBankingTransaction[];
	fetchedOn: string;
};

// Enable Banking: serves a `default` fetch from the date asked for or refuses it, and never says how far back a `longest` fetch served.
export function extendSyncCoverage(previous: SyncCoverage | null, fetch: CompleteTransactionFetch): SyncCoverage {
	const fetchFrom = earlierDate(coveredFrom(fetch), fetch.fetchedOn);
	if (!previous || fetchFrom > addDays(previous.through, 1)) return {from: fetchFrom, through: fetch.fetchedOn};
	return {
		from: earlierDate(previous.from, fetchFrom),
		through: laterDate(previous.through, fetch.fetchedOn),
	};
}

export function earliestSentDay({from}: {from: string}): string {
	return addDays(from, -1);
}

function coveredFrom({options, transactions, fetchedOn}: CompleteTransactionFetch): string {
	if (options.strategy === 'default' && options.dateFrom) return options.dateFrom;
	const earliestRow = transactions
		.map((transaction) => transaction.bookingDate ?? transaction.valueDate ?? transaction.transactionDate)
		.filter((date): date is string => date !== undefined)
		.reduce<string | null>((earliest, date) => (earliest === null || date < earliest ? date : earliest), null);
	const afterEarliestRow = earliestRow === null ? fetchedOn : addDays(earliestRow, 1);
	return options.dateFrom && options.dateFrom > afterEarliestRow ? options.dateFrom : afterEarliestRow;
}
