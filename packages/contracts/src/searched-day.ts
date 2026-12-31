const MONTHS = [
	'january',
	'february',
	'march',
	'april',
	'may',
	'june',
	'july',
	'august',
	'september',
	'october',
	'november',
	'december',
];
const WRITTEN_DAYS = [
	/^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})$/,
	/^(?<day>\d{1,2})([-/.])(?<month>\d{1,2})\2(?<year>\d{4})$/,
	/^(?<day>\d{1,2})\s+(?<month>[a-z]{3,9})\.?(?:,?\s+(?<year>\d{4}))?$/,
	/^(?<month>[a-z]{3,9})\.?\s+(?<day>\d{1,2})(?:,?\s+(?<year>\d{4}))?$/,
];
const LEAP_YEAR = 2024;

export type SearchedDay = {day: number; month: number; year: number | null};

/**
 * The day a transaction search names: a full date with the day first (`26-12-2025`) or the year first (`2025-12-26`),
 * or a day and an English month, with or without a year (`26 Dec`, `December 26, 2025`). Null for any other text.
 */
export function searchedDay(search: string): SearchedDay | null {
	const text = search.trim().toLowerCase();
	for (const form of WRITTEN_DAYS) {
		const {day, month, year} = form.exec(text)?.groups ?? {};
		if (day && month) return existing(day, monthNumber(month), year);
	}
	return null;
}

const monthNumber = (written: string) => (/^\d/.test(written) ? Number(written) : monthNamed(written));

const monthNamed = (name: string) =>
	name === 'sept' ? 9 : MONTHS.findIndex((month) => month === name || month.slice(0, 3) === name) + 1;

function existing(dayText: string, month: number, yearText: string | undefined): SearchedDay | null {
	const day = Number(dayText);
	const year = yearText === undefined ? null : Number(yearText);
	if (month < 1 || month > 12 || day < 1 || year === 0) return null;
	const lastDay = new Date(Date.UTC(year ?? LEAP_YEAR, month, 0)).getUTCDate();
	return day > lastDay ? null : {day, month, year};
}
