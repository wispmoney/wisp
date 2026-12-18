/**
 * Which accounts and days a report counts, and which earlier days it may be compared with. Every report asks one
 * `Report` for them, so a total, its chart and its transactions stop at the same day.
 */
import {
	type CashFlowInterval,
	type DateRange,
	MAX_DAYS_BEHIND,
	MIN_USUAL_PACE_MONTHS,
	MIN_USUAL_PERIODS,
	type ReportScope,
	USUAL_PACE_MONTHS,
} from '@wisp/contracts';

import {addDays} from '../banking.utils';
import {CALENDAR_MONTHS, type Calendar, type PeriodGrid, calendarGrid, monthStart, periodEndIn} from './calendar';
import {mergeRanges, withoutGaps} from './date-ranges';
import {
	type ComparedPeriod,
	NO_COMPARISONS,
	completePeriodsBefore,
	countedThrough,
	hasGap,
	lastYearStart,
	periodCoverage,
	periodEnd,
	previousPeriodStart,
	usualPeriods,
} from './spending-comparison';

export type AccountCoverage = {bankAccountId: string; ranges: readonly DateRange[]};
/** Both ends included; a null start reaches back to the first transaction. */
export type ReportPeriod = {start: string | null; end: string};
export type CountedPeriod = {
	/** The last day counted; null when counting stops before the period. */
	through: string | null;
	/** Whether any day of it up to then is covered. */
	covered: boolean;
	/** The days that hold the earlier periods it may be compared with, for `completePeriodsBefore`; none without a comparison. */
	comparableDays: readonly DateRange[];
};

export type Report = {
	/** Undefined for all of the owner's. */
	bankAccountIds: readonly string[] | undefined;
	/** The months it counts: calendar months without a report scope, the owner's with one. */
	calendar: Calendar;
	/** The last day any period counts; null without data. */
	lastCoveredDay: string | null;
	/** The days up to it the data covers. */
	coveredDays: readonly DateRange[];
	count(period: ReportPeriod): CountedPeriod;
};

export type ScopedReport = Report & {
	bankAccountIds: readonly string[];
	/**
	 * From the first covered day to the last, without any account's missing days: an earlier period is complete when they
	 * hold all of it. They include the days between one account's last and another's first, which no account covers.
	 */
	completeDays: readonly DateRange[];
	/** `oldestStart` is the first day of the oldest period it compares with. */
	describe(period: ReportPeriod, oldestStart?: string): ReportScope;
};

/** A period's totals are known once a day of it is covered or the list gives a transaction for it; else unknown, not zero. */
export function isKnown({through, covered}: CountedPeriod, stored: boolean): boolean {
	return through !== null && (covered || stored);
}

/**
 * One period of a scoped report over a range, `end` being its last day up to the range's end: the last day it counts,
 * and whether it is complete, over and counted to its last day without missing days. An unknown one keeps its `end`.
 */
export function countWindow(
	report: ScopedReport,
	{start, end}: ReportPeriod & {start: string},
	{interval, asOf}: {interval: CashFlowInterval; asOf: string},
	stored: boolean,
): {end: string; complete: boolean; known: boolean} {
	const counted = report.count({start, end});
	if (!isKnown(counted, stored) || !counted.through) return {end, complete: false, known: false};
	const {through} = counted;
	const complete =
		through === periodEnd(start, interval, report.calendar) &&
		through < asOf &&
		periodCoverage(start, through, report.completeDays) === 'whole';
	return {end: through, complete, known: true};
}

export type FindStoredPeriods = (periods: readonly DateRange[]) => Promise<ReadonlySet<string>>;

/**
 * `comparePeriod` for a scoped report: the period counts through its last counted day, and an earlier one is compared
 * with only when it is complete and known, the newest `USUAL_PERIODS` of them for usual. `findStored` is asked about the
 * periods no day is covered of, and only when the answer can change the result.
 */
