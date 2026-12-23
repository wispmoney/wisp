import {addDays} from '@core/time/days';

import {dateLength, readDate, writeDate} from './dates';
import type {Inventor} from './inventor';
import {MoneyStyle, moneyStyle, plainAmount, readMoney, writeMoney} from './money';
import {digitsOf, holdsText} from './personal-values';
import type {RewriteRules} from './rules';
import {Balance, Field, GAP, Row, Statement, StatementFile, readerOf, valueOf, written} from './statement-file';
import {textParts} from './text-parts';

type NewValues = Map<Field, string>;

const MIN_DIGITS_ALONE = 4;
const WRITTEN_AMOUNT = /\d[\d.,]*/;

export function inventValues(file: StatementFile, rules: RewriteRules, inventor: Inventor): NewValues {
	const values: NewValues = new Map();
	for (const field of file.fields) {
		if (field.role === 'date') values.set(field, shiftedDate(file, field, inventor.dayShift));
	}
	inventMoney(file, rules, inventor, values);
	inventTexts(file, rules, inventor, values);
	return values;
}

export function dateOf(file: StatementFile, field: Field): string {
	const {format, near} = field.date!;
	const date = readDate(written(file, field).trim(), format, near && dateOf(file, near));
	if (!date) throw new Error(`A date does not read as ${format}`);
	return date;
}

function shiftedDate(file: StatementFile, field: Field, days: number): string {
	const {format} = field.date!;
	const text = written(file, field);
	const from = text.search(/\S/);
	const date = writeDate(addDays(dateOf(file, field), days), format);
	return text.slice(0, from) + date + text.slice(from + dateLength(text.slice(from), format));
}

export function amountOf(file: StatementFile, {amount, debit}: Row): bigint {
	const units = readMoney(written(file, amount), file.decimal);
	return debit ? -units : units;
}

export function balanceOf(file: StatementFile, {amount, mark}: Balance): bigint {
	const units = readMoney(written(file, amount), file.decimal);
	return mark && written(file, mark.field) === mark.debit ? -units : units;
}

export function balanceAfter(file: StatementFile, row: Row & {balance: Field}): bigint {
	return balanceOf(file, {amount: row.balance}) + (row.balanceIsBefore ? amountOf(file, row) : 0n);
}

export function oldestFirst({rows}: Statement, rules: RewriteRules): Row[] {
	return rules.rowOrder === 'newest-first' ? [...rows].reverse() : rows;
}

const allRows = ({statements}: StatementFile) =>
	statements.flatMap(({rows, notBooked = []}) => [...rows, ...notBooked]);
const sum = (amounts: readonly bigint[]) => amounts.reduce((total, amount) => total + amount, 0n);

function inventMoney(file: StatementFile, rules: RewriteRules, inventor: Inventor, values: NewValues): void {
	const texts = file.fields.filter(({role}) => role === 'money').map((field) => written(file, field));
	const style = moneyStyle(texts, file.decimal);
	const invented = (field: Field) => inventor.money(written(file, field), style.fixed);
	const amounts = inventAmounts(file, rules, style, invented, values);
	const lastClosing = new Map<string | null, {original: bigint; invented: bigint}>();
	const read = readerOf(file);

	for (const statement of file.statements) {
		const rows = oldestFirst(statement, rules);
		const renewed = new Map<bigint, bigint>();
		const renew = (original: bigint, field: Field): bigint => {
			if (!renewed.has(original)) {
				const units = readMoney(invented(field), style.decimal);
				renewed.set(original, original < 0n && units > 0n ? -units : units);
			}
			return renewed.get(original)!;
		};
		const write = ({amount, mark}: Balance, units: bigint) => {
			values.set(amount, writeMoney(mark && units < 0n ? -units : units, written(file, amount), style, !mark));
			if (mark) values.set(mark.field, units < 0n ? mark.debit : mark.credit);
		};
		const {opening, closing} = statement;
		if (opening && closing) {
			const [original, account] = [balanceOf(file, opening), statement.account(read)];
			const before = lastClosing.get(account);
			if (before?.original === original) renewed.set(original, before.invented);
			const start = renew(original, opening.amount);
			const total = start + sum(rows.map((row) => amounts.get(row)!));
			renewed.set(balanceOf(file, closing), total);
			lastClosing.set(account, {original: balanceOf(file, closing), invented: total});
			write(opening, start);
			write(closing, total);
		} else if (closing) {
			write(closing, renew(balanceOf(file, closing), closing.amount));
		}
		if (rows[0]?.balance) {
			let running = readMoney(invented(rows[0].balance), style.decimal);
			for (const row of rows) {
				write({amount: row.balance!}, row.balanceIsBefore ? running - amounts.get(row)! : running);
				running += amounts.get(rows[rows.indexOf(row) + 1]) ?? 0n;
			}
		}
		for (const balance of statement.otherBalances) write(balance, renew(balanceOf(file, balance), balance.amount));
	}
}

