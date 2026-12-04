import {MatchExistingRow, matchDay, matchTransactions} from '@modules/banking/bank-transaction-matcher';

import {amountScale, formatUnits, parseDecimal} from './parsers/decimal';
import {NormalizedRow, NormalizedStatement, StatementBalance, StatementFormat} from './parsers/parse-result';

/**
 * Where one statement does not open at the balance the statement before it closed at: entries between them are
 * missing. `amount` is what they add up to (the opening minus the earlier closing), a signed decimal string.
 */
export type StatementGap = {from: string; to: string; amount: string};

export type RepeatedRows = {reference: number; balance: number; date: number};

export type JoinedStatements = {
	rows: NormalizedRow[];
	newestFirst: NormalizedRow[];
	repeated: RepeatedRows;
	gaps: StatementGap[];
	/**
	 * The newest closing balance the statements state, dated the later of its own day and its statement's last
	 * booking day: a statement's closing balance includes every entry of it.
	 */
	closingBalance: StatementBalance | null;
};

/**
 * As if each statement had been dropped after the ones before it. A statement that opens at the previous one's closing
 * balance follows on from it and is taken whole, even where its first day is the other's last. Rows of other days, and
 * look-alikes within one statement, are always kept.
 */
export function joinStatements(statements: readonly NormalizedStatement[]): JoinedStatements {
	const rows: NormalizedRow[] = [];
	// Each statement's rows newest first; statements come oldest first, so the later ones go in front.
	const newestFirstByStatement: NormalizedRow[][] = [];
	const repeated: RepeatedRows = {reference: 0, balance: 0, date: 0};
	const gaps: StatementGap[] = [];
	let closingBalance: StatementBalance | null = null;
	let previous: NormalizedStatement | null = null;

	for (const statement of statements) {
		const followsOn =
			previous?.closingBalance != null &&
			statement.openingBalance !== null &&
			sameAmount(previous.closingBalance.amount, statement.openingBalance.amount);

		const kept = followsOn ? statement.rows : withoutRepeated(statement.rows, rows, repeated);
		rows.push(...kept);
		const oldestFirst = listsOldestFirst(statement.rows, OLDEST_FIRST_FORMATS.has(statement.format));
		newestFirstByStatement.unshift(oldestFirst ? [...kept].reverse() : kept);

		// A statement that repeats rows of an earlier one overlaps it, so it cannot open where the previous one closed.
		const overlaps = kept.length < statement.rows.length;
		if (previous?.closingBalance && statement.openingBalance && !followsOn && !overlaps) {
			const from = previous.closingBalance.date;
			gaps.push({
				from,
				to: statement.openingBalance.date > from ? statement.openingBalance.date : from,
				amount: difference(statement.openingBalance.amount, previous.closingBalance.amount),
			});
		}

		if (statement.closingBalance) {
			const last = lastDay(statement.rows);
			const date = last && last > statement.closingBalance.date ? last : statement.closingBalance.date;
			if (!closingBalance || date >= closingBalance.date) {
				closingBalance = {date, amount: statement.closingBalance.amount};
			}
		}
		previous = statement;
	}
	return {rows, newestFirst: newestFirstByStatement.flat(), repeated, gaps, closingBalance};
}

/**
 * Formats whose statements usually list their rows oldest first. This decides only a statement whose dates and
 * balances leave its order open: Revolut's exports and ABN AMRO's TXT export list oldest first, and MT940 statement
 * lines nearly always run from the opening to the closing balance. CAMT, OFX and bank CSV files come in either order.
 */
export const OLDEST_FIRST_FORMATS: ReadonlySet<StatementFormat> = new Set([
	'revolutCsv',
	'revolutXlsx',
	'mt940',
	'abnAmroTxt',
]);

/**
 * Whether a statement lists its rows oldest first. Its dates decide when they rise more often than they fall between
 * neighbouring rows, or the other way round. When they don't (one day, or as many rises as falls), the balances after
 * neighbouring rows decide, by which of the two each row's amount leads to. Otherwise the order the format is known to
 * list in stands (`formatListsOldestFirst`), and else the file's: banks list newest first.
 */
