import {EXAMPLE_READS} from './example-reads.js';
import type {BankTransactionsResponse} from './transactions.js';

/**
 * `GET /example-answers` gives the public site what the API answers the example account on `day`: the whole JSON of each
 * read by its path and query, and the merchant logos those answers name as `data:` addresses by their path. Until the
 * first ones are prepared it answers 503 without a body.
 */
export type ExampleAnswers = {
	day: string;
	reads: Record<string, unknown>;
	logos: Record<string, string>;
};

type ListedDays = {newestListed: string; oldestListed: string};

const dayAt = (year: number, month: number, day: number): string =>
	new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);

/** Whether a read is a page of Transactions' list, the only list asked for in an order. */
export const isTransactionsList = (read: string): boolean => read.startsWith('/bank-transactions?sort');

/** The days between which Transactions' list runs, which a later read names, or null while that list has no answer. */
export function listedDaysOf(reads: ExampleAnswers['reads']): ListedDays | null {
	const list = Object.keys(reads).find(isTransactionsList);
	if (!list) return null;
	const {transactions} = reads[list] as BankTransactionsResponse;
	const [oldestListed, ...later] = transactions.flatMap(({date}) => date ?? []).sort();
	return oldestListed ? {oldestListed, newestListed: later.pop() ?? oldestListed} : null;
}

/** The `reads` as the screens send them on `day`, without those that name a listed day while there are none. */
export function exampleReads(
	day: string,
	listed: ListedDays | null,
	reads: readonly string[] = EXAMPLE_READS,
): string[] {
	const year = Number(day.slice(0, 4));
	const month = Number(day.slice(5, 7));
	const named = (name: string, earlier: number): string | undefined =>
		({
			day,
			monthStart: dayAt(year, month - earlier, 1),
			monthEnd: dayAt(year, month + 1, 0),
			yearStart: dayAt(year - earlier, 1, 1),
			...listed,
		})[name];
	return reads
		.filter((read) => listed || !read.includes('Listed}'))
		.map((read) =>
			read.replace(/\{(\w+)(?:-(\d+))?\}/g, (_, name: string, earlier = '0') => named(name, Number(earlier))!),
		);
}
