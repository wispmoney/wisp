import {matchDay, matchTransactions} from '@modules/banking/bank-transaction-matcher';
import {addDays} from '@modules/banking/banking.utils';

import {amountScale, formatUnits, parseDecimal} from './parsers/decimal';
import {NormalizedRow, NormalizedStatement, StatementBalance, StatementFormat} from './parsers/parse-result';

export type StatementGap = {from: string; to: string; amount: string};

export type RepeatedRows = {reference: number; balance: number; date: number};

export type JoinedStatements = {
	rows: NormalizedRow[];
	newestFirst: NormalizedRow[];
	repeated: RepeatedRows;
	gaps: StatementGap[];
	closingBalance: StatementBalance | null;
};

export function joinStatements(statements: readonly NormalizedStatement[]): JoinedStatements {
	const rows: NormalizedRow[] = [];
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

// apps/api/docs/file-import-formats.md, "Statement file formats": rows of these formats are read oldest first.
const OLDEST_FIRST_FORMATS: ReadonlySet<StatementFormat> = new Set([
	'revolutCsv',
	'revolutXlsx',
	'mt940',
	'abnAmroTxt',
]);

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
	const byDay = groupByDay(incoming.map((row, index) => [row, index] as const));
	const earlierByDay = groupByDay(
		earlier.map(
			(row, position) =>
				[row, {...toMatchRow(row), id: String(position), createdAt: new Date(position)}] as const,
		),
	);
	for (const [day, indexes] of byDay) {
		const existing = earlierByDay.get(day);
		if (!existing) continue;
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

function groupByDay<T>(entries: readonly (readonly [NormalizedRow, T])[]): Map<string, T[]> {
	const byDay = new Map<string, T[]>();
	for (const [row, value] of entries) {
		const day = matchDay(row);
		if (!day) continue;
		const values = byDay.get(day);
		if (values) values.push(value);
		else byDay.set(day, [value]);
	}
	return byDay;
}

export function toMatchRow(row: NormalizedRow) {
	return {
		text: matchText(row.counterpartyName, row.description),
		amount: row.amount,
		currency: row.currency,
		bookingDate: row.bookingDate,
		valueDate: row.valueDate,
		balanceAfter: row.balanceAfter,
		reference: row.bankReference,
	};
}

export function matchText(counterpartyName: string | null, description: string | null): string | null {
	return [counterpartyName, description].filter(Boolean).join(' ') || null;
}

function lastDay(rows: readonly NormalizedRow[]): string | null {
	return rows.reduce<string | null>((last, row) => {
		const day = matchDay(row);
		return day && (!last || day > last) ? day : last;
	}, null);
}

function sameAmount(left: string, right: string): boolean {
	return units(left) === units(right);
}

function difference(left: string, right: string): string {
	const [one, other] = [parseDecimal(left, '.')!, parseDecimal(right, '.')!];
	return formatUnits(one.units - other.units, amountScale(one, other));
}
