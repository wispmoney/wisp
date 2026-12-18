import {addDays} from './banking.utils';
import type {EnableBankingTransaction, EnableBankingTransactionFetchOptions} from './enable-banking.types';
import {BANK_CONNECTION_PROVIDERS} from './services/banking-sync.constants';

export const INCREMENTAL_OVERLAP_DAYS = 7;

// docs/banking-invariants.md, "Background and foreground sync": which providers record coverage.
const SYNC_COVERAGE_PROVIDERS: ReadonlySet<string> = new Set([BANK_CONNECTION_PROVIDERS.ENABLE_BANKING]);

export function recordsSyncCoverage(provider: string): boolean {
	return SYNC_COVERAGE_PROVIDERS.has(provider);
}

// docs/banking-invariants.md, "Background and foreground sync": why the final-day margin.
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

export type CompleteTransactionFetch = {
	options: EnableBankingTransactionFetchOptions;
	transactions: readonly EnableBankingTransaction[];
	fetchedOn: string;
};

/**
 * A bank serves a `default` fetch from the date it asked for or refuses it, and never says how far back a `longest`
 * fetch served.
 */
export function extendSyncCoverage(previous: SyncCoverage | null, fetch: CompleteTransactionFetch): SyncCoverage {
	const fetchFrom = minDate(coveredFrom(fetch), fetch.fetchedOn);
	if (!previous || fetchFrom > addDays(previous.through, 1)) return {from: fetchFrom, through: fetch.fetchedOn};
	return {
		from: minDate(previous.from, fetchFrom),
		through: previous.through > fetch.fetchedOn ? previous.through : fetch.fetchedOn,
	};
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

function minDate(left: string, right: string): string {
	return left < right ? left : right;
}
