/**
 * Pure spending-pace math: a month's spending added up day by day, against earlier months added up the same way. The
 * month summary and Home compare with the same usual months, the complete ones before it. Money is integer cents
 * (`bigint`) throughout and leaves through `formatCents`.
 */
import {
	type BaselineDay,
	type BaselineTotal,
	type DateRange,
	MIN_USUAL_PACE_MONTHS,
	type SpendingPaceDay,
	USUAL_PACE_MONTHS,
	type UsualPace,
} from '@wisp/contracts';

import {averageCents, formatCents} from './bank-transaction-summary';
import {CALENDAR_MONTHS, type Calendar, calendarGrid, dateOfDay, dayOfMonth, monthLength, monthStart} from './calendar';
import {completePeriodsBefore} from './spending-comparison';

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
	month: string;
	/** Today, a day of `month`. */
	asOf: string;
	lastCoveredDay: string | null;
	coveredDays: readonly DateRange[];
	usualMonths?: readonly string[];
	/** Spending by month (`YYYY-MM`) and day of it; days after the last covered day are ignored. */
	spending: ReadonlyMap<string, DailyCents>;
	/** The months `month` and the usual months are of. */
	calendar?: Calendar;
};

/**
 * Each earlier month is added up through the same day of the month. No usual pace while fewer than
 * `MIN_USUAL_PACE_MONTHS` complete months exist.
 */
export function buildHomePace({
	month,
	asOf,
	lastCoveredDay,
	coveredDays,
	usualMonths: months = usualPaceMonths(month, coveredDays),
	spending,
	calendar = CALENDAR_MONTHS,
}: HomePaceInput): {
	daily: SpendingPaceDay[];
	uncovered: Array<{from: number; to: number}>;
	usual: UsualPace | null;
} {
	const monthDays = monthLength(month, calendar);
	const start = monthStart(month, calendar);
	// A last covered day before this month leaves none of it covered.
	const throughDay = lastCoveredDay && lastCoveredDay >= start ? dayOfMonth(lastCoveredDay, calendar) : 0;
	const pace = buildSpendingPace({
		daysInMonth: monthDays,
		throughDay,
		daily: spending.get(month) ?? new Map(),
		baseline:
			months.length < MIN_USUAL_PACE_MONTHS
				? []
				: months.map((earlier) => ({
						days: monthLength(earlier, calendar),
						daily: spending.get(earlier) ?? new Map(),
					})),
	});
	const usualTotals = months.map((earlier) =>
		[...(spending.get(earlier)?.values() ?? [])].reduce((sum, cents) => sum + cents, 0n),
	);
	const uncovered = uncoveredDays(
		{month, calendar},
		Math.max(throughDay, dayOfMonth(asOf, calendar) - 1),
		coveredDays,
	);
	if (pace.baseline.length === 0) return {daily: pace.daily, uncovered, usual: null};
	return {
		daily: pace.daily,
		uncovered,
		usual: {
			months: [...months],
			daily: pace.baseline,
			byLastCoveredDay: throughDay === 0 ? formatCents(0n) : pace.baseline[throughDay - 1].average,
			// Not the last point of the line, which leaves out the last days of months longer than this one.
			month: formatCents(averageCents(usualTotals)),
		},
	};
}

function uncoveredDays(
	{month, calendar}: {month: string; calendar: Calendar},
	lastDay: number,
	coveredDays: readonly DateRange[],
): Array<{from: number; to: number}> {
	const runs: Array<{from: number; to: number}> = [];
	for (const day of days(lastDay)) {
		const date = dateOfDay(month, day, calendar);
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