function inventAmounts(
	file: StatementFile,
	{sameAmounts}: RewriteRules,
	style: MoneyStyle,
	invented: (field: Field) => string,
	values: NewValues,
): Map<Row, bigint> {
	const amounts = new Map<Row, bigint>();
	const alike = new Map<string, string>();
	const magnitude = (text: string) => {
		const units = readMoney(text, style.decimal);
		return units < 0n ? -units : units;
	};
	for (const row of allRows(file)) {
		const {amount, copies, parts, balance, debit} = row;
		const writtenAmount = written(file, amount);
		const original = magnitude(writtenAmount);
		const content = file.fields
			.filter((field) => field.row === amount.row && field !== balance)
			.map((field) => written(file, field))
			.join('\n');
		const key = sameAmounts ? String(original) : content;
		if (!alike.has(key)) alike.set(key, invented(amount));
		let text = alike.get(key)!;
		if (sameAmounts) {
			const units = writtenAmount.includes('-') ? -magnitude(text) : magnitude(text);
			text = writeMoney(units, writtenAmount, style, /[+-]/.test(writtenAmount));
		}
		if (parts.length > 0 && sum(parts.map(([part]) => magnitude(written(file, part)))) === original) {
			const totals = parts.map((fields) => {
				const part = invented(fields[0]);
				for (const field of fields) values.set(field, part);
				return magnitude(part);
			});
			text = writeMoney(sum(totals), written(file, amount), style, false);
		} else {
			for (const field of parts.flat())
				values.set(field, magnitude(written(file, field)) === original ? text : invented(field));
		}
		values.set(amount, text);
		for (const copy of copies) {
			const copied = written(file, copy);
			const units = copied.includes('-') ? -magnitude(text) : magnitude(text);
			values.set(copy, writeMoney(units, copied, style, /[+-]/.test(copied)));
		}
		const units = readMoney(text, style.decimal);
		amounts.set(row, debit ? -units : units);
	}
	return amounts;
}

type Segment = {at: number; text: string; done: boolean};

function inventTexts(file: StatementFile, rules: RewriteRules, inventor: Inventor, values: NewValues): void {
	const texts = file.fields.filter(holdsText);
	for (const field of texts) {
		for (const {kind, text} of textParts(valueOf(file, field), rules)) if (kind === 'iban') inventor.iban(text);
	}
	const replacements = rules.replace.map((rule) => new Replacement(rule, inventor));
	const rows = new Map(allRows(file).map((row) => [row.amount.row!, row]));
	const rowMentions = new Map(
		[...rows].map(([index, row]) => [index, mentionsOf(file, row, values, inventor.dayShift)]),
	);

	for (const field of texts) {
		const value = valueOf(file, field);
		const gaps = gapsOf(file, field);
		const fixed = file.fixedWidth || field.pieces.length > 1;
		const bookingDate = field.row === undefined ? undefined : rows.get(field.row)?.bookingDate;
		const near = bookingDate && dateOf(file, bookingDate);
		const newBookingDate = near && addDays(near, inventor.dayShift);
		let segments: Segment[] = [{at: 0, text: value, done: false}];
		for (const replacement of replacements) {
			if (!replacement.isFor(field)) continue;
			segments = replaced(segments, replacement.pattern, (match, at) =>
				replacement.textFor(match, field.row, newBookingDate, fixed ? {at, gaps} : null),
			);
		}
		const mentions = field.row === undefined ? [] : (rowMentions.get(field.row) ?? []);
		for (const {pattern, text} of mentions) segments = replaced(segments, pattern, () => text);
		values.set(
			field,
			segments.map(({text, done}) => (done ? text : inventedText(text, rules, inventor, {field, near}))).join(''),
		);
	}
}

type Mention = {pattern: RegExp; text: string};

function mentionsOf(file: StatementFile, {amount, bookingDate}: Row, values: NewValues, dayShift: number): Mention[] {
	const [original, invented] = [written(file, amount), values.get(amount)!].map(
		(text) => WRITTEN_AMOUNT.exec(text)![0],
	);
	const [forms, newForms] = [original, invented].map((text) => amountForms(text, file.decimal));
	const mentions = forms.flatMap((form, index) =>
		form !== newForms[index] && !/^\d+$/.test(form) ? [{pattern: aloneIn(form), text: newForms[index]}] : [],
	);
	const digits = digitsOf(original);
	if (digits.length >= MIN_DIGITS_ALONE) mentions.push({pattern: aloneIn(digits), text: digitsOf(invented)});
	if (bookingDate) {
		const before = dateOf(file, bookingDate);
		mentions.push({
			pattern: aloneIn(writeDate(before, 'DDMMYY')),
			text: writeDate(addDays(before, dayShift), 'DDMMYY'),
		});
	}
	return mentions;
}