export async function compareReportPeriod(
	report: Report,
	{grid, period, asOf}: {grid: PeriodGrid; period: string; asOf: string},
	findStored: FindStoredPeriods,
): Promise<ComparedPeriod & {known: boolean}> {
	const start = grid.startOf(period);
	const end = periodEndIn(grid, start);
	const counted = report.count({start, end});
	const {through} = counted;
	const countOf = (from: string) => report.count({start: from, end: periodEndIn(grid, from)});
	const usualCount = usualPeriods(grid.interval);
	const lastYear = lastYearStart(start, grid);
	const previous = previousPeriodStart(start, grid);
	const complete = through ? completePeriodsBefore(start, grid, counted.comparableDays, Infinity) : [];
	// Without usual, only the periods a year and one before are read.
	const oldest =
		usualCount === 0 ? previous : (complete.filter((from) => countOf(from).covered).at(-usualCount) ?? '');
	const needed = complete.filter((from) => from >= oldest || from === lastYear);
	const uncovered = needed
		.filter((from) => !countOf(from).covered)
		.map((from) => ({from, to: periodEndIn(grid, from)}));
	if (through && !counted.covered) uncovered.push({from: start, to: through});
	const stored = uncovered.length > 0 ? await findStored(uncovered) : new Set<string>();

	const known = isKnown(counted, stored.has(start));
	const compared = needed.filter((from) => isKnown(countOf(from), stored.has(from)));
	const usual = usualCount === 0 ? [] : compared.filter((from) => from >= oldest).slice(-usualCount);
	const one = (from: string | null) => (from !== null && compared.includes(from) ? [from] : null);
	const periods = known
		? {
				usual: usual.length < MIN_USUAL_PERIODS ? null : usual,
				previous: one(previous),
				lastYear: one(lastYear),
			}
		: NO_COMPARISONS;
	const first = [periods.usual, periods.previous, periods.lastYear].flatMap((starts) => starts ?? []).sort()[0];
	return {
		interval: grid.interval,
		grid,
		start,
		end,
		through: known ? through : null,
		ended: known && through === end && end < asOf,
		periods,
		from: first ?? start,
		known,
	};
}

/**
 * The earlier months the usual pace of `month` averages, oldest first: the newest `USUAL_PACE_MONTHS` complete and known
 * ones, none while there are fewer than `MIN_USUAL_PACE_MONTHS`. `findStored` is asked which of the months no day is
 * covered of store a transaction, and only when the answer can change the result.
 */
export async function usualMonths(
	report: Report,
	month: string,
	findStored: (months: readonly string[]) => Promise<ReadonlySet<string>>,
): Promise<string[]> {
	const start = monthStart(month, report.calendar);
	const {comparableDays} = countMonth(report, month);
	const complete = completePeriodsBefore(start, calendarGrid('month', report.calendar), comparableDays, Infinity).map(
		(first) => first.slice(0, 7),
	);
	const isCovered = (earlier: string) => countMonth(report, earlier).covered;
	const oldest = complete.filter(isCovered).at(-USUAL_PACE_MONTHS) ?? '';
	const needed = complete.filter((earlier) => earlier >= oldest);
	const uncovered = needed.filter((earlier) => !isCovered(earlier));
	return averagedMonths(report, needed, uncovered.length > 0 ? await findStored(uncovered) : new Set());
}

/** The newest `USUAL_PACE_MONTHS` known ones of `months`; none when they are too few to average. */
export function averagedMonths(report: Report, months: readonly string[], stored: ReadonlySet<string>): string[] {
	const known = months.filter((month) => isKnown(countMonth(report, month), stored.has(month)));
	return known.length < MIN_USUAL_PACE_MONTHS ? [] : known.slice(-USUAL_PACE_MONTHS);
}

function countMonth(report: Report, month: string): CountedPeriod {
	return report.count(monthPeriod(month, report.calendar));
}

/** The first and last day of `month` (`YYYY-MM`). */
export function monthPeriod(month: string, calendar: Calendar = CALENDAR_MONTHS): {start: string; end: string} {
	const start = monthStart(month, calendar);
	return {start, end: periodEnd(start, 'month', calendar)};
}

