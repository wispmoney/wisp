/**
 * Pure spending-pace math: a month's spending added up day by day, against earlier months added up the same way. The
 * month summary and Home compare with the same usual months, the complete ones before it. Money is integer cents
 * (`bigint`) throughout and leaves through `formatCents`.
 */
import {
	type BaselineDay,
	type BaselineTotal,
	type DateRange,
	type SpendingPaceDay,
	USUAL_PACE_MONTHS,
	type UsualPace,
} from '@wisp/contracts';

import {addDays} from '../banking.utils';
import {averageCents, formatCents} from './bank-transaction-summary';
import {
	type PeriodGrid,
	type PeriodStart,
	calendarGrid,
	comparedLength,
	dayOfPeriod,
	periodEndIn,
	periodLength,
} from './calendar';
import {baselineCounts, completePeriodsBefore, usualPeriods} from './spending-comparison';

export type DailyCents = ReadonlyMap<number, bigint>;

export type SpendingPaceInput = {
	daysInMonth: number;
	throughDay: number;
	daily: DailyCents;
	/** Earlier months to compare with, each with its own length so shorter months stop at their last day. */
	baseline: ReadonlyArray<{days: number; daily: DailyCents}>;
};

export function buildSpendingPace(input: SpendingPaceInput): {daily: SpendingPaceDay[]; baseline: BaselineDay[]} {
	let cumulative = 0n;
	const daily = days(input.throughDay).map((day) => {
		const spending = input.daily.get(day) ?? 0n;
		cumulative += spending;
		return {day, spending: formatCents(spending), cumulative: formatCents(cumulative)};
	});

	if (input.baseline.length === 0) return {daily, baseline: []};
	const cumulativeByMonth = input.baseline.map((month) => cumulativeSeries(month.daily, month.days));
	const baseline = days(input.daysInMonth).map((day) => {
		const totals = cumulativeByMonth.map((series) => series[Math.min(day, series.length) - 1]);
		return {day, ...summarizeBaseline(totals)};
	});
	return {daily, baseline};
}

/** Average and observed low-high band; callers supply at least one baseline month. */
export function summarizeBaseline(totals: readonly bigint[]): BaselineTotal {
	const hasBand = totals.length > 1;
	return {
		average: formatCents(averageCents(totals)),
		low: hasBand ? formatCents(totals.reduce((min, value) => (value < min ? value : min))) : null,
		high: hasBand ? formatCents(totals.reduce((max, value) => (value > max ? value : max))) : null,
	};
}

/**
 * The complete months the usual pace of `month` averages, oldest first: the newest `USUAL_PACE_MONTHS` before it that
 * one run of covered days holds whole, from the 1st to the last day, however long ago.
 */
export function usualPaceMonths(month: string, coveredDays: readonly DateRange[]): string[] {
	return completePeriodsBefore(`${month}-01`, calendarGrid('month'), coveredDays, USUAL_PACE_MONTHS).map((start) =>
		start.slice(0, 7),
	);
}

export type HomePaceInput = {
	grid: PeriodGrid;
	start: string;
	asOf: string;
	lastCoveredDay: string | null;
	coveredDays: readonly DateRange[];
	usualStarts?: readonly PeriodStart[];
	spending: ReadonlyMap<PeriodStart, DailyCents>;
};

export function buildHomePace({
	grid,
	start,
	asOf,
	lastCoveredDay,
	coveredDays,
	usualStarts = completePeriodsBefore(start, grid, coveredDays, usualPeriods(grid.interval)),
	spending,
}: HomePaceInput): {
	daily: SpendingPaceDay[];
	uncovered: Array<{from: number; to: number}>;
	usual: (UsualPace & {periods: string[]}) | null;
} {
	const length = periodLength(grid, start);
	const end = periodEndIn(grid, start);
	const last = lastCoveredDay && lastCoveredDay < end ? lastCoveredDay : end;
	const throughDay = lastCoveredDay && lastCoveredDay >= start ? dayOfPeriod(start, last) : 0;
	const pace = buildSpendingPace({
		daysInMonth: length,
		throughDay,
		daily: spending.get(start) ?? new Map(),
		baseline:
			usualStarts.length < baselineCounts(grid.interval).least
				? []
				: usualStarts.map((earlier) => ({
						days: comparedLength(grid, start, earlier),
						daily: spending.get(earlier) ?? new Map(),
					})),
	});
	const usualTotals = usualStarts.map((earlier) =>
		[...(spending.get(earlier)?.values() ?? [])].reduce((sum, cents) => sum + cents, 0n),
	);
	const uncovered = uncoveredDays(
		start,
		Math.min(length, Math.max(throughDay, dayOfPeriod(start, asOf) - 1)),
		coveredDays,
	);
	if (pace.baseline.length === 0) return {daily: pace.daily, uncovered, usual: null};
	return {
		daily: pace.daily,
		uncovered,
		usual: {
			months: grid.interval === 'month' ? usualStarts.map((earlier) => earlier.slice(0, 7)) : [],
			periods: [...usualStarts],
			daily: pace.baseline,
			byLastCoveredDay: throughDay === 0 ? formatCents(0n) : pace.baseline[throughDay - 1].average,
			month: formatCents(averageCents(usualTotals)),
		},
	};
}

function uncoveredDays(
	start: string,
	lastDay: number,
	coveredDays: readonly DateRange[],
): Array<{from: number; to: number}> {
	const runs: Array<{from: number; to: number}> = [];
	for (const day of days(lastDay)) {
		const date = addDays(start, day - 1);
		if (coveredDays.some((range) => range.from <= date && date <= range.to)) continue;
		const last = runs.at(-1);
		if (last && last.to === day - 1) last.to = day;
		else runs.push({from: day, to: day});
	}
	return runs;
}

function cumulativeSeries(daily: DailyCents, monthDays: number): bigint[] {
	let total = 0n;
	return days(monthDays).map((day) => (total += daily.get(day) ?? 0n));
}

function days(count: number): number[] {
	return Array.from({length: count}, (_, index) => index + 1);
}
