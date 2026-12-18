/** Pure period math for comparing a period's spending with earlier ones. Only complete periods count. */
import {
	type CashFlowInterval,
	type ComparedSpending,
	type DateRange,
	MIN_USUAL_PERIODS,
	type PeriodCoverage,
	type PeriodInterval,
	SPENDING_COMPARISONS,
	type SpendingComparison,
	USUAL_PERIODS,
} from '@wisp/contracts';

import {addDays} from '../banking.utils';
import {averageCents, formatCents, nextPeriodStart} from './bank-transaction-summary';
import {
	CALENDAR_MONTHS,
	type Calendar,
	type PeriodGrid,
	addMonths,
	dateOfDay,
	dayOfMonth,
	daysBetween,
	daysInCalendarMonth,
	monthLength,
	monthOf,
	monthsBetween,
	periodEndIn,
} from './calendar';

/** The first days of the periods each comparison averages, oldest first; null without that comparison. */
export type ComparisonPeriods = Record<SpendingComparison, string[] | null>;

export const NO_COMPARISONS: ComparisonPeriods = {usual: null, previous: null, lastYear: null};

export function periodEnd(start: string, interval: CashFlowInterval, calendar: Calendar = CALENDAR_MONTHS): string {
	return addDays(nextPeriodStart(start, interval, calendar), -1);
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

export const previousPeriodStart = (start: string, grid: PeriodGrid) => grid.startOf(addDays(start, -1));

/** How many complete periods usual averages at most; a custom range has no usual. */
export function usualPeriods(interval: PeriodInterval): number {
	return interval === 'custom' ? 0 : USUAL_PERIODS[interval];
}

/** The same month or quarter a year earlier; null for other periods. */
export function lastYearStart(start: string, grid: PeriodGrid): string | null {
	if (grid.interval !== 'month' && grid.interval !== 'quarter') return null;
	const month = addMonths(start.slice(0, 7), -12);
	// Its last day is always in the month named after it, whatever the month start day.
	return grid.startOf(`${month}-${String(daysInCalendarMonth(month)).padStart(2, '0')}`);
}

/**
 * The newest `limit` periods before `start` that one run of covered days holds whole, however long ago, as their first
 * days, oldest first.
 */
export function completePeriodsBefore(
	start: string,
	grid: PeriodGrid,
	coveredDays: readonly DateRange[],
	limit: number,
): string[] {
	const complete: string[] = [];
	if (limit === 0) return complete;
	const before = previousPeriodStart(start, grid);
	for (const range of [...coveredDays].reverse()) {
		const newest = grid.startOf(range.to);
		for (
			let earlier = newest < before ? newest : before;
			earlier >= range.from;
			earlier = previousPeriodStart(earlier, grid)
		) {
			if (periodEndIn(grid, earlier) <= range.to) complete.unshift(earlier);
			if (complete.length === limit) return complete;
		}
	}
	return complete;
}

export function comparisonPeriods(
	start: string,
	grid: PeriodGrid,
	coveredDays: readonly DateRange[],
): ComparisonPeriods {
	const usual = completePeriodsBefore(start, grid, coveredDays, usualPeriods(grid.interval));
	const whole = (earlier: string | null) =>
		earlier !== null && coveredDays.some((range) => range.from <= earlier && periodEndIn(grid, earlier) <= range.to)
			? [earlier]
			: null;
	return {
		usual: usual.length < MIN_USUAL_PERIODS ? null : usual,
		previous: whole(previousPeriodStart(start, grid)),
		lastYear: whole(lastYearStart(start, grid)),
	};
}

/**
 * `through` moved to the same point of the earlier period starting on `earlier`: as many days in, up to its last day,
 * except in a year, where it is the same day of the same month, a day its shorter month lacks being that month's last.
 */
function sameDayIn(earlier: string, grid: PeriodGrid, through: string): string {
	if (grid.interval !== 'year') {
		const day = addDays(earlier, daysBetween(grid.startOf(through), through));
		const last = periodEndIn(grid, earlier);
		return day < last ? day : last;
	}
	const {calendar} = grid;
	const month = monthOf(through, calendar);
	const intoPeriod = monthsBetween(monthOf(grid.startOf(through), calendar), month);
	const target = addMonths(monthOf(earlier, calendar), intoPeriod);
	return dateOfDay(target, Math.min(dayOfMonth(through, calendar), monthLength(target, calendar)), calendar);
}

/** A period, the days of it that count, and the earlier periods it is compared with. */
export type ComparedPeriod = {
	interval: PeriodInterval;
	grid: PeriodGrid;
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
	{grid, period, asOf}: {grid: PeriodGrid; period: string; asOf: string},
	coveredDays: readonly DateRange[],
): ComparedPeriod {
	const start = grid.startOf(period);
	const end = periodEndIn(grid, start);
	const through = countedThrough(start, end, coveredDays);
	const ended = through === end && end < asOf;
	const periods =
		through && !hasGap({start, end, through, asOf}, coveredDays)
			? comparisonPeriods(start, grid, coveredDays)
			: NO_COMPARISONS;
	const from = [...comparedStarts(periods)].reduce((earliest, day) => (day < earliest ? day : earliest), start);
	return {interval: grid.interval, grid, start, end, through, ended, periods, from};
}

/** The first days of every earlier period some comparison averages. */
export function comparedStarts(periods: ComparisonPeriods): Set<string> {
	return new Set(SPENDING_COMPARISONS.flatMap((comparison) => periods[comparison] ?? []));
}

/** Whether a day of an earlier period counts against the period: any, or up to the same day while it runs. */
export function isCompared({grid, through, ended}: ComparedPeriod, date: string): boolean {
	return ended || (through !== null && date <= sameDayIn(grid.startOf(date), grid, through));
}

/** Spending by key: in the period, and by first day in the earlier ones it is compared with. */
export function addUpSpending<K>(
	period: ComparedPeriod,
	rows: ReadonlyArray<{key: K; date: string; cents: bigint}>,
): {current: Map<K, bigint>; earlier: Map<K, Map<string, bigint>>} {
	const current = new Map<K, bigint>();
	const earlier = new Map<K, Map<string, bigint>>();
	const compared = comparedStarts(period.periods);
	for (const {key, date, cents} of rows) {
		if (date >= period.start) {
			current.set(key, (current.get(key) ?? 0n) + cents);
			continue;
		}
		const from = period.grid.startOf(date);
		if (!compared.has(from) || !isCompared(period, date)) continue;
		const byPeriod = earlier.get(key) ?? new Map<string, bigint>();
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
