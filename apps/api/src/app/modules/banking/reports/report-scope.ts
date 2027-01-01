import {
	type CashFlowInterval,
	type DateRange,
	MAX_DAYS_BEHIND,
	MIN_USUAL_PERIODS,
	type ReportScope,
} from '@wisp/contracts';

import {addDays} from '@core/time/days';

import {periodEnd} from './bank-transaction-summary';
import {CALENDAR_MONTHS, type Calendar, type PeriodGrid, monthStart, periodEndIn} from './calendar';
import {mergeRanges, withoutGaps} from './date-ranges';
import {
	type ComparedPeriod,
	NO_COMPARISONS,
	baselineCounts,
	completePeriodsBefore,
	coversWholePeriod,
	earliestStart,
	lastYearStart,
	periodCoverage,
	previousPeriodStart,
	usualPeriods,
} from './spending-comparison';

export type AccountCoverage = {bankAccountId: string; ranges: readonly DateRange[]};
type ReportPeriod = {start: string | null; end: string};
type CountedPeriod = {
	through: string | null;
	covered: boolean;
	comparableDays: readonly DateRange[];
};

export type Report = {
	bankAccountIds: readonly string[] | undefined;
	calendar: Calendar;
	lastCoveredDay: string | null;
	coveredDays: readonly DateRange[];
	missingDays: ReadonlyArray<DateRange & {bankAccountId: string}>;
	count(period: ReportPeriod): CountedPeriod;
};

export type ScopedReport = Report & {
	bankAccountIds: readonly string[];
	allOutOfDate: boolean;
	covered: readonly {bankAccountId: string; coveredThrough: string}[];
	completeDays: readonly DateRange[];
	describe(period: ReportPeriod, oldestStart?: string, firstDays?: ReadonlyMap<string, string>): ReportScope;
};

export function isKnown({through, covered}: CountedPeriod, stored: boolean): boolean {
	return through !== null && (covered || stored);
}

export function countWindow(
	report: ScopedReport,
	{start, end, from = start}: ReportPeriod & {start: string; from?: string},
	{interval, asOf}: {interval: CashFlowInterval; asOf: string},
	stored: boolean,
): {end: string; complete: boolean; known: boolean} {
	const counted = report.count({start: from, end});
	if (!isKnown(counted, stored) || !counted.through) return {end, complete: false, known: false};
	const {through} = counted;
	const complete =
		from === start &&
		through === periodEnd(start, interval, report.calendar) &&
		through < asOf &&
		periodCoverage(start, through, report.completeDays) === 'whole';
	return {end: through, complete, known: true};
}

type FindStoredPeriods = (periods: readonly DateRange[]) => Promise<ReadonlySet<string>>;

export async function compareReportPeriod(
	report: Report,
	{grid, period, asOf}: {grid: PeriodGrid; period: string; asOf: string},
	findStored: FindStoredPeriods,
): Promise<ComparedPeriod> {
	const start = grid.startOf(period);
	const end = periodEndIn(grid, start);
	const counted = report.count({start, end});
	const {through} = counted;
	const isCovered = (from: string) => countPeriod(report, grid, from).covered;
	const usualCount = usualPeriods(grid.interval);
	const lastYear = lastYearStart(start, grid);
	const previous = previousPeriodStart(start, grid);
	const complete = through
		? completePeriodsBefore(start, grid, counted.comparableDays, usualCount === 0 ? 1 : Infinity)
		: [];
	const oldest = usualCount === 0 ? previous : (complete.filter(isCovered).at(-usualCount) ?? '');
	const needed = complete.filter((from) => from >= oldest || from === lastYear);
	const uncovered = needed.filter((from) => !isCovered(from)).map((from) => ({from, to: periodEndIn(grid, from)}));
	if (through && !counted.covered) uncovered.push({from: start, to: through});
	const stored = uncovered.length > 0 ? await findStored(uncovered) : new Set<string>();

	const known = isKnown(counted, stored.has(start));
	const compared = needed.filter((from) => isKnown(countPeriod(report, grid, from), stored.has(from)));
	const usual = usualCount === 0 ? [] : compared.filter((from) => from >= oldest).slice(-usualCount);
	const one = (from: string | null) => (from !== null && compared.includes(from) ? [from] : null);
	const periods = known
		? {
				usual: usual.length < MIN_USUAL_PERIODS ? null : usual,
				previous: one(previous),
				lastYear: one(lastYear),
			}
		: NO_COMPARISONS;
	return {
		interval: grid.interval,
		grid,
		start,
		end,
		through: known ? through : null,
		ended: known && through === end && end < asOf,
		periods,
		from: earliestStart(start, periods),
	};
}

export async function lastCountedDay(
	report: Report,
	period: {start: string; end: string},
	findStored: FindStoredPeriods,
): Promise<string | null> {
	const counted = report.count(period);
	const {through, covered} = counted;
	const stored = through && !covered ? await findStored([{from: period.start, to: through}]) : new Set<string>();
	return isKnown(counted, stored.has(period.start)) ? through : null;
}