/** Every account, through the newest day any of them covers. */
export function ownerWideReport(coveredDays: readonly DateRange[], asOf: string): Report {
	return {
		bankAccountIds: undefined,
		calendar: CALENDAR_MONTHS,
		lastCoveredDay: coveredDays.at(-1)?.to ?? null,
		coveredDays,
		count({start, end}) {
			const from = start ?? coveredDays.at(0)?.from ?? end;
			const through = countedThrough(from, end, coveredDays);
			const gap = through !== null && hasGap({start: from, end, through, asOf}, coveredDays);
			return {through, covered: through !== null, comparableDays: gap ? [] : coveredDays};
		},
	};
}

/** Through the last day the accounts all cover, leaving aside the ones too far behind. */
export function commonDayReport(
	accounts: readonly AccountCoverage[],
	asOf: string,
	calendar: Calendar = CALENDAR_MONTHS,
): ScopedReport {
	const bankAccountIds = accounts.map(({bankAccountId}) => bankAccountId);
	const oldestInDate = addDays(asOf, -MAX_DAYS_BEHIND);
	const covered = accounts.flatMap(({bankAccountId, ranges}) => {
		const last = ranges.at(-1);
		return last ? [{bankAccountId, coveredFrom: ranges[0].from, coveredThrough: last.to}] : [];
	});
	const inDate = covered.filter(({coveredThrough}) => coveredThrough >= oldestInDate);
	const inDateIds = new Set(inDate.map(({bankAccountId}) => bankAccountId));
	const days = (inDate.length > 0 ? inDate : covered).map(({coveredThrough}) => coveredThrough).sort();
	const lastCoveredDay = (inDate.length > 0 ? days.at(0) : days.at(-1)) ?? null;

	const gaps = accounts.flatMap(({bankAccountId, ranges}) =>
		ranges.slice(1).map((range, index) => ({
			bankAccountId,
			from: addDays(ranges[index].to, 1),
			to: addDays(range.from, -1),
		})),
	);
	const anyCovered = lastCoveredDay
		? mergeRanges(
				accounts.flatMap(({ranges}) => ranges),
				lastCoveredDay,
			)
		: [];
	const coveredDays = withoutGaps(anyCovered, gaps);
	const completeDays = lastCoveredDay ? withoutGaps([{from: anyCovered[0].from, to: lastCoveredDay}], gaps) : [];

	const count = ({start, end}: ReportPeriod) => {
		// Sorts before every day.
		const from = start ?? '';
		const through = lastCoveredDay && lastCoveredDay < end ? lastCoveredDay : end;
		if (!lastCoveredDay || through < from)
			return {through: null, covered: false, comparableDays: completeDays, missingDays: []};
		const missingDays = gaps
			.filter((gap) => gap.from <= through && gap.to >= from)
			.map((gap) => ({
				...gap,
				from: gap.from < from ? from : gap.from,
				to: gap.to > through ? through : gap.to,
			}));
		return {
			through,
			covered: periodCoverage(from, through, anyCovered) !== 'none',
			comparableDays: missingDays.length > 0 ? [] : completeDays,
			missingDays,
		};
	};

	return {
		bankAccountIds,
		calendar,
		lastCoveredDay,
		coveredDays,
		completeDays,
		count,
		describe(period, oldestStart) {
			const {through, missingDays} = count(period);
			const elapsed = period.end < asOf ? period.end : asOf;
			const oldest = oldestStart ?? period.start;
			return {
				bankAccountIds,
				from: period.start,
				through,
				heldBackBy: covered.flatMap(({bankAccountId, coveredThrough}) =>
					coveredThrough === lastCoveredDay && coveredThrough < elapsed
						? [{bankAccountId, coveredThrough}]
						: [],
				),
				outOfDate: accounts
					.filter(({bankAccountId}) => !inDateIds.has(bankAccountId))
					.map(({bankAccountId, ranges}) => ({bankAccountId, coveredThrough: ranges.at(-1)?.to ?? null})),
				newAccounts: covered.flatMap(({bankAccountId, coveredFrom}) =>
					oldest && coveredFrom > oldest && coveredFrom <= period.end ? [{bankAccountId, coveredFrom}] : [],
				),
				missingDays,
			};
		},
	};
}
