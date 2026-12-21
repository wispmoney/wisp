import {addDays} from '../banking.utils';
import {
	type Calendar,
	addMonths,
	calendarGrid,
	comparedDay,
	customGrid,
	dayOfMonth,
	daysInCalendarMonth,
	lastDayOfCalendarMonth,
	monthOf,
} from './calendar';

const startingOn = (monthStartDay: number): Calendar => ({monthStartDay});

function periodsFrom(grid: ReturnType<typeof calendarGrid>, from: string, to: string) {
	const periods: Array<{start: string; end: string}> = [];
	for (let start = grid.startOf(from); start <= to; start = grid.next(start)) {
		periods.push({start, end: addDays(grid.next(start), -1)});
	}
	return periods;
}

describe('calendar', () => {
	it('starts each month on the start day, or on the last day of a month too short for it', () => {
		expect(periodsFrom(calendarGrid('month', startingOn(31)), '2026-01-31', '2026-04-29')).toEqual([
			{start: '2026-01-31', end: '2026-02-27'},
			{start: '2026-02-28', end: '2026-03-30'},
			{start: '2026-03-31', end: '2026-04-29'},
		]);
		expect(calendarGrid('month', startingOn(31)).startOf('2024-02-29')).toBe('2024-02-29');
		expect(calendarGrid('month', startingOn(30)).startOf('2024-03-01')).toBe('2024-02-29');
		expect(calendarGrid('month', startingOn(29)).startOf('2023-03-01')).toBe('2023-02-28');
		expect(calendarGrid('month', startingOn(28)).startOf('2023-02-27')).toBe('2023-01-28');
	});

	it.each([1, 15, 28, 29, 30, 31])(
		'puts every day from 2023 to 2025 in exactly one month, quarter and year with start day %i',
		(monthStartDay) => {
			const calendar = startingOn(monthStartDay);
			for (const interval of ['week', 'month', 'quarter', 'year'] as const) {
				const grid = calendarGrid(interval, calendar);
				const periods = periodsFrom(grid, '2023-01-01', '2025-12-31');
				for (const [index, {start, end}] of periods.entries()) {
					expect(start <= end).toBe(true);
					if (index > 0) expect(start).toBe(addDays(periods[index - 1].end, 1));
				}
				for (let day = '2023-01-01'; day <= '2025-12-31'; day = addDays(day, 1)) {
					const holding = periods.filter(({start, end}) => start <= day && day <= end);
					expect(holding).toHaveLength(1);
					expect(grid.startOf(day)).toBe(holding[0].start);
				}
			}
		},
	);

	it('builds quarters and years from the months, a year starting with January’s month', () => {
		const calendar = startingOn(31);
		expect(periodsFrom(calendarGrid('quarter', calendar), '2026-01-31', '2026-12-31')).toEqual([
			{start: '2026-01-31', end: '2026-04-29'},
			{start: '2026-04-30', end: '2026-07-30'},
			{start: '2026-07-31', end: '2026-10-30'},
			{start: '2026-10-31', end: '2027-01-30'},
		]);
		expect(calendarGrid('year', calendar).startOf('2026-01-30')).toBe('2025-01-31');
		expect(calendarGrid('year', calendar).next('2025-01-31')).toBe('2026-01-31');
	});

	it('starts weeks on Monday whatever the month start day', () => {
		const grid = calendarGrid('week', startingOn(25));
		expect(grid.startOf('2026-12-18')).toBe('2026-12-14');
		expect(grid.startOf('2026-01-04')).toBe('2025-12-29');
		expect(grid.next('2025-12-29')).toBe('2026-01-05');
	});

	it('answers calendar months, quarters and years with start day 1', () => {
		const calendar = startingOn(1);
		expect(calendarGrid('month', calendar).startOf('2024-02-29')).toBe('2024-02-01');
		expect(calendarGrid('month', calendar).next('2024-02-01')).toBe('2024-03-01');
		expect(calendarGrid('quarter', calendar).startOf('2026-12-31')).toBe('2026-10-01');
		expect(calendarGrid('quarter', calendar).next('2026-10-01')).toBe('2027-01-01');
		expect(calendarGrid('year', calendar).startOf('2026-06-15')).toBe('2026-01-01');
	});

	it.each([
		['2026-01', -1, '2025-12'],
		['2026-03', -1, '2026-02'],
		['2026-12', 1, '2027-01'],
		['2026-10', -3, '2026-07'],
	])('moves %s by %i months to %s', (month, count, expected) => {
		expect(addMonths(month, count)).toBe(expected);
	});

	it.each([
		['2026-02', 28, '2026-02-28'],
		['2028-02', 29, '2028-02-29'],
		['2026-09', 30, '2026-09-30'],
		['2026-10', 31, '2026-10-31'],
	])('counts %s as %i days, ending on %s', (month, days, lastDay) => {
		expect(daysInCalendarMonth(month)).toBe(days);
		expect(lastDayOfCalendarMonth(month)).toBe(lastDay);
	});

	it('names a month by the calendar month it starts in and counts its days from its first', () => {
		const calendar = startingOn(25);
		expect(monthOf('2026-12-24', calendar)).toBe('2026-11');
		expect(monthOf('2026-12-25', calendar)).toBe('2026-12');
		expect(dayOfMonth('2026-12-25', calendar)).toBe(1);
		expect(dayOfMonth('2027-01-24', calendar)).toBe(31);
		expect(monthOf('2026-12-24', startingOn(1))).toBe('2026-12');
		expect(dayOfMonth('2026-12-24', startingOn(1))).toBe(24);
	});

	it('compares a year by its dates and other periods by their days in', () => {
		const years = calendarGrid('year');
		expect(comparedDay(years, '2024-01-01', '2023-02-28')).toBe(59);
		expect(comparedDay(years, '2024-01-01', '2023-03-01')).toBe(61);
		expect(comparedDay(years, '2023-01-01', '2024-02-29')).toBe(60);
		expect(comparedDay(years, '2023-01-01', '2024-12-31')).toBe(365);
		expect(comparedDay(calendarGrid('quarter'), '2026-04-01', '2026-03-01')).toBe(60);
	});

	it('tiles the days before a custom range with ranges as long as it', () => {
		const grid = customGrid('2026-03-10', '2026-03-16');
		expect(grid.startOf('2026-03-16')).toBe('2026-03-10');
		expect(grid.startOf('2026-03-09')).toBe('2026-03-03');
		expect(grid.startOf('2026-03-03')).toBe('2026-03-03');
		expect(grid.next('2026-03-03')).toBe('2026-03-10');
	});

	it.each(['Pacific/Kiritimati', 'America/Los_Angeles', 'Europe/Amsterdam'])(
		'gives the same calendar dates across daylight saving changes and year ends with the process in %s',
		(timeZone) => {
			const processTimeZone = process.env.TZ;
			process.env.TZ = timeZone;
			try {
				const months = calendarGrid('month', startingOn(30));
				expect(periodsFrom(months, '2026-02-15', '2026-04-15')).toEqual([
					{start: '2026-01-30', end: '2026-02-27'},
					{start: '2026-02-28', end: '2026-03-29'},
					{start: '2026-03-30', end: '2026-04-29'},
				]);
				expect(periodsFrom(calendarGrid('week'), '2026-10-24', '2026-11-02')).toEqual([
					{start: '2026-10-19', end: '2026-10-25'},
					{start: '2026-10-26', end: '2026-11-01'},
					{start: '2026-11-02', end: '2026-11-08'},
				]);
				expect(periodsFrom(calendarGrid('year', startingOn(31)), '2026-12-31', '2027-01-31')).toEqual([
					{start: '2026-01-31', end: '2027-01-30'},
					{start: '2027-01-31', end: '2028-01-30'},
				]);
			} finally {
				process.env.TZ = processTimeZone;
			}
		},
	);
});
