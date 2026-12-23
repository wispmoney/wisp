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
