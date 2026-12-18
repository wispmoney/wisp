import {calendarGrid, customGrid} from './calendar';
import {comparePeriod, isCompared} from './spending-comparison';

const coveredThrough = (to: string) => [{from: '2024-01-01', to}];

describe('comparePeriod', () => {
	it('compares a quarter with up to four complete ones before it, the one before and the same one a year earlier, through as many days', () => {
		const quarter = comparePeriod(
			{grid: calendarGrid('quarter', {monthStartDay: 25}), period: '2026-10-18', asOf: '2026-10-18'},
			coveredThrough('2026-10-18'),
		);

		expect(quarter).toMatchObject({
			start: '2026-07-25',
			end: '2026-10-24',
			through: '2026-10-18',
			ended: false,
			periods: {
				usual: ['2025-07-25', '2025-10-25', '2026-01-25', '2026-04-25'],
				previous: ['2026-04-25'],
				lastYear: ['2025-07-25'],
			},
		});
		expect(isCompared(quarter, '2026-07-19')).toBe(true);
		expect(isCompared(quarter, '2026-07-20')).toBe(false);
		expect(isCompared(quarter, '2025-10-18')).toBe(true);
		expect(isCompared(quarter, '2025-10-19')).toBe(false);
		expect(isCompared(quarter, '2026-04-20')).toBe(true);
		expect(isCompared(quarter, '2026-04-21')).toBe(false);
	});

	it('compares a month a year earlier that starts on its own last day', () => {
		const month = comparePeriod(
			{grid: calendarGrid('month', {monthStartDay: 30}), period: '2025-03-01', asOf: '2026-12-31'},
			coveredThrough('2026-12-30'),
		);

		expect(month).toMatchObject({start: '2025-02-28', end: '2025-03-29', ended: true});
		expect(month.periods.lastYear).toEqual(['2024-02-29']);
	});

	it('compares a running year with the same day of earlier years, counting 28 February for 29 February', () => {
		const year = comparePeriod({grid: calendarGrid('year'), period: '2024-02-29', asOf: '2024-02-29'}, [
			{from: '2022-01-01', to: '2024-02-29'},
		]);

		expect(year.periods).toEqual({usual: ['2022-01-01', '2023-01-01'], previous: ['2023-01-01'], lastYear: null});
		expect(isCompared(year, '2023-02-28')).toBe(true);
		expect(isCompared(year, '2023-03-01')).toBe(false);
	});

	it('compares a custom range only with the range as long just before it, through as many days', () => {
		const range = comparePeriod(
			{grid: customGrid('2026-09-25', '2026-10-14'), period: '2026-09-25', asOf: '2026-10-03'},
			coveredThrough('2026-10-03'),
		);

		expect(range).toMatchObject({
			start: '2026-09-25',
			end: '2026-10-14',
			through: '2026-10-03',
			periods: {usual: null, previous: ['2026-09-05'], lastYear: null},
		});
		expect(range.from).toBe('2026-09-05');
		expect(isCompared(range, '2026-09-13')).toBe(true);
		expect(isCompared(range, '2026-09-14')).toBe(false);
	});
});
