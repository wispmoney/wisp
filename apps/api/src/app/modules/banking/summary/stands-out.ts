/**
 * Pure rules for what stands out on Home this period. Every limit is relative to the owner's own figures, never an amount
 * of money. Money is integer cents (`bigint`) throughout.
 */
import {
	BANK_TRANSACTION_UNCATEGORIZED,
	type BankTransactionCategory,
	type BankTransactionCategoryFilterValue,
	type CategoryStandsOut,
	type DateRange,
	STANDS_OUT_LIMIT,
	type StandsOutItem,
} from '@wisp/contracts';

import {addDays} from '../banking.utils';
import type {PriceChangeWithin} from '../recurring/recurring-changes';
import type {PriceRun} from '../recurring/recurring-series-detection';
import {averageCents, formatCents, parseCents} from './bank-transaction-summary';
import {type PeriodGrid, type PeriodStart, dayOfPeriod, periodEndIn, periodLength} from './calendar';

/** With fewer complete periods than this, no category is compared. */
const MIN_COMPARED_PERIODS = 3;
const MAX_ABOVE = 2;
const MAX_BELOW = 1;
/** Above: over the highest compared period by more than this, ... */
const ABOVE_HIGHEST_PERCENT = 10n;
/** ... over their average by at least this, ... */
const ABOVE_AVERAGE_PERCENT = 25n;
/** ... and by at least this share of the usual period's spending. */
const ABOVE_PERIOD_PERCENT = 2n;
/**
 * Below: no claim before this day of a month, while a usual purchase may simply still come. Other periods wait the
 * same share of their days.
 */
const BELOW_FROM_DAY = 20;
const BELOW_FROM_MONTH_DAYS = 30;
/** Below: under the lowest compared period by more than this, ... */
const BELOW_LOWEST_PERCENT = 10n;
/** ... at most this share of the average, ... */
const BELOW_AVERAGE_PERCENT = 50n;
/** ... and only for a category whose average is at least this share of the usual period's spending. */
const BELOW_PERIOD_PERCENT = 4n;
/** How long a price rise and a new recurring payment stand out. */
const PRICE_RISE_DAYS = 45;
const NEW_SERIES_DAYS = 60;

const NO_CATEGORY = new Set<BankTransactionCategoryFilterValue>(['REFUND', BANK_TRANSACTION_UNCATEGORIZED]);

/** One day's spending of one category on one account. */
export type CategoryDaySpending = {
	periodStart: PeriodStart;
	day: number;
	category: BankTransactionCategoryFilterValue;
	bankAccountId: string;
	/** Whether a recurring bill claims it. */
	recurring: boolean;
	cents: bigint;
};

export type CategoryComparison = {
	grid: PeriodGrid;
	start: string;
	lastCoveredDay: string | null;
	usualStarts: readonly PeriodStart[];
	/** The days each account's data covers. */
	accounts: ReadonlyMap<string, readonly DateRange[]>;
	spending: readonly CategoryDaySpending[];
};

/**
 * The categories far above or below the same days of the owner's own earlier periods, largest gap first. Recurring
 * payments are left out, so a bill a few days early or late makes no line. Uncategorized spending could belong to any
 * category: a claim has to hold with it counted in, so periods the AI has not reached yet don't look low.
 */
export function findCategoriesStandingOut({
	grid,
	start,
	lastCoveredDay,
	usualStarts,
	accounts,
	spending,
}: CategoryComparison): CategoryStandsOut[] {
	const end = periodEndIn(grid, start);
	const length = periodLength(grid, start);
	const throughDay =
		lastCoveredDay && lastCoveredDay >= start ? dayOfPeriod(start, lastCoveredDay < end ? lastCoveredDay : end) : 0;
	if (usualStarts.length < MIN_COMPARED_PERIODS || throughDay === 0) return [];
	const belowFromDay =
		grid.interval === 'month' ? BELOW_FROM_DAY : Math.ceil((length * BELOW_FROM_DAY) / BELOW_FROM_MONTH_DAYS);
	const usualTotal = averageCents(
		usualStarts.map((earlier) =>
			sum(spending.filter((row) => row.periodStart === earlier).map(({cents}) => cents)),
		),
	);
	const byCategory = new Map<BankTransactionCategoryFilterValue, CategoryDaySpending[]>();
	for (const row of spending) {
		if (row.recurring) continue;
		const rows = byCategory.get(row.category);
		if (rows) rows.push(row);
		else byCategory.set(row.category, [row]);
	}
	const unplaced = byCategory.get(BANK_TRANSACTION_UNCATEGORIZED) ?? [];

	const found: Array<{item: CategoryStandsOut; gap: bigint}> = [];
	for (const [category, rows] of byCategory) {
		if (NO_CATEGORY.has(category)) continue;
		const item = (kind: CategoryStandsOut['kind'], day: number): CategoryStandsOut => ({
			kind,
			category: category as BankTransactionCategory,
			spending: formatCents(spentBy(rows, start, day)),
			usual: formatCents(averageCents(usualStarts.map((earlier) => spentBy(rows, earlier, day)))),
			through: addDays(start, day - 1),
		});

		const spent = spentBy(rows, start, throughDay);
		const atMost = usualStarts.map(
			(earlier) => spentBy(rows, earlier, throughDay) + spentBy(unplaced, earlier, throughDay),
		);
		if (isAbove(spent, atMost, usualTotal)) {
			const usual = averageCents(usualStarts.map((earlier) => spentBy(rows, earlier, throughDay)));
			found.push({item: item('CATEGORY_ABOVE', throughDay), gap: spent - usual});
			continue;
		}

		// An account this category is usually paid from may be behind the others: compare up to the day it has reached.
		const payers = new Set(
			rows.filter((row) => usualStarts.includes(row.periodStart)).map(({bankAccountId}) => bankAccountId),
		);
		const day = Math.min(
			throughDay,
			...[...payers].map((id) => coveredDaysFromStart({grid, start}, accounts.get(id) ?? [])),
		);
		if (day < belowFromDay) continue;
		const earlier = usualStarts.map((compared) => spentBy(rows, compared, day));
		const seen = spentBy(rows, start, day);
		if (isBelow(seen + spentBy(unplaced, start, day), earlier, usualTotal))
			found.push({item: item('CATEGORY_BELOW', day), gap: averageCents(earlier) - seen});
	}
	return found
		.sort((a, b) => {
			if (a.gap !== b.gap) return a.gap > b.gap ? -1 : 1;
			return a.item.category < b.item.category ? -1 : 1;
		})
		.map(({item}) => item);
}

