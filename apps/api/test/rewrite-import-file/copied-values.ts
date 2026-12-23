import {readWorkbook} from '@modules/file-import/parsers/containers/workbook';
import {isZip} from '@modules/file-import/parsers/containers/zip-reader';
import {decodeTable, detectEncoding} from '@modules/file-import/parsers/tables/csv-layout';
import {isCalendarDate, serialDate} from '@modules/file-import/parsers/values/dates';

import {digitsOf, fold, isLong} from './personal-values';
import {TextPart, textParts} from './text-parts';

const MIN_WORD_LETTERS = 3;
const MIN_WHOLE_AMOUNT_DIGITS = 3;
const GROUPED = String.raw`\d{1,3}(?:[.,' \u00a0\u202f]\d{3})+|\d+`;
const AMOUNT = new RegExp(String.raw`(?<!\d)(${GROUPED})(?:[.,](\d{1,2}))?(?!\d)`, 'g');
const COMPACT_DATE = /^(?:(\d{4})|(\d{2}))(\d{2})(\d{2})(?:\d{4}|\d{6})?$/;
const NO_RULES = {keep: [], textDates: [], textTimes: []};

type Kind = 'amount' | 'number' | 'word';
type Value = {kind: Kind; key: string; place: string; isCertain: boolean};
type Place = {place: string; text: string; number?: {value: number; isDate: boolean}};

export type CopiedValues = {values: string[]; toRead: string[]};

export function copiedValues(original: Buffer, file: Buffer): CopiedValues {
	const originals = valuesIn(original);
	const found: CopiedValues = {values: [], toRead: []};
	const seen = new Set<string>();
	const values = valuesIn(file);
	for (const value of [...values.filter(({isCertain}) => isCertain), ...values.filter(({isCertain}) => !isCertain)]) {
		const matches = originals.filter((other) => isSame(value, other));
		if (matches.length === 0 || seen.has(`${value.kind} ${value.key}`)) continue;
		seen.add(`${value.kind} ${value.key}`);
		const isCertain = value.isCertain && matches.some((match) => match.isCertain);
		found[isCertain ? 'values' : 'toRead'].push(describe(value));
	}
	return found;
}

function valuesIn(bytes: Buffer): Value[] {
	return placesIn(bytes).flatMap((place) =>
		place.number ? numberCell(place.place, place.number) : textValues(place),
	);
}

function placesIn(bytes: Buffer): Place[] {
	const sheet = readWorkbook(bytes);
	if (sheet)
		return sheet.rows.flatMap((row, rowIndex) =>
			row.flatMap((cell, column) => {
				if (!cell) return [];
				const value = Number(cell.value);
				const year = Number(serialDate(value, sheet.dateSystem)?.slice(0, 4));
				return {
					place: `row ${rowIndex + 1}, column ${column + 1}`,
					text: cell.value,
					...(cell.type === 'number' && {number: {value, isDate: year >= 2000 && year < 2050}}),
				};
			}),
		);
	if (isZip(bytes)) throw new Error('Open the archive and compare each file in it');
	return decodeTable(bytes, detectEncoding(bytes))!
		.split(/\r\n|\r|\n/)
		.map((text, line) => ({place: `line ${line + 1}`, text}));
}

function numberCell(place: string, {value, isDate}: {value: number; isDate: boolean}): Value[] {
	const cents = Math.round(Math.abs(value) * 100);
	if (cents === 0) return [];
	if (cents % 100 !== 0) return [{kind: 'amount', key: String(cents), place, isCertain: true}];
	const digits = String(cents / 100);
	return [whole(digits, place, !isDate && digits.length >= MIN_WHOLE_AMOUNT_DIGITS)];
}

function textValues({place, text}: Place): Value[] {
	const parts = textParts(text, NO_RULES);
	const words = parts.flatMap(({kind, text: word}): Value[] =>
		kind === 'word' && word.length >= MIN_WORD_LETTERS
			? [{kind: 'word', key: fold(word), place, isCertain: false}]
			: [],
	);
	const amounts = amountsIn(parts.map(({kind, text: part}) => (isSetApart(kind) ? '|' : part)).join(''), place);
	const numbers = parts
		.filter(({kind, text: part}) => (kind === 'number' || kind === 'iban') && isLong(digitsOf(part)))
		.map(({text: part}) => whole(digitsOf(part), place, true))
		.filter(({key}) => !amounts.some((amount) => amount.kind === 'amount' && amount.key === key));
	return [...amounts, ...numbers, ...words];
}

const isSetApart = (kind: TextPart['kind']) => kind === 'date' || kind === 'time' || kind === 'iban';

// CSV: a comma separates fields in one file and decimals in another, so each amount is read both ways.
function amountsIn(text: string, place: string): Value[] {
	return [text, text.replaceAll(',', '|')].flatMap((reading) =>
		[...reading.matchAll(AMOUNT)].flatMap(([, written, decimals]): Value[] => {
			const digits = digitsOf(written);
			if (!decimals)
				return digits.length < MIN_WHOLE_AMOUNT_DIGITS || !Number(digits) ? [] : [whole(digits, place, false)];
			const key = `${digits}${decimals.padEnd(2, '0')}`.replace(/^0+/, '');
			return key ? [{kind: 'amount', key, place, isCertain: true}] : [];
		}),
	);
}

function whole(digits: string, place: string, isCertain: boolean): Value {
	if (isLong(digits)) return {kind: 'number', key: digits, place, isCertain: isCertain && !isCompactDate(digits)};
	return {kind: 'amount', key: `${digits.replace(/^0+/, '')}00`, place, isCertain};
}

function isCompactDate(digits: string): boolean {
	const [, year, shortYear, month, day] = COMPACT_DATE.exec(digits) ?? [];
	return month !== undefined && isCalendarDate(`${year ?? `20${shortYear}`}-${month}-${day}`);
}

function isSame(value: Value, other: Value): boolean {
	if (value.kind === 'number' && other.kind === 'number')
		return value.key.includes(other.key) || other.key.includes(value.key);
	if (value.kind === other.kind) return value.key === other.key;
	const [amount, number] = value.kind === 'amount' ? [value, other] : [other, value];
	return amount.kind === 'amount' && number.kind === 'number' && amount.key === `${number.key}00`;
}

function describe({kind, key, place}: Value): string {
	if (kind === 'word') return `${place}: a word, ${key.length} letters starting with “${key[0]}”`;
	return `${place}: ${kind === 'amount' ? 'an amount' : 'an account number or reference'}, ${key.length} digits`;
}
