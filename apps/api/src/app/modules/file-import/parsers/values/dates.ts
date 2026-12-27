import type {BankImportDateFormat} from '@wisp/contracts';

import {ParseRefusal} from '../parse-result';

export function isCalendarDate(date: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
	const time = Date.parse(`${date}T00:00:00Z`);
	return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === date;
}

export const MONTH_NUMBERS: Record<string, string> = {
	jan: '01',
	feb: '02',
	mar: '03',
	apr: '04',
	may: '05',
	jun: '06',
	jul: '07',
	aug: '08',
	sep: '09',
	sept: '09',
	oct: '10',
	nov: '11',
	dec: '12',
};

export const DIGITS_OF_DATE = /^\d[\d./-]*$/;
const DATE_WITH_MONTH_NAME = /^\d{1,2}[ -]([a-z]+)(?:[ -]\d*)?$/i;

export function startsLikeDate(text: string, dateCharacters: string): boolean {
	const separators = [...text.replace(/[a-z\d]/gi, '')];
	if (!separators.every((separator) => dateCharacters.includes(separator))) return false;
	const month = DATE_WITH_MONTH_NAME.exec(text)?.[1].toLowerCase();
	return (
		DIGITS_OF_DATE.test(text) ||
		(month !== undefined && Object.keys(MONTH_NUMBERS).some((name) => name.startsWith(month)))
	);
}

/** XLSX: day serials count from 1899-12-30, or from 1904-01-01 in a workbook saved with `date1904`. */
export type DateSystem = '1900' | '1904';

const DATE_SYSTEMS: Record<DateSystem, {epochMs: number; firstDay: number; lastDay: number}> = {
	'1900': {epochMs: Date.UTC(1899, 11, 30), firstDay: 1, lastDay: 2_958_465},
	'1904': {epochMs: Date.UTC(1904, 0, 1), firstDay: 0, lastDay: 2_957_003},
};

/** XLSX: a day serial counts days since the date system's first day, with a fraction for the time of day. */
export function serialDate(days: number, system: DateSystem): string | null {
	const {epochMs, firstDay, lastDay} = DATE_SYSTEMS[system];
	if (!Number.isFinite(days) || days < firstDay || days > lastDay) return null;
	return new Date(epochMs + Math.round(days * 86_400) * 1000).toISOString().slice(0, 10);
}

export function checkedDate(date: string): string {
	if (!isCalendarDate(date)) throw new ParseRefusal('parse_failed');
	return date;
}

const TIME_OF_DAY = String.raw`(?:[ T]\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:\s?[AaPp][Mm])?(?:\s?(?:Z|[+-]\d{2}:?\d{2}))?)?`;
type DatePattern = {pattern: RegExp; order: [year: number, month: number, day: number]; shortYear?: true};
const MONTH = String.raw`(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)`;
const datePattern = (source: string, order: DatePattern['order'], shortYear?: true): DatePattern => ({
	pattern: new RegExp(`^${source}${TIME_OF_DAY}$`, 'i'),
	order,
	...(shortYear ? {shortYear} : {}),
});
// apps/api/docs/file-import.md, "Running time": the parse child takes only types from `@wisp/contracts`.
export const DATE_PATTERNS: Record<BankImportDateFormat, DatePattern> = {
	'YYYY-MM-DD': datePattern(String.raw`(\d{4})-(\d{2})-(\d{2})`, [1, 2, 3]),
	YYYYMMDD: datePattern(String.raw`(\d{4})(\d{2})(\d{2})`, [1, 2, 3]),
	'DD-MM-YYYY': datePattern(String.raw`(\d{2})-(\d{2})-(\d{4})`, [3, 2, 1]),
	'DD/MM/YYYY': datePattern(String.raw`(\d{1,2})/(\d{1,2})/(\d{4})`, [3, 2, 1]),
	'MM/DD/YYYY': datePattern(String.raw`(\d{1,2})/(\d{1,2})/(\d{4})`, [3, 1, 2]),
	'DD.MM.YYYY': datePattern(String.raw`(\d{1,2})\.(\d{1,2})\.(\d{4})`, [3, 2, 1]),
	'YYYY/MM/DD': datePattern(String.raw`(\d{4})/(\d{1,2})/(\d{1,2})`, [1, 2, 3]),
	'DD-MM-YY': datePattern(String.raw`(\d{1,2})-(\d{1,2})-(\d{2})`, [3, 2, 1], true),
	'DD/MM/YY': datePattern(String.raw`(\d{1,2})/(\d{1,2})/(\d{2})`, [3, 2, 1], true),
	'MM/DD/YY': datePattern(String.raw`(\d{1,2})/(\d{1,2})/(\d{2})`, [3, 1, 2], true),
	'DD.MM.YY': datePattern(String.raw`(\d{1,2})\.(\d{1,2})\.(\d{2})`, [3, 2, 1], true),
	'DD MMM YYYY': datePattern(String.raw`(\d{1,2})[ -]${MONTH}[ -](\d{4})`, [3, 2, 1]),
	'DD MMM YY': datePattern(String.raw`(\d{1,2})[ -]${MONTH}[ -](\d{2})`, [3, 2, 1], true),
	'YYYY.MM.DD': datePattern(String.raw`(\d{4})\.(\d{1,2})\.(\d{1,2})\.?`, [1, 2, 3]),
};

export function tryParseDate(text: string, format: BankImportDateFormat): string | null {
	const {pattern, order, shortYear} = DATE_PATTERNS[format];
	const parts = pattern.exec(text);
	if (!parts) return null;
	let year = parts[order[0]];
	if (shortYear) {
		const full = 2000 + Number(year);
		year = String(full > new Date().getUTCFullYear() + 1 ? full - 100 : full);
	}
	const month = MONTH_NUMBERS[parts[order[1]].toLowerCase()] ?? parts[order[1]];
	const date = `${year}-${month.padStart(2, '0')}-${parts[order[2]].padStart(2, '0')}`;
	return isCalendarDate(date) ? date : null;
}

export type DateReadings = Partial<Record<BankImportDateFormat, string>>;
const DATE_FORMATS = Object.keys(DATE_PATTERNS) as BankImportDateFormat[];

export function dateReadings(text: string): DateReadings {
	return Object.fromEntries(
		DATE_FORMATS.flatMap((format) => {
			const date = tryParseDate(text, format);
			return date ? [[format, date]] : [];
		}),
	);
}

export const readInEveryFormat = (date: string): DateReadings =>
	Object.fromEntries(DATE_FORMATS.map((format) => [format, date]));

const DAY_COUNT = /^\d+(?:\.\d+)?$/;

export function workbookDateReadings(text: string, system: DateSystem): DateReadings {
	const date = DAY_COUNT.test(text) ? serialDate(Number(text), system) : null;
	return date ? readInEveryFormat(date) : dateReadings(text);
}
