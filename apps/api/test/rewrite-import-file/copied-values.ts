import {readWorkbook} from '@modules/file-import/parsers/containers/workbook';
import {isZip} from '@modules/file-import/parsers/containers/zip-reader';
import {decodeTable, detectEncoding} from '@modules/file-import/parsers/tables/csv-layout';
import {serialDate} from '@modules/file-import/parsers/values/dates';

import {readDate} from './dates';
import {digitsOf, fold, isLong} from './personal-values';
import {TextPart, TextRules, textParts} from './text-parts';

const MIN_WORD_LETTERS = 3;
const MIN_WHOLE_AMOUNT_DIGITS = 3;
const GROUPED = String.raw`\d{1,3}(?:[.,' \u00a0\u202f]\d{3})+|\d+`;
const AMOUNT = new RegExp(String.raw`(?<!\d)(${GROUPED})(?:[.,](\d{1,2})0*)?(?!\d)`, 'g');
const COMPACT_DATES = [
	{format: 'YYYYMMDD', lengths: [8, 12, 14, 17]},
	{format: 'DDMMYYYY', lengths: [8]},
	{format: 'YYMMDD', lengths: [6, 10]},
];
const MIN_CODE_CHARACTERS = 5;
const MIN_COMMON_DIGITS = 7;
const MIN_CERTAIN_COMMON_DIGITS = 12;
const RULES: TextRules = {keep: [], textDates: ['D.M.YYYY', 'D-M-YYYY', 'D/M/YYYY', 'YYYY.MM.DD'], textTimes: []};

type Kind = 'amount' | 'number' | 'word';
type Value = {kind: Kind; key: string; place: string; isCertain: boolean};
type Place = {place: string; text: string; number?: {value: number; isDate: boolean}};

export type CopiedValues = {values: string[]; toRead: string[]};

export function copiedValues(original: Buffer, file: Buffer): CopiedValues {
	const originals = valuesIn(original);
	const copies = valuesIn(file).flatMap((value) => {
		const matches = originals.map((other) => matchOf(value, other));
		return matches.some(Boolean) ? [{value, isCertain: matches.includes('certain')}] : [];
	});
	const seen = new Set<string>();
	const [values, toRead] = [true, false].map((isCertain) =>
		copies.flatMap(({value, isCertain: certain}) => {
			const id = `${value.kind} ${value.key}`;
			if (certain !== isCertain || seen.has(id)) return [];
			seen.add(id);
			return [describe(value)];
		}),
	);
	return {values, toRead};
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
	return withoutTags(decodeTable(bytes, detectEncoding(bytes))!)
		.split(/\r\n|\r|\n/)
		.map((text, line) => ({place: `line ${line + 1}`, text}));
}

function withoutTags(text: string): string {
	if (!/^\s*(?:<|OFXHEADER)/.test(text)) return text;
	return text.replace(/<!\[CDATA\[([^]*?)\]\]>|<[^>]*>/g, (tag, content?: string) =>
		content === undefined ? tag.replace(/[^\r\n]/g, '|') : `|${content}|`,
	);
}

function numberCell(place: string, {value, isDate}: {value: number; isDate: boolean}): Value[] {
	const cents = Math.round(Math.abs(value) * 100);
	if (cents === 0) return [];
	if (cents % 100 !== 0) return [{kind: 'amount', key: String(cents), place, isCertain: !isDate}];
	const digits = String(cents / 100);
	return [whole(digits, place, !isDate && digits.length >= MIN_WHOLE_AMOUNT_DIGITS)];
}

function textValues({place, text}: Place): Value[] {
	const parts = textParts(text, RULES);
	const words = parts.flatMap(({kind, text: word}) =>
		kind === 'word' && word.length >= MIN_WORD_LETTERS ? [word] : [],
	);
	const codes = (text.match(/[\p{L}\d]+/gu) ?? []).filter(
		(code) => code.length >= MIN_CODE_CHARACTERS && /\d/.test(code) && /\p{L}/u.test(code),
	);
	const texts = [...words, ...codes].map((word): Value => ({kind: 'word', key: fold(word), place, isCertain: false}));
	const amounts = amountsIn(parts.map(({kind, text: part}) => (isSetApart(kind) ? '|' : part)).join(''), place);
	const numbers = parts
		.filter(({kind}) => kind === 'number' || kind === 'iban')
		.flatMap(({text: part}) => [part, ...part.match(/\d+/g)!].map(digitsOf).filter(isLong))
		.map((digits) => whole(digits, place, true))
		.filter(({key}) => !amounts.some((amount) => amount.kind === 'amount' && amount.key === key));
	return [...amounts, ...numbers, ...texts];
}

const isSetApart = (kind: TextPart['kind']) => kind === 'date' || kind === 'time' || kind === 'iban';

// CSV: a comma or a space separates values in one file and belongs to an amount in another, so each is read both ways.
function amountsIn(text: string, place: string): Value[] {
	return [text, text.replaceAll(',', '|'), text.replace(/\s/g, '|')].flatMap((reading) =>
		[...reading.matchAll(AMOUNT)].flatMap(([, written, decimals]): Value[] => {
			const digits = digitsOf(written);
			if (!decimals)
				return digits.length < MIN_WHOLE_AMOUNT_DIGITS || !Number(digits) ? [] : [whole(digits, place, false)];
			const key = `${digits}${decimals.padEnd(2, '0')}`.replace(/^0+/, '');
			return key ? [{kind: 'amount', key, place, isCertain: !isCompactDate(digits)}] : [];
		}),
	);
}

function whole(digits: string, place: string, isCertain: boolean): Value {
	if (isLong(digits)) return {kind: 'number', key: digits, place, isCertain: isCertain && !isCompactDate(digits)};
	return {kind: 'amount', key: `${digits.replace(/^0+/, '')}00`, place, isCertain};
}

function isCompactDate(digits: string): boolean {
	return COMPACT_DATES.some(
		({format, lengths}) =>
			lengths.includes(digits.length) && readDate(digits.slice(0, format.length), format) !== null,
	);
}

function matchOf(value: Value, other: Value): 'certain' | 'possible' | null {
	const same = value.isCertain && other.isCertain ? 'certain' : 'possible';
	if (value.kind === 'number' && other.kind === 'number') return numberMatch(value.key, other.key, same);
	if (value.kind === other.kind) return value.key === other.key ? same : null;
	const [amount, number] = value.kind === 'amount' ? [value, other] : [other, value];
	return amount.kind === 'amount' && number.kind === 'number' && amount.key === `${number.key}00` ? same : null;
}

function numberMatch(digits: string, other: string, same: 'certain' | 'possible'): 'certain' | 'possible' | null {
	if (digits.includes(other) || other.includes(digits)) return same;
	const share = (length: number) =>
		Array.from({length: Math.max(0, digits.length - length + 1)}, (_, from) =>
			digits.slice(from, from + length),
		).some((run) => isLong(run) && other.includes(run));
	const end = digits.slice(-MIN_COMMON_DIGITS);
	if (share(MIN_CERTAIN_COMMON_DIGITS) || (isLong(end) && other.endsWith(end))) return same;
	return share(MIN_COMMON_DIGITS) ? 'possible' : null;
}

function describe({kind, key, place}: Value): string {
	if (kind === 'word') return `${place}: a word or code, ${key.length} characters starting with “${key[0]}”`;
	return `${place}: ${kind === 'amount' ? 'an amount' : 'an account number or reference'}, ${key.length} digits`;
}
