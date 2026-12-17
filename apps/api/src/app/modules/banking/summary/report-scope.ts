/**
 * Which accounts and days a report counts, and which earlier days it may be compared with. Every report asks one
 * `Report` for them, so a total, its chart and its transactions stop at the same day.
 */
import {type DateRange, MAX_DAYS_BEHIND, type ReportScope} from '@wisp/contracts';

import {addDays} from '../banking.utils';
import {mergeRanges, withoutGaps} from './date-ranges';
import {countedThrough, hasGap, periodCoverage} from './spending-comparison';

export type AccountCoverage = {bankAccountId: string; ranges: readonly DateRange[]};
/** Both ends included; a null start reaches back to the first transaction. */
export type ReportPeriod = {start: string | null; end: string};
export type CountedPeriod = {
	/** The last day counted; null when counting stops before the period. */
	through: string | null;
	/** Whether any day of it up to then is covered. Without one, a period that stores nothing is unknown, not zero. */
	covered: boolean;
	/** The covered days earlier periods are compared on, for `completePeriodsBefore`; none when nothing may be. */
	comparableDays: readonly DateRange[];
};

export type Report = {
	/** Undefined for all of the owner's. */
	bankAccountIds: readonly string[] | undefined;
	/** The last day any period counts; null without data. */
	lastCoveredDay: string | null;
	/** The days up to it the data covers. */
	coveredDays: readonly DateRange[];
	count(period: ReportPeriod): CountedPeriod;
};

export type ScopedReport = Report & {
	bankAccountIds: readonly string[];
	/** `oldestStart` is the first day of the oldest period it compares with. */
	describe(period: ReportPeriod, oldestStart?: string): ReportScope;
};

/** Every account, through the newest day any of them covers. */
export function ownerWideReport(coveredDays: readonly DateRange[], asOf: string): Report {
	return {
		bankAccountIds: undefined,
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
export function commonDayReport(accounts: readonly AccountCoverage[], asOf: string): ScopedReport {
	const bankAccountIds = accounts.map(({bankAccountId}) => bankAccountId);
	const oldestInDate = addDays(asOf, -MAX_DAYS_BEHIND);
	const covered = accounts.flatMap(({bankAccountId, ranges}) => {
		const last = ranges.at(-1);
		return last ? [{bankAccountId, coveredFrom: ranges[0].from, coveredThrough: last.to}] : [];
	});
	const inDate = covered.filter(({coveredThrough}) => coveredThrough >= oldestInDate);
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

	const count = ({start, end}: ReportPeriod) => {
		// Sorts before every day.
		const from = start ?? '';
		const through = lastCoveredDay && lastCoveredDay < end ? lastCoveredDay : end;
		if (!lastCoveredDay || through < from)
			return {through: null, covered: false, comparableDays: coveredDays, missingDays: []};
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
			comparableDays: missingDays.length > 0 ? [] : coveredDays,
			missingDays,
		};
	};

	return {
		bankAccountIds,
		lastCoveredDay,
		coveredDays,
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
				outOfDate: accounts.flatMap(({bankAccountId, ranges}) => {
					const coveredThrough = ranges.at(-1)?.to ?? null;
					return coveredThrough && coveredThrough >= oldestInDate ? [] : [{bankAccountId, coveredThrough}];
				}),
				newAccounts: covered.flatMap(({bankAccountId, coveredFrom}) =>
					oldest && coveredFrom > oldest && coveredFrom <= period.end ? [{bankAccountId, coveredFrom}] : [],
				),
				missingDays,
			};
		},
	};
}
