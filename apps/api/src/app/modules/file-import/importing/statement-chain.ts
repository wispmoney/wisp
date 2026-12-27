import {addDays, earlierDate, laterDate} from '@core/time/days';
import {matchDay, matchText, matchTransactions} from '@modules/banking/transactions/bank-transaction-matcher';

import {NormalizedRow, NormalizedStatement, StatementBalance, StatementFormat} from '../parsers/parse-result';
import {amountScale, formatUnits, parseDecimal} from '../parsers/values/decimal';

export type StatementGap = {from: string; to: string; amount: string};

export type ClosingBalance = StatementBalance & {from: string; opening: string | null};

export type RepeatedRows = {reference: number; balance: number; date: number};

export type JoinedStatements = {
	rows: NormalizedRow[];
	newestFirst: NormalizedRow[];
	repeated: RepeatedRows;
	gaps: StatementGap[];
	closingBalances: ClosingBalance[];
};

export function joinStatements(statements: readonly NormalizedStatement[]): JoinedStatements {
	const rows: NormalizedRow[] = [];
	const newestFirstByStatement: NormalizedRow[][] = [];
	const repeated: RepeatedRows = {reference: 0, balance: 0, date: 0};
	const gaps: StatementGap[] = [];
	const runs: StatementRun[] = [];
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
			const to = laterDate(statement.openingBalance.date, from);
			gaps.push({
				from,
				to,
				amount: difference(statement.openingBalance.amount, previous.closingBalance.amount),
			});
			runs.push(startRun(statement, laterDate(to, addDays(from, 1))));
		} else if (runs.length === 0 || (!followsOn && !overlaps)) {
			runs.push(startRun(statement, firstDay(statement)));
		}
		extendRun(runs.at(-1)!, statement);
		previous = statement;
	}
	return {
		rows,
		newestFirst: newestFirstByStatement.flat(),
		repeated,
		gaps,
		closingBalances: closingBalancesOf(runs),
	};
}

type StatementRun = {from: string | null; opening: string | null; closing: StatementBalance | null};

function startRun({openingBalance}: NormalizedStatement, from: string | null): StatementRun {
	return {from, opening: openingBalance?.amount ?? null, closing: null};
}

function extendRun(run: StatementRun, {rows, closingBalance}: NormalizedStatement): void {
	if (!closingBalance) return;
	const last = lastDay(rows);
	const date = last ? laterDate(last, closingBalance.date) : closingBalance.date;
	if (!run.closing || date >= run.closing.date) run.closing = {date, amount: closingBalance.amount};
}

function closingBalancesOf(runs: readonly StatementRun[]): ClosingBalance[] {
	const byDay = new Map<string, ClosingBalance>();
	for (const {from, opening, closing} of runs) {
		if (closing) byDay.set(closing.date, {...closing, from: from ?? closing.date, opening});
	}
	return [...byDay.values()].sort((left, right) => left.date.localeCompare(right.date));
}

function firstDay({rows, openingBalance}: NormalizedStatement): string | null {
	const days = rows.flatMap((row) => matchDay(row) ?? []).sort();
	return days[0] ?? openingBalance?.date ?? null;
}

// apps/api/docs/file-import-formats.md, "Row order and direction": rows of these formats are read oldest first.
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

export function sum(values: readonly number[]): number {
	return values.reduce((total, value) => total + value, 0);
}

export function gapsOutsideCoverage(
	gaps: readonly StatementGap[],
	coverage: {from: string; through: string} | null,
): StatementGap[] {
	if (!coverage) return [...gaps];
	return gaps.flatMap((gap) => {
		const parts: StatementGap[] = [];
		if (gap.from < coverage.from) parts.push({...gap, to: earlierDate(gap.to, addDays(coverage.from, -1))});
		if (gap.to > coverage.through) parts.push({...gap, from: laterDate(gap.from, addDays(coverage.through, 1))});
		return parts;
	});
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
