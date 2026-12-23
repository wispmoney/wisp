import {addDays, daysApart, daysBetween, earlierDate, laterDate} from './days';

describe('days between two dates', () => {
	it.each([
		{name: 'the same day', from: '2026-05-10', to: '2026-05-10', days: 0},
		{name: 'the next day', from: '2026-05-10', to: '2026-05-11', days: 1},
		{name: 'a 30-day month', from: '2026-04-15', to: '2026-05-15', days: 30},
		{name: 'February in a leap year', from: '2028-02-28', to: '2028-03-01', days: 2},
		{name: 'New Year', from: '2025-12-31', to: '2026-01-02', days: 2},
		{name: 'the start of daylight saving time', from: '2026-03-28', to: '2026-03-30', days: 2},
		{name: 'the end of daylight saving time', from: '2026-10-24', to: '2026-10-26', days: 2},
	])('counts forwards, backwards and apart across $name', ({from, to, days}) => {
		expect(daysBetween(from, to)).toBe(days);
		expect(daysBetween(to, from) + days).toBe(0);
		expect(daysApart(from, to)).toBe(days);
		expect(daysApart(to, from)).toBe(days);
	});
});

describe('addDays', () => {
	it('adds calendar days across month and year boundaries', () => {
		expect(addDays('2021-12-18', -7)).toBe('2021-12-11');
		expect(addDays('2026-01-03', -7)).toBe('2025-12-27');
	});
});

describe('earlierDate and laterDate', () => {
	it.each([
		['2025-12-31', '2026-01-01'],
		['2026-01-01', '2025-12-31'],
	])('orders %s and %s whichever comes first', (left, right) => {
		expect(earlierDate(left, right)).toBe('2025-12-31');
		expect(laterDate(left, right)).toBe('2026-01-01');
	});
});
