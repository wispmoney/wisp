/** Pure period math for comparing a week's, month's or year's spending with earlier ones. Only complete periods count. */
import {
	type CashFlowInterval,
	type ComparedSpending,
	type DateRange,
	MIN_USUAL_PERIODS,
	type PeriodCoverage,
	SPENDING_COMPARISONS,
	type SpendingComparison,
	USUAL_PERIODS,
} from '@wisp/contracts';

import {addDays} from '../banking.utils';
import {averageCents, formatCents, nextPeriodStart, periodStart} from './bank-transaction-summary';

/** The first days of the periods each comparison averages, oldest first; null without that comparison. */
export type ComparisonPeriods = Record<SpendingComparison, string[] | null>;

export const NO_COMPARISONS: ComparisonPeriods = {usual: null, previous: null, lastYear: null};

export function periodEnd(start: string, interval: CashFlowInterval): string {
	return addDays(nextPeriodStart(start, interval), -1);
}

/** The last day of a period that its data covers; null when it covers none. */
export function countedThrough(start: string, end: string, coveredDays: readonly DateRange[]): string | null {
	const last = coveredDays.findLast((range) => range.from <= end && start <= range.to);
	if (!last) return null;
	return last.to < end ? last.to : end;
}

export function periodCoverage(start: string, end: string, coveredDays: readonly DateRange[]): PeriodCoverage {
	if (coveredDays.some((range) => range.from <= start && end <= range.to)) return 'whole';
	return coveredDays.some((range) => range.from <= end && start <= range.to) ? 'part' : 'none';
}

/**
 * Over but missing days before its last covered one: its total is of fewer days than those it would be held against. A
 * period that still runs keeps its comparison, as its missing days may yet come in.
 */
export function hasGap(
	{start, end, through, asOf}: {start: string; end: string; through: string; asOf: string},
	coveredDays: readonly DateRange[],
): boolean {
	return end < asOf && periodCoverage(start, through, coveredDays) !== 'whole';
}

export const previousPeriodStart = (start: string, interval: CashFlowInterval) =>
	periodStart(addDays(start, -1), interval);

/**
 * The newest `limit` periods before `start` that one run of covered days holds whole, however long ago, as their first
 * days, oldest first.
 */
export function completePeriodsBefore(
	start: string,
	interval: CashFlowInterval,
	coveredDays: readonly DateRange[],
	limit: number,
): string[] {
	const complete: string[] = [];
	const before = previousPeriodStart(start, interval);
	for (const range of [...coveredDays].reverse()) {
		const newest = periodStart(range.to, interval);
		for (
			let earlier = newest < before ? newest : before;
			earlier >= range.from;
			earlier = previousPeriodStart(earlier, interval)
		) {
			if (periodEnd(earlier, interval) <= range.to) complete.unshift(earlier);
			if (complete.length === limit) return complete;
		}
	}
	return complete;
}

export function comparisonPeriods(
	start: string,
	interval: CashFlowInterval,
	coveredDays: readonly DateRange[],
): ComparisonPeriods {
	const usual = completePeriodsBefore(start, interval, coveredDays, USUAL_PERIODS[interval]);
	const whole = (earlier: string) =>
		coveredDays.some((range) => range.from <= earlier && periodEnd(earlier, interval) <= range.to)
			? [earlier]
			: null;
	return {
		usual: usual.length < MIN_USUAL_PERIODS ? null : usual,
		previous: whole(previousPeriodStart(start, interval)),
		lastYear: interval === 'month' ? whole(`${Number(start.slice(0, 4)) - 1}${start.slice(4)}`) : null,
	};
}

/** `through` moved to the same day of an earlier period. A day a shorter month lacks sorts after its last one. */
function sameDayIn(earlier: string, interval: CashFlowInterval, through: string): string {
	if (interval === 'week') return addDays(earlier, daysBetween(periodStart(through, interval), through));
	const kept = interval === 'month' ? 7 : 4;
	return `${earlier.slice(0, kept)}${through.slice(kept)}`;
}

/** A period, the days of it that count, and the earlier periods it is compared with. */
export type ComparedPeriod = {
	interval: CashFlowInterval;
	start: string;
	end: string;
	/** The last day counted; null when no data reaches the period. */
	through: string | null;
	/** Over and covered to its last day, so it is compared with whole periods rather than through the same day. */
	ended: boolean;
	periods: ComparisonPeriods;
	/** The first day to read: the earliest compared period's, or its own. */
	from: string;
};

export function comparePeriod(
	{interval, period, asOf}: {interval: CashFlowInterval; period: string; asOf: string},
	coveredDays: readonly DateRange[],
): ComparedPeriod {
	const start = periodStart(period, interval);
	const end = periodEnd(start, interval);
	const through = countedThrough(start, end, coveredDays);
	const ended = through === end && end < asOf;
	const periods =
		through && !hasGap({start, end, through, asOf}, coveredDays)
			? comparisonPeriods(start, interval, coveredDays)
			: NO_COMPARISONS;
	const compared = SPENDING_COMPARISONS.flatMap((comparison) => periods[comparison] ?? []);
	const from = compared.reduce((earliest, day) => (day < earliest ? day : earliest), start);
	return {interval, start, end, through, ended, periods, from};
}

/** Whether a day of an earlier period counts against the period: any, or up to the same day while it runs. */
export function isCompared({interval, through, ended}: ComparedPeriod, date: string): boolean {
	return ended || (through !== null && date <= sameDayIn(periodStart(date, interval), interval, through));
}

/** Spending by key: in the period, and by first day in the earlier ones it is compared with. */
export function addUpSpending<K>(
	period: ComparedPeriod,
	rows: ReadonlyArray<{key: K; date: string; cents: bigint}>,
): {current: Map<K, bigint>; earlier: Map<K, Map<string, bigint>>} {
	const current = new Map<K, bigint>();
	const earlier = new Map<K, Map<string, bigint>>();
	for (const {key, date, cents} of rows) {
		if (date >= period.start) {
			current.set(key, (current.get(key) ?? 0n) + cents);
			continue;
		}
		if (!isCompared(period, date)) continue;
		const byPeriod = earlier.get(key) ?? new Map<string, bigint>();
		const from = periodStart(date, period.interval);
		earlier.set(key, byPeriod.set(from, (byPeriod.get(from) ?? 0n) + cents));
	}
	return {current, earlier};
}

/** Averages what each comparison's periods spent, from their spending by first day. */
export function compareSpending(
	spending: bigint,
	periods: ComparisonPeriods,
	byPeriod: ReadonlyMap<string, bigint> | undefined,
): ComparedSpending {
	const compared = SPENDING_COMPARISONS.map((comparison) => [
		comparison,
		averageSpending(periods[comparison], byPeriod),
	]);
	return {
		spending: formatCents(spending),
		...(Object.fromEntries(compared) as Record<SpendingComparison, string | null>),
	};
}

export function averageSpending(periods: readonly string[], byPeriod?: ReadonlyMap<string, bigint>): string;
export function averageSpending(
	periods: readonly string[] | null,
	byPeriod?: ReadonlyMap<string, bigint>,
): string | null;
export function averageSpending(periods: readonly string[] | null, byPeriod?: ReadonlyMap<string, bigint>) {
	return periods && formatCents(averageCents(periods.map((start) => byPeriod?.get(start) ?? 0n)));
}

function daysBetween(from: string, to: string): number {
	return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
}