export async function usualPeriodStarts(
	report: Report,
	grid: PeriodGrid,
	start: string,
	findStored: FindStoredPeriods,
): Promise<string[]> {
	const {comparableDays} = countPeriod(report, grid, start);
	const previous = previousPeriodStart(start, grid);
	const limit = grid.interval === 'custom' ? 1 : Infinity;
	const complete = completePeriodsBefore(start, grid, comparableDays, limit).filter(
		(earlier) => grid.interval !== 'custom' || earlier === previous,
	);
	const isCovered = (earlier: string) => countPeriod(report, grid, earlier).covered;
	const oldest = complete.filter(isCovered).at(-baselineCounts(grid.interval).most) ?? '';
	const needed = complete.filter((earlier) => earlier >= oldest);
	const uncovered = needed
		.filter((earlier) => !isCovered(earlier))
		.map((from) => ({from, to: periodEndIn(grid, from)}));
	return averagedPeriods(report, grid, needed, uncovered.length > 0 ? await findStored(uncovered) : new Set());
}

export type ComparedStarts = {previous: string | null; lastYear: string | null};

export async function comparedPeriodStarts(
	report: Report,
	grid: PeriodGrid,
	start: string,
	findStored: FindStoredPeriods,
): Promise<ComparedStarts> {
	const {comparableDays} = countPeriod(report, grid, start);
	const complete = (earlier: string | null) =>
		earlier !== null && coversWholePeriod(grid, earlier, comparableDays) ? earlier : null;
	const starts = {
		previous: complete(previousPeriodStart(start, grid)),
		lastYear: complete(lastYearStart(start, grid)),
	};
	const uncovered = [starts.previous, starts.lastYear]
		.filter((earlier): earlier is string => earlier !== null && !countPeriod(report, grid, earlier).covered)
		.map((from) => ({from, to: periodEndIn(grid, from)}));
	return knownComparedStarts(report, grid, starts, uncovered.length > 0 ? await findStored(uncovered) : new Set());
}

function knownComparedStarts(
	report: Report,
	grid: PeriodGrid,
	starts: ComparedStarts,
	stored: ReadonlySet<string>,
): ComparedStarts {
	const known = (earlier: string | null) =>
		earlier !== null && isKnown(countPeriod(report, grid, earlier), stored.has(earlier)) ? earlier : null;
	return {previous: known(starts.previous), lastYear: known(starts.lastYear)};
}

function averagedPeriods(
	report: Report,
	grid: PeriodGrid,
	starts: readonly string[],
	stored: ReadonlySet<string>,
): string[] {
	const known = starts.filter((start) => isKnown(countPeriod(report, grid, start), stored.has(start)));
	const {most, least} = baselineCounts(grid.interval);
	return known.length < least ? [] : known.slice(-most);
}

function countPeriod(report: Report, grid: PeriodGrid, start: string): CountedPeriod {
	return report.count({start, end: periodEndIn(grid, start)});
}

export function monthPeriod(month: string, calendar: Calendar = CALENDAR_MONTHS): {start: string; end: string} {
	const start = monthStart(month, calendar);
	return {start, end: periodEnd(start, 'month', calendar)};
}

function lastCoveredDayIn({start, end}: {start: string; end: string}, lastCoveredDay: string | null): string | null {
	if (!lastCoveredDay) return null;
	const through = lastCoveredDay < end ? lastCoveredDay : end;
	return through < start ? null : through;
}

const BEFORE_EVERY_DATE = '';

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
	const lastCoveredDay = (inDate.length > 0 ? days[0] : days.at(-1)) ?? null;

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
		const from = start ?? BEFORE_EVERY_DATE;
		const through = lastCoveredDayIn({start: from, end}, lastCoveredDay);
		if (!through) return {through: null, covered: false, comparableDays: completeDays, missingDays: []};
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
		covered,
		allOutOfDate: inDate.length === 0,
		coveredDays,
		completeDays,
		missingDays: gaps,
		count,
		describe(period, oldestStart, firstDays) {
			const {through, missingDays} = count(period);
			const elapsed = period.end < asOf ? period.end : asOf;
			const oldest = oldestStart ?? period.start;
			const lastDay = through ?? lastCoveredDay ?? BEFORE_EVERY_DATE;
			const starts = covered.map(({bankAccountId, coveredFrom}) => ({
				bankAccountId,
				coveredFrom: firstDays?.get(bankAccountId) ?? coveredFrom,
			}));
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
				newAccounts: starts.filter(
					({coveredFrom}) => oldest !== null && coveredFrom > oldest && coveredFrom <= lastDay,
				),
				laterAccounts: starts.filter(({coveredFrom}) => coveredFrom > lastDay),
				missingDays,
			};
		},
	};
}
