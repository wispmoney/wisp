import {ParseRefusal} from './parse-result';

export function isCalendarDate(date: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
	const time = Date.parse(`${date}T00:00:00Z`);
	return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === date;
}

/** Which day a workbook's day serials count from: 1899-12-30, or 1904-01-01 in a workbook saved with `date1904`. */
export type DateSystem = '1900' | '1904';

const DATE_SYSTEMS: Record<DateSystem, {epochMs: number; firstDay: number; lastDay: number}> = {
	'1900': {epochMs: Date.UTC(1899, 11, 30), firstDay: 1, lastDay: 2_958_465},
	'1904': {epochMs: Date.UTC(1904, 0, 1), firstDay: 0, lastDay: 2_957_003},
};

/**
 * The calendar date of a spreadsheet day serial (days since the date system's first day, a fraction for the time of
 * day), rounded to the second first, with no time zone conversion; null for anything that is not a day from 1900 (1904
 * in that system) to 9999.
 */
export function serialDate(days: number, system: DateSystem): string | null {
	const {epochMs, firstDay, lastDay} = DATE_SYSTEMS[system];
	if (!Number.isFinite(days) || days < firstDay || days > lastDay) return null;
	return new Date(epochMs + Math.round(days * 86_400) * 1000).toISOString().slice(0, 10);
}

export function checkedDate(date: string): string {
	if (!isCalendarDate(date)) throw new ParseRefusal('parse_failed');
	return date;
}
