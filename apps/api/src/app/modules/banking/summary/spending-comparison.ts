import {
	BANK_TRANSACTION_UNCATEGORIZED,
	type BankTransactionCategoryFilterValue,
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
import {addTo, averageCents, formatCents} from './bank-transaction-summary';
import {
	type PeriodGrid,
	addMonths,
	dateOfDay,
	dayOfMonth,
	daysBetween,
	lastDayOfCalendarMonth,
	monthLength,
	monthOf,
	monthsBetween,
	periodEndIn,
} from './calendar';

export type ComparisonPeriods = Record<SpendingComparison, string[] | null>;

export const NO_COMPARISONS: ComparisonPeriods = {usual: null, previous: null, lastYear: null};

export const NO_BASELINE_CATEGORIES = new Set<BankTransactionCategoryFilterValue>([
	'REFUND',
	BANK_TRANSACTION_UNCATEGORIZED,
]);

export function countedThrough(start: string, end: string, coveredDays: readonly DateRange[]): string | null {
	const last = coveredDays.findLast((range) => range.from <= end && start <= range.to);
	if (!last) return null;
	return last.to < end ? last.to : end;
}

export function lastCoveredDayIn(
	{start, end}: {start: string; end: string},
	lastCoveredDay: string | null,
): string | null {
	if (!lastCoveredDay) return null;
	const through = lastCoveredDay < end ? lastCoveredDay : end;
	return through < start ? null : through;
}

export function periodCoverage(start: string, end: string, coveredDays: readonly DateRange[]): PeriodCoverage {
	if (coveredDays.some((range) => range.from <= start && end <= range.to)) return 'whole';
	return coveredDays.some((range) => range.from <= end && start <= range.to) ? 'part' : 'none';
}

export function coversWholePeriod(grid: PeriodGrid, start: string, coveredDays: readonly DateRange[]): boolean {
	return periodCoverage(start, periodEndIn(grid, start), coveredDays) === 'whole';
}

export function hasGap(
	{start, end, through, asOf}: {start: string; end: string; through: string; asOf: string},
	coveredDays: readonly DateRange[],
): boolean {
	return end < asOf && periodCoverage(start, through, coveredDays) !== 'whole';
}

export const previousPeriodStart = (start: string, grid: PeriodGrid) => grid.startOf(addDays(start, -1));

export function usualPeriods(interval: PeriodInterval): number {
	return interval === 'custom' ? 0 : USUAL_PERIODS[interval];
}

export function baselineCounts(interval: PeriodInterval): {most: number; least: number} {
	return interval === 'custom' ? {most: 1, least: 1} : {most: USUAL_PERIODS[interval], least: MIN_USUAL_PERIODS};
}

export function lastYearStart(start: string, grid: PeriodGrid): string | null {
	if (grid.interval !== 'month' && grid.interval !== 'quarter') return null;
	return grid.startOf(lastDayOfCalendarMonth(addMonths(start.slice(0, 7), -12)));
}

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

function comparisonPeriods(start: string, grid: PeriodGrid, coveredDays: readonly DateRange[]): ComparisonPeriods {
	const usual = completePeriodsBefore(start, grid, coveredDays, usualPeriods(grid.interval));
	const whole = (earlier: string | null) =>
		earlier !== null && coversWholePeriod(grid, earlier, coveredDays) ? [earlier] : null;
	return {
		usual: usual.length < MIN_USUAL_PERIODS ? null : usual,
		previous: whole(previousPeriodStart(start, grid)),
		lastYear: whole(lastYearStart(start, grid)),
	};
}

function sameDayIn(earlier: string, grid: PeriodGrid, through: string): string {
	return grid.interval === 'year'
		? sameMonthAndDayIn(earlier, grid, through)
		: sameDaysIntoPeriod(earlier, grid, through);
}

function sameDaysIntoPeriod(earlier: string, grid: PeriodGrid, through: string): string {
	const day = addDays(earlier, daysBetween(grid.startOf(through), through));
	const last = periodEndIn(grid, earlier);
	return day < last ? day : last;
}

function sameMonthAndDayIn(earlier: string, grid: PeriodGrid, through: string): string {
	const {calendar} = grid;
	const month = monthOf(through, calendar);
	const intoPeriod = monthsBetween(monthOf(grid.startOf(through), calendar), month);
	const target = addMonths(monthOf(earlier, calendar), intoPeriod);
	return dateOfDay(target, Math.min(dayOfMonth(through, calendar), monthLength(target, calendar)), calendar);
}

export type ComparedPeriod = {
	interval: PeriodInterval;
	grid: PeriodGrid;
	start: string;
	end: string;
	through: string | null;
	ended: boolean;
	periods: ComparisonPeriods;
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
	return {interval: grid.interval, grid, start, end, through, ended, periods, from: earliestStart(start, periods)};
}

export function earliestStart(start: string, periods: ComparisonPeriods): string {
	return [...comparedStarts(periods)].reduce((earliest, day) => (day < earliest ? day : earliest), start);
}

export function comparedStarts(periods: ComparisonPeriods): Set<string> {
	return new Set(SPENDING_COMPARISONS.flatMap((comparison) => periods[comparison] ?? []));
}

export function isCompared({grid, through, ended}: ComparedPeriod, date: string): boolean {
	return ended || (through !== null && date <= sameDayIn(grid.startOf(date), grid, through));
}

export function addUpSpending<K>(
	period: ComparedPeriod,
	rows: ReadonlyArray<{key: K; date: string; cents: bigint}>,
): {current: Map<K, bigint>; earlier: Map<K, Map<string, bigint>>} {
	const current = new Map<K, bigint>();
	const earlier = new Map<K, Map<string, bigint>>();
	const compared = comparedStarts(period.periods);
	for (const {key, date, cents} of rows) {
		if (date >= period.start) {
			addTo(current, key, cents);
			continue;
		}
		const from = period.grid.startOf(date);
		if (!compared.has(from) || !isCompared(period, date)) continue;
		earlier.set(key, addTo(earlier.get(key) ?? new Map<string, bigint>(), from, cents));
	}
	return {current, earlier};
}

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
