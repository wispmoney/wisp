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
const DAY_IN_NUMBERS = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})$/;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_IN_WORDS = /^(\d{1,2})\s+([a-z]{3,9})\.?(?:,?\s+(\d{4}))?$/;
const MONTH_FIRST = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/;
const LEAP_YEAR = 2024;

export type SearchedDay = {day: number; month: number; year: number | null};

/**
 * The day a transaction search names: a full date with the day first (`26-12-2025`) or the year first (`2025-12-26`),
 * or a day and an English month, with or without a year (`26 Dec`, `December 26, 2025`). Null for any other text.
 */
export function searchedDay(search: string): SearchedDay | null {
	const text = search.trim().toLowerCase();
	const iso = ISO_DAY.exec(text);
	if (iso) return existing(iso[3], Number(iso[2]), iso[1]);
	const numbers = DAY_IN_NUMBERS.exec(text);
	if (numbers) return existing(numbers[1], Number(numbers[3]), numbers[4]);
	const words = DAY_IN_WORDS.exec(text);
	if (words) return existing(words[1], monthNamed(words[2]), words[3]);
	const monthFirst = MONTH_FIRST.exec(text);
	return monthFirst && existing(monthFirst[2], monthNamed(monthFirst[1]), monthFirst[3]);
}

const monthNamed = (name: string) =>
	name === 'sept' ? 9 : MONTHS.findIndex((month) => month === name || month.slice(0, 3) === name) + 1;

function existing(dayText: string, month: number, yearText: string | undefined): SearchedDay | null {
	const day = Number(dayText);
	const year = yearText === undefined ? null : Number(yearText);
	if (month < 1 || month > 12 || day < 1 || year === 0) return null;
	const lastDay = new Date(Date.UTC(year ?? LEAP_YEAR, month, 0)).getUTCDate();
	return day > lastDay ? null : {day, month, year};
}