export function listsOldestFirst(rows: readonly NormalizedRow[], formatListsOldestFirst = false): boolean {
	const neighbours = rows.slice(1).map((later, index) => [rows[index], later] as const);
	const byDates = sum(
		neighbours.map(([earlier, later]) => {
			const [from, to] = [matchDay(earlier), matchDay(later)];
			if (!from || !to || from === to) return 0;
			return from < to ? 1 : -1;
		}),
	);
	if (byDates !== 0) return byDates > 0;
	const byBalances = sum(neighbours.map(([earlier, later]) => balanceDirection(earlier, later)));
	return byBalances !== 0 ? byBalances > 0 : formatListsOldestFirst;
}

function balanceDirection(earlier: NormalizedRow, later: NormalizedRow): number {
	if (earlier.balanceAfter === null || later.balanceAfter === null) return 0;
	const [before, after] = [units(earlier.balanceAfter), units(later.balanceAfter)];
	// Rows whose amounts cancel out (a payment and its refund, two zero rows) fit either way and tell nothing.
	const forward = before + units(later.amount) === after;
	const backward = after + units(earlier.amount) === before;
	if (forward === backward) return 0;
	return forward ? 1 : -1;
}

function units(amount: string): bigint {
	return parseDecimal(amount, '.')!.units;
}

function sum(values: readonly number[]): number {
	return values.reduce((total, value) => total + value, 0);
}

/**
 * The days of each gap bank sync does not cover (`from` to `through`, inclusive), as one gap per uncovered stretch
 * with the gap's whole amount: on a covered day sync has every transaction, so nothing is missing there. Without
 * coverage every gap stays whole.
 */
export function gapsOutsideCoverage(
	gaps: readonly StatementGap[],
	coverage: {from: string; through: string} | null,
): StatementGap[] {
	if (!coverage) return [...gaps];
	return gaps.flatMap((gap) => {
		const parts: StatementGap[] = [];
		if (gap.from < coverage.from) parts.push({...gap, to: earlier(gap.to, addDays(coverage.from, -1))});
		if (gap.to > coverage.through) parts.push({...gap, from: later(gap.from, addDays(coverage.through, 1))});
		return parts;
	});
}

function addDays(day: string, days: number): string {
	return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function earlier(left: string, right: string): string {
	return left < right ? left : right;
}

function later(left: string, right: string): string {
	return left > right ? left : right;
}

function withoutRepeated(
	incoming: readonly NormalizedRow[],
	earlier: readonly NormalizedRow[],
	repeated: RepeatedRows,
): NormalizedRow[] {
	const dropped = new Set<number>();
	const byDay = new Map<string, number[]>();
	for (const [index, row] of incoming.entries()) {
		const day = matchDay(row);
		if (day) byDay.set(day, [...(byDay.get(day) ?? []), index]);
	}
	for (const [day, indexes] of byDay) {
		const existing: MatchExistingRow[] = earlier.flatMap((row, position) =>
			matchDay(row) === day ? [{...toMatchRow(row), id: String(position), createdAt: new Date(position)}] : [],
		);
		if (existing.length === 0) continue;
		// One day at a time, so a row never matches an earlier statement's row of another day.
		const outcomes = matchTransactions(
			indexes.map((index) => toMatchRow(incoming[index])),
			existing,
		);
		for (const [position, outcome] of outcomes.entries()) {
			if (outcome.kind !== 'matched') continue;
			dropped.add(indexes[position]);
			if (outcome.step === 'reference') repeated.reference += 1;
			else if (outcome.step === 'balance') repeated.balance += 1;
			else repeated.date += 1;
		}
	}
	return incoming.filter((_row, index) => !dropped.has(index));
}

function toMatchRow(row: NormalizedRow) {
	return {
		amount: row.amount,
		currency: row.currency,
		bookingDate: row.bookingDate,
		valueDate: row.valueDate,
		balanceAfter: row.balanceAfter,
		reference: row.bankReference,
	};
}

function lastDay(rows: readonly NormalizedRow[]): string | null {
	return rows.reduce<string | null>((last, row) => {
		const day = matchDay(row);
		return day && (!last || day > last) ? day : last;
	}, null);
}

function sameAmount(left: string, right: string): boolean {
	return parseDecimal(left, '.')!.units === parseDecimal(right, '.')!.units;
}

function difference(left: string, right: string): string {
	const [one, other] = [parseDecimal(left, '.')!, parseDecimal(right, '.')!];
	return formatUnits(one.units - other.units, amountScale(one, other));
}
