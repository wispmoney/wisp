const DAY_MS = 86_400_000;
const PARTS: Record<string, string> = {
	YYYY: '(?<year>\\d{4})',
	YY: '(?<year>\\d{2})',
	MM: '(?<month>\\d{2})',
	DD: '(?<day>\\d{2})',
	M: '(?<month>\\d{1,2})',
	D: '(?<day>\\d{1,2})',
};
const FIRST_TWO_DIGIT_YEAR = 80;

export const datePattern = (format: string): string =>
	format.replace(/YYYY|YY|MM?|DD?|[^A-Z]/g, (part) => PARTS[part] ?? `\\${part}`);

export function readDate(text: string, format: string, near?: string): string | null {
	const {year, month, day = '15'} = new RegExp(`^${datePattern(format)}`).exec(text)?.groups ?? {};
	if (month === undefined) return null;
	const monthDay = `${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
	if (year === undefined) return near ? nearestTo(near, monthDay) : null;
	const century = Number(year) < FIRST_TWO_DIGIT_YEAR ? '20' : '19';
	return calendarDate(`${year.length === 2 ? century : ''}${year}-${monthDay}`);
}

export const dateLength = (text: string, format: string): number =>
	new RegExp(`^${datePattern(format)}`).exec(text)![0].length;

export function writeDate(date: string, format: string): string {
	const [year, month, day] = date.split('-');
	const parts: Record<string, string> = {
		YYYY: year,
		YY: year.slice(2),
		MM: month,
		DD: day,
		M: unpadded(month),
		D: unpadded(day),
	};
	return format.replace(/YYYY|YY|MM?|DD?/g, (part) => parts[part]);
}

const unpadded = (part: string) => String(Number(part));

export function shiftDate(date: string, days: number): string {
	return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function calendarDate(date: string): string | null {
	const parsed = new Date(`${date}T00:00:00Z`);
	return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : null;
}

function nearestTo(near: string, monthDay: string): string | null {
	const distance = (date: string) => Math.abs(Date.parse(date) - Date.parse(near));
	const candidates = [-1, 0, 1].flatMap(
		(offset) => calendarDate(`${Number(near.slice(0, 4)) + offset}-${monthDay}`) ?? [],
	);
	return candidates.sort((left, right) => distance(left) - distance(right))[0] ?? null;
}
