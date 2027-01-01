import {MAX_RANGE_PERIODS, type ScopedBankTransactionsResponse} from '@wisp/contracts';

type Answer = (path: string) => Promise<unknown>;

const COMMON_COVERED_DAY = {'scope[countThrough]': 'commonCoveredDay'};
const LONGEST_HISTORY_YEARS = Math.min(MAX_RANGE_PERIODS.year, Math.floor(MAX_RANGE_PERIODS.month / 12));

const withQuery = (path: string, query: Record<string, string>) => `${path}?${new URLSearchParams(query).toString()}`;

function firstOfMonth(day: string, monthsLater = 0): string {
	const date = new Date(`${day.slice(0, 7)}-01T00:00:00.000Z`);
	date.setUTCMonth(date.getUTCMonth() + monthsLater);
	return date.toISOString().slice(0, 10);
}

function lastOfMonth(day: string): string {
	const date = new Date(`${firstOfMonth(day, 1)}T00:00:00.000Z`);
	date.setUTCDate(0);
	return date.toISOString().slice(0, 10);
}

const page = (size: number) => ({'pagination[pageIndex]': '0', 'pagination[pageSize]': String(size)});

// apps/api/docs/demo-accounts.md, "The public site's answers": these are the reads the web app's five screens send, character for character.
export async function readExampleScreens(day: string, answer: Answer): Promise<void> {
	const month = firstOfMonth(day);
	const thisMonth = {'scope[interval]': 'month', 'scope[period]': month};
	const newest = withQuery('/bank-transactions', {'sort[by]': 'date', 'sort[order]': 'DESC', ...page(50)});

	for (const path of [
		'/accounts/me',
		'/bank-connections',
		'/reporting-currency',
		'/closed-tasks',
		'/bank-transactions/review-counts',
		'/bank-imports',
		'/import-reminders',
		'/tags',
		'/bank-transactions/totals',
		'/bank-connections/join-candidates',
		withQuery('/bank-connections/coverage', {asOf: day}),
		withQuery('/recurring-series', {asOf: day}),
		withQuery('/bank-transactions', {
			'filter[date][from]': month,
			'filter[date][to]': lastOfMonth(day),
			...page(20),
		}),
		withQuery('/bank-transactions/spending-pace', {asOf: day, ...COMMON_COVERED_DAY}),
		withQuery('/bank-transactions/spending-pace', {asOf: day, ...COMMON_COVERED_DAY, ...thisMonth}),
		withQuery('/bank-transactions/stands-out', {asOf: day, ...COMMON_COVERED_DAY}),
		withQuery('/bank-transactions/period-spending', {asOf: day, ...COMMON_COVERED_DAY, ...thisMonth}),
		withQuery('/bank-transactions/cash-flow', {
			interval: 'month',
			from: `${Number(day.slice(0, 4)) - LONGEST_HISTORY_YEARS + 1}-01-01`,
			to: day,
			asOf: day,
		}),
		withQuery('/bank-transactions/balance-trend', {
			asOf: day,
			interval: 'month',
			from: firstOfMonth(day, -11),
			to: day,
			afterCoveredDays: 'carryOn',
			...COMMON_COVERED_DAY,
		}),
	])
		await answer(path);

	const {transactions} = (await answer(newest)) as ScopedBankTransactionsResponse;
	await answer(
		withQuery('/bank-transactions/day-totals', {
			'filter[date][from]': transactions.at(-1)!.date!,
			'filter[date][to]': day,
		}),
	);
}