function amountForms(written: string, decimal: '.' | ','): string[] {
	const [whole, cents] = plainAmount(readMoney(written, decimal)).split('.');
	const grouped = (separator: string) => whole.replace(/\B(?=(\d{3})+$)/g, separator);
	return [
		written,
		`${whole},${cents}`,
		`${whole}.${cents}`,
		`${whole} ${cents}`,
		`${grouped('.')},${cents}`,
		`${grouped(',')}.${cents}`,
	];
}

function aloneIn(number: string): RegExp {
	return new RegExp(`(?<!\\d|\\d[.,])${number.replaceAll('.', '\\.')}(?!\\d|[.,]\\d)`, 'g');
}

function inventedText(
	value: string,
	rules: RewriteRules,
	inventor: Inventor,
	{field, near}: {field: Field; near: string | undefined},
): string {
	return textParts(value, rules, near)
		.map((part) => {
			switch (part.kind) {
				case 'date':
					return writeDate(addDays(part.date, inventor.dayShift), part.format);
				case 'time':
				case 'iban':
				case 'number':
					return inventor[part.kind](part.text);
				case 'word':
					return inventor.word(part.text, field);
				case 'kept':
				case 'other':
					return part.text;
			}
		})
		.join('');
}

function gapsOf(file: StatementFile, field: Field): Set<number> {
	const gaps = new Set<number>();
	let length = 0;
	for (const {start, end, afterGap} of field.pieces) {
		if (afterGap) gaps.add(length++);
		length += file.unescape(file.text.slice(start, end)).length;
	}
	return gaps;
}

function replaced(segments: Segment[], pattern: RegExp, invent: (match: string, at: number) => string): Segment[] {
	return segments.flatMap((segment) => {
		if (segment.done) return [segment];
		const parts: Segment[] = [];
		let from = 0;
		for (const {0: match, index} of segment.text.matchAll(pattern)) {
			parts.push({at: segment.at + from, text: segment.text.slice(from, index), done: false});
			parts.push({at: segment.at + index, text: invent(match, segment.at + index), done: true});
			from = index + match.length;
		}
		return [...parts, {at: segment.at + from, text: segment.text.slice(from), done: false}];
	});
}

class Replacement {
	readonly pattern: RegExp;
	private readonly chosen = new Map<string, string>();

	constructor(
		private readonly rule: RewriteRules['replace'][number],
		private readonly inventor: Inventor,
	) {
		this.pattern = new RegExp(rule.match, 'gu');
	}

	isFor({row, column}: Field): boolean {
		const {each, column: only} = this.rule;
		return (each !== 'row' || row !== undefined) && (only === undefined || only === column);
	}

	textFor(
		match: string,
		row: number | undefined,
		bookingDate: string | undefined,
		fixed: {at: number; gaps: Set<number>} | null,
	): string {
		const {each, with: texts} = this.rule;
		const key = each === 'row' ? String(row) : match;
		const index = this.chosen.size;
		if (!this.chosen.has(key)) {
			if (each === 'text' && index >= texts.length)
				throw new Error(`“${this.rule.match}” matches more texts than the ${texts.length} it can write`);
			this.chosen.set(key, this.dated(this.inventor.filled(texts[index % texts.length]), bookingDate));
		}
		const text = this.chosen.get(key)!;
		return fixed ? fitted(text, match.length, fixed) : text;
	}

	private dated(text: string, bookingDate: string | undefined): string {
		return text
			.replaceAll('{HH:MM:SS}', () => this.inventor.newTime('00:00:00'))
			.replace(/\{([DMY./-]+)\}/g, (_, format: string) => {
				if (!bookingDate) throw new Error(`“${text}” needs a row with a booking date`);
				return writeDate(addDays(bookingDate, -1), format);
			});
	}
}

function fitted(text: string, length: number, {at, gaps}: {at: number; gaps: Set<number>}): string {
	let next = 0;
	let result = '';
	while (result.length < length) {
		const isGap = gaps.has(at + result.length);
		if (!isGap && next >= text.length)
			throw new Error(`“${text}” is shorter than the ${length} characters it replaces`);
		result += isGap ? GAP : text[next];
		if (!isGap || text[next] === ' ') next++;
	}
	return result.replace(/ $/, '.');
}