function isAbove(spent: bigint, earlier: readonly bigint[], usualTotal: bigint): boolean {
	const average = averageCents(earlier);
	const highest = earlier.reduce((max, value) => (value > max ? value : max));
	return (
		spent * 100n > highest * (100n + ABOVE_HIGHEST_PERCENT) &&
		spent * 100n >= average * (100n + ABOVE_AVERAGE_PERCENT) &&
		(spent - average) * 100n >= usualTotal * ABOVE_PERIOD_PERCENT
	);
}

function isBelow(spent: bigint, earlier: readonly bigint[], usualTotal: bigint): boolean {
	const average = averageCents(earlier);
	const lowest = earlier.reduce((min, value) => (value < min ? value : min));
	return (
		spent * 100n < lowest * (100n - BELOW_LOWEST_PERCENT) &&
		spent * 100n <= average * BELOW_AVERAGE_PERCENT &&
		average * 100n >= usualTotal * BELOW_PERIOD_PERCENT
	);
}

function coveredDaysFromStart({grid, start}: {grid: PeriodGrid; start: string}, ranges: readonly DateRange[]): number {
	const range = ranges.find(({from, to}) => from <= start && start <= to);
	if (!range) return 0;
	return range.to < grid.next(start) ? dayOfPeriod(start, range.to) : periodLength(grid, start);
}

/** How far the price on `asOf` is above the lowest one before it, counting only prices of the last `PRICE_RISE_DAYS`. */
export function recentPriceRise(history: readonly PriceRun[], asOf: string): PriceChangeWithin | null {
	const runs = history.filter((run) => run.from <= asOf);
	const from = addDays(asOf, -PRICE_RISE_DAYS);
	const first = runs.findIndex((run, index) => index > 0 && run.from >= from);
	if (first < 0) return null;
	const earlier = runs.slice(first - 1, -1).map(({amount}) => parseCents(amount));
	const {firstAmount: amount, from: since} = runs[runs.length - 1];
	const rise = parseCents(amount) - earlier.reduce((min, price) => (price < min ? price : min));
	return rise > 0n ? {priceChange: {amount: formatCents(rise), since}, amount} : null;
}

export function isFirstPaidRecently(firstDate: string, asOf: string): boolean {
	return firstDate >= addDays(asOf, -NEW_SERIES_DAYS) && firstDate <= asOf;
}

/** The lines to show, most telling kind first. */
export function pickStandsOut({
	categories,
	priceRises,
	newSeries,
	oneOffs,
}: {
	categories: readonly CategoryStandsOut[];
	priceRises: readonly StandsOutItem[];
	newSeries: readonly StandsOutItem[];
	oneOffs: readonly StandsOutItem[];
}): StandsOutItem[] {
	return [
		...categories.filter(({kind}) => kind === 'CATEGORY_ABOVE').slice(0, MAX_ABOVE),
		...priceRises,
		...newSeries,
		...categories.filter(({kind}) => kind === 'CATEGORY_BELOW').slice(0, MAX_BELOW),
		...oneOffs,
	].slice(0, STANDS_OUT_LIMIT);
}

const sum = (values: readonly bigint[]) => values.reduce((total, value) => total + value, 0n);

const spentBy = (rows: readonly CategoryDaySpending[], periodStart: PeriodStart, day: number) =>
	sum(rows.filter((row) => row.periodStart === periodStart && row.day <= day).map(({cents}) => cents));
