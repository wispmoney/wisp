import {readWorkbook} from '@modules/file-import/parsers/containers/workbook';
import type {WorkbookCell} from '@modules/file-import/parsers/containers/workbook-sheet';

import {digitsOf, fold, isLong} from './personal-values';
import {decodeText} from './statement-file';
import {textParts} from './text-parts';

const MIN_WORD_LETTERS = 3;
const FIRST_DAY_NUMBER_OF_2000 = 36526;
const FIRST_DAY_NUMBER_OF_2050 = 54789;
const AMOUNT = /(?<![\d.,])(\d{1,3}(?:[.,' ]\d{3})+|\d+)[.,](\d{1,2})(?![.,]?\d)/g;
const NO_RULES = {keep: [], textDates: [], textTimes: []};

type Place = {name: string; text: string; isNumber: boolean};
type Value = {kind: 'account' | 'amount' | 'number' | 'word'; key: string; place: string};

export type CopiedValues = {values: string[]; words: string[]};

export function copiedValues(original: Buffer, file: Buffer): CopiedValues {
	const originals = valuesIn(original);
	const copied = unique(valuesIn(file)).filter((value) => originals.some((other) => isSame(value, other)));
	const described = (isWord: boolean) => copied.filter(({kind}) => (kind === 'word') === isWord).map(describe);
	return {values: described(false), words: described(true)};
}

function valuesIn(bytes: Buffer): Value[] {
	return placesIn(bytes).flatMap((place) => (place.isNumber ? numberCell(place) : textValues(place)));
}

function placesIn(bytes: Buffer): Place[] {
	const sheet = readWorkbook(bytes);
	if (!sheet)
		return decodeText(bytes)
			.text.split(/\r\n|\r|\n/)
			.map((text, line) => ({name: `line ${line + 1}`, text, isNumber: false}));
	const isCell = (cell: WorkbookCell | null): cell is WorkbookCell => cell !== null;
	return sheet.rows.flatMap((row, rowIndex) =>
		row.flatMap((cell, column) =>
			isCell(cell)
				? {
						name: `row ${rowIndex + 1}, column ${column + 1}`,
						text: cell.value,
						isNumber: cell.type === 'number',
					}
				: [],
		),
	);
}

function numberCell({name, text}: Place): Value[] {
	const number = Math.abs(Number(text));
	if (Number.isInteger(number) && number >= FIRST_DAY_NUMBER_OF_2000 && number < FIRST_DAY_NUMBER_OF_2050) return [];
	return amount(name, Math.round(number * 100));
}

function textValues({name, text}: Place): Value[] {
	const amounts = [...text.matchAll(AMOUNT)].flatMap(([, whole, cents]) =>
		amount(name, Number(digitsOf(whole)) * 100 + Number(cents.padEnd(2, '0'))),
	);
	const parts = textParts(text.replace(AMOUNT, ' '), NO_RULES).flatMap((part): Value[] => {
		if (part.kind === 'iban') return [{kind: 'account', key: part.text.replaceAll(' ', ''), place: name}];
		if (part.kind === 'number' && isLong(digitsOf(part.text)))
			return [{kind: 'number', key: digitsOf(part.text), place: name}];
		if (part.kind === 'word' && part.text.length >= MIN_WORD_LETTERS)
			return [{kind: 'word', key: fold(part.text), place: name}];
		return [];
	});
	return [...amounts, ...parts];
}

const amount = (place: string, cents: number): Value[] =>
	cents === 0 ? [] : [{kind: 'amount', key: String(cents), place}];

function unique(values: Value[]): Value[] {
	return [
		...new Map(values.toReversed().map((value) => [`${value.kind} ${value.key}`, value])).values(),
	].toReversed();
}

function isSame(value: Value, other: Value): boolean {
	if (value.kind !== other.kind) return false;
	return value.kind === 'number'
		? value.key.includes(other.key) || other.key.includes(value.key)
		: value.key === other.key;
}

function describe({kind, key, place}: Value): string {
	const what = {
		account: `an account number, ${key.length} characters`,
		amount: `an amount, ${key.length} digits`,
		number: `a number, ${key.length} digits`,
		word: `a word, ${key.length} letters starting with “${key[0]}”`,
	};
	return `${place}: ${what[kind]}`;
}
