import {createHash} from 'node:crypto';

import type {NormalizedRow, StatementBalance} from '@modules/file-import/parsers/parse-result';

import {amountOf, balanceAfter, balanceOf, dateOf, inventValues, oldestFirst} from './invent-values';
import {Inventor} from './inventor';
import {plainAmount} from './money';
import {holdsText, leaksIn, leaksInRules, personalValues} from './personal-values';
import {readCamt053} from './readers/camt053';
import {readCsv} from './readers/csv';
import {readMt940} from './readers/mt940';
import {readOfx} from './readers/ofx';
import {readXlsx} from './readers/xlsx';
import type {RewriteRules} from './rules';
import {Balance, Field, Row, RowTexts, Statement, StatementFile, lineOf, readerOf, valueOf} from './statement-file';

const READERS = {camt053: readCamt053, csv: readCsv, mt940: readMt940, ofx: readOfx, xlsx: readXlsx} satisfies Record<
	string,
	(bytes: Buffer, rules: RewriteRules) => StatementFile
>;

export type RewritableFormat = keyof typeof READERS;
export const isRewritable = (format: string): format is RewritableFormat => format in READERS;

export type OwnStatement = {
	accountIban: string | null;
	accountOtherId: string | null;
	accountCurrency: string;
	openingBalance: StatementBalance | null;
	closingBalance: StatementBalance | null;
	rows: (RowTexts &
		Pick<
			NormalizedRow,
			'bookingDate' | 'valueDate' | 'transactionDate' | 'amount' | 'currency' | 'balanceAfter'
		>)[];
};

export function rewriteImportFile(
	original: Buffer,
	format: RewritableFormat,
	rules: RewriteRules,
): {bytes: Buffer; statements: OwnStatement[]} {
	const read = (bytes: Buffer) => READERS[format](bytes, rules);
	const file = read(original);
	requireBalances(file, rules, 'original');
	const personal = personalValues(file, rules);
	const inventor = new Inventor(createHash('sha256').update(original).digest('hex'), rules.language, personal);
	const bytes = file.encode(withValues(file, inventValues(file, rules, inventor)));

	const rewritten = read(bytes);
	if (structureOf(rewritten) !== structureOf(file))
		throw new Error('The new file has another structure than the original');
	requireBalances(rewritten, rules, 'new file');
	const leaks = leaksIn(rewritten, personal, rules);
	if (leaks.length > 0) throw new Error(`The new file still holds:\n${leaks.join('\n')}`);
	const [published] = leaksInRules(rules, file);
	if (published) throw new Error(`rewrite.json publishes ${published}`);
	return {bytes, statements: rewritten.statements.map((statement) => ownStatement(rewritten, statement, rules))};
}

type PlacedPiece = {start: number; end: number; text: string; mark: string};

function withValues(file: StatementFile, values: Map<Field, string>): string {
	const changed = file.fields.filter((field) => values.get(field) !== valueOf(file, field));
	const pieces = changed.flatMap((field) => {
		requireExactText(file, field);
		const value = values.get(field)!;
		if (field.pieces.length === 1) return [{...field.pieces[0], text: file.escape(value), mark: ''}];
		let from = 0;
		return field.pieces.map(({start, end, afterGap}): PlacedPiece => {
			if (afterGap) from++;
			const length = file.unescape(file.text.slice(start, end)).length;
			from += length;
			return {start, end, text: file.escape(value.slice(from - length, from)), mark: ''};
		});
	});
	return spliced(file, pieces, ({text}) => text);
}

function requireExactText(file: StatementFile, field: Field): void {
	for (const {start, end} of field.pieces) {
		const text = file.text.slice(start, end);
		if (file.escape(file.unescape(text)) !== text)
			throw new Error(`Line ${lineOf(file, field)} holds a character that is not written as its format asks`);
	}
}

function structureOf(file: StatementFile): string {
	const pieces = file.fields.flatMap((field) =>
		field.pieces.map(({start, end}) => {
			const width = file.fixedWidth && holdsText(field) ? end - start : '';
			return {start, end, text: '', mark: `<${field.role}${width}>`};
		}),
	);
	return spliced(file, pieces, ({mark}) => mark);
}

function spliced({text}: StatementFile, pieces: PlacedPiece[], write: (piece: PlacedPiece) => string): string {
	let from = 0;
	let result = '';
	for (const piece of pieces.sort((left, right) => left.start - right.start)) {
		result += text.slice(from, piece.start) + write(piece);
		from = piece.end;
	}
	return result + text.slice(from);
}

const hasBalance = (row: Row): row is Row & {balance: Field} => row.balance !== undefined;

function requireBalances(file: StatementFile, rules: RewriteRules, name: string): void {
	for (const statement of file.statements) {
		const {opening, closing} = statement;
		const rows = oldestFirst(statement, rules);
		const running = rows.map((row) => hasBalance(row) && balanceAfter(file, row));
		const follows = rows.every(
			(row, index) =>
				index === 0 || !row.balance || running[index] === BigInt(running[index - 1]) + amountOf(file, row),
		);
		const total = rows.reduce((sum, row) => sum + amountOf(file, row), 0n);
		const adds = !opening || !closing || balanceOf(file, opening) + total === balanceOf(file, closing);
		if (!follows || !adds) throw new Error(`The balances of the ${name} don't follow from its rows`);
	}
}

function ownStatement(file: StatementFile, statement: Statement, rules: RewriteRules): OwnStatement {
	const read = readerOf(file);
	const {opening, closing, currency} = statement;
	const account = statement.account(read);
	const isIban = /^[A-Z]{2}\d{2}[A-Z0-9]{11,}$/.test(account ?? '');
	const date = (field: Field | undefined) => (field ? dateOf(file, field) : null);
	const stated = (balance: Balance | undefined) =>
		balance?.date ? {date: date(balance.date)!, amount: plainAmount(balanceOf(file, balance))} : null;
	const statesBalances = statement.rows.some(({balance}) => balance);
	const rows = statesBalances ? oldestFirst(statement, rules) : statement.rows;
	const running = new Map<Row, string>();
	if (opening && closing && rules.rowOrder) {
		let balance = balanceOf(file, opening);
		for (const row of oldestFirst(statement, rules))
			running.set(row, plainAmount((balance += amountOf(file, row))));
	}
	return {
		accountIban: isIban ? account : null,
		accountOtherId: isIban ? null : account,
		accountCurrency: currency,
		openingBalance: stated(opening),
		closingBalance: stated(closing),
		rows: rows.map((row) => ({
			bookingDate: date(row.bookingDate),
			valueDate: date(row.valueDate),
			transactionDate: date(row.transactionDate),
			amount: plainAmount(amountOf(file, row)),
			currency,
			balanceAfter: hasBalance(row) ? plainAmount(balanceAfter(file, row)) : (running.get(row) ?? null),
			...row.texts(read),
		})),
	};
}
