import {USUAL_PACE_MONTHS} from '@wisp/contracts';

import {calendarGrid} from './calendar';
import {completePeriodsBefore} from './spending-comparison';
import {type DailyCents, type HomePaceInput, buildHomePace, buildSpendingPace, comparedPaces} from './spending-pace';

const cents = (entries: Record<number, number>) =>
	new Map(Object.entries(entries).map(([day, value]) => [Number(day), BigInt(value)]));

const monthPace = ({
	month,
	spending,
	...input
}: Omit<HomePaceInput, 'grid' | 'start' | 'spending'> & {month: string; spending: ReadonlyMap<string, DailyCents>}) =>
	buildHomePace({
		...input,
		grid: calendarGrid('month'),
		start: `${month}-01`,
		spending: new Map([...spending].map(([key, daily]) => [`${key}-01`, daily])),
	});

describe('spending pace', () => {
	it('builds a zero-filled cumulative pace through the cut-off day', () => {
		const pace = buildSpendingPace({
			daysInMonth: 31,
			throughDay: 5,
			daily: cents({1: 1000, 3: 250, 4: -300}),
			baseline: [],
		});

		expect(pace.daily).toEqual([
			{day: 1, spending: '10.00', cumulative: '10.00'},
			{day: 2, spending: '0.00', cumulative: '10.00'},
			{day: 3, spending: '2.50', cumulative: '12.50'},
			{day: 4, spending: '-3.00', cumulative: '9.50'},
			{day: 5, spending: '0.00', cumulative: '9.50'},
		]);
		expect(pace.baseline).toEqual([]);
	});

	it('averages baseline months over the whole viewed month, capping shorter months at their last day', () => {
		const pace = buildSpendingPace({
			daysInMonth: 31,
			throughDay: 18,
			daily: cents({}),
			baseline: [
				{days: 28, daily: cents({1: 100, 28: 900})},
				{days: 30, daily: cents({1: 300, 30: 50})},
				{days: 31, daily: cents({2: 200, 31: 1})},
			],
		});

		expect(pace.baseline).toHaveLength(31);
		expect(pace.baseline[0]).toEqual({day: 1, average: '1.33', low: '0.00', high: '3.00'});
		expect(pace.baseline[17]).toEqual({day: 18, average: '2.00', low: '1.00', high: '3.00'});
		expect(pace.baseline[29]).toEqual({day: 30, average: '5.17', low: '2.00', high: '10.00'});
		expect(pace.baseline[30]).toEqual({day: 31, average: '5.17', low: '2.01', high: '10.00'});
	});

	it('omits the low-high band with a single baseline month', () => {
		const pace = buildSpendingPace({
			daysInMonth: 30,
			throughDay: 30,
			daily: cents({}),
			baseline: [{days: 31, daily: cents({1: 500})}],
		});

		expect(pace.baseline[0]).toEqual({day: 1, average: '5.00', low: null, high: null});
		expect(pace.baseline).toHaveLength(30);
	});
});

describe('usual pace', () => {
	const covered = (from: string, to: string) => [{from, to}];

	it.each([
		[
			'a long history',
			covered('2024-03-09', '2026-10-14'),
			['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'],
		],
		['data from a 1st', covered('2026-07-01', '2026-10-14'), ['2026-07', '2026-08', '2026-09']],
		['data from mid-month', covered('2026-07-02', '2026-10-14'), ['2026-08', '2026-09']],
		[
			'data through a month end',
			covered('2024-03-09', '2026-09-30'),
			['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'],
		],
		[
			'data that stopped in August',
			covered('2024-03-09', '2026-08-20'),
			['2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07'],
		],
		[
			'a gap from 29 March to 1 June',
			[
				{from: '2026-01-03', to: '2026-03-28'},
				{from: '2026-06-02', to: '2026-10-14'},
			],
			['2026-02', '2026-07', '2026-08', '2026-09'],
		],
		[
			'whole months long ago',
			[
				{from: '2024-01-01', to: '2024-06-30'},
				{from: '2026-10-01', to: '2026-10-14'},
			],
			['2024-01', '2024-02', '2024-03', '2024-04', '2024-05', '2024-06'],
		],
		['no data', [], []],
	])('averages the months before this one that the data covers whole, six at most: %s', (_, days, expected) => {
		const months = completePeriodsBefore('2026-10-01', calendarGrid('month'), days, USUAL_PACE_MONTHS);
		expect(months.map((start) => start.slice(0, 7))).toEqual(expected);
	});

	it('averages the newest six complete months, each through the same day of the month', () => {
		const months = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
		const spending = new Map([
			['2026-03', cents({1: 100_000})],
			...months.map((month, index) => [month, cents({1: 1000 + index * 120, 20: 9000})] as const),
			['2026-10', cents({2: 2500, 14: 500})],
		]);

		const pace = monthPace({
			month: '2026-10',
			asOf: '2026-10-14',
			through: '2026-10-14',
			coveredDays: covered('2025-11-03', '2026-10-14'),
			spending,
		});

		expect(pace.usual).toMatchObject({months, byLastCoveredDay: '13.00', month: '103.00'});
		expect(pace.usual!.daily).toHaveLength(31);
		expect(pace.usual!.daily[13]).toEqual({day: 14, average: '13.00', low: '10.00', high: '16.00'});
		expect(pace.usual!.daily[19]).toEqual({day: 20, average: '103.00', low: '100.00', high: '106.00'});
		expect(pace.daily.at(-1)).toEqual({day: 14, spending: '5.00', cumulative: '30.00'});
	});

	it('counts whole months in the usual month, past the last day of a shorter one', () => {
		const spending = new Map([
			['2025-12', cents({10: 1000, 30: 4000})],
			['2026-01', cents({10: 2000, 31: 5000})],
		]);
		const pace = monthPace({
			month: '2026-02',
			asOf: '2026-02-12',
			through: '2026-02-12',
			coveredDays: covered('2025-12-01', '2026-02-12'),
			spending,
		});
		expect(pace.usual).toMatchObject({byLastCoveredDay: '15.00', month: '60.00'});
	});

	it('shows no usual pace under two complete months', () => {
		const spending = new Map([
			['2026-08', cents({20: 5000})],
			['2026-09', cents({3: 1000})],
			['2026-10', cents({1: 700})],
		]);
		const pace = (from: string) =>
			monthPace({
				month: '2026-10',
				asOf: '2026-10-05',
				through: '2026-10-05',
				coveredDays: covered(from, '2026-10-05'),
				spending,
			});

		expect(pace('2026-08-20').usual).toBeNull();
		expect(pace('2026-08-20').daily).toHaveLength(5);
		expect(pace('2026-08-01').usual).toMatchObject({months: ['2026-08', '2026-09'], byLastCoveredDay: '5.00'});
	});

	it('cuts this month at the last covered day, marks the days before today nothing covers, and covers none of it when that day is in an earlier month', () => {
		const spending = new Map([
			['2026-08', cents({1: 1000})],
			['2026-09', cents({1: 3000})],
			['2026-10', cents({1: 500, 15: 400, 20: 99_900})],
		]);
		const through = (day: string | null, lastCoveredDay = day) =>
			monthPace({
				month: '2026-10',
				asOf: '2026-10-19',
				through: day,
				coveredDays: lastCoveredDay ? covered('2026-08-01', lastCoveredDay) : [],
				spending,
			});

		expect(through('2026-10-15').daily).toHaveLength(15);
		expect(through('2026-10-15').daily.at(-1)).toEqual({day: 15, spending: '4.00', cumulative: '9.00'});
		expect(through('2026-10-15').uncovered).toEqual([{from: 16, to: 18}]);
		expect(through('2026-10-18').uncovered).toEqual([]);
		const gapped = monthPace({
			month: '2026-10',
			asOf: '2026-10-19',
			through: '2026-10-15',
			coveredDays: [...covered('2026-08-01', '2026-10-05'), ...covered('2026-10-09', '2026-10-15')],
			spending,
		});
		expect(gapped.daily).toHaveLength(15);
		expect(gapped.uncovered).toEqual([
			{from: 6, to: 8},
			{from: 16, to: 18},
		]);
		expect(through(null, '2026-09-30')).toEqual({
			daily: [],
			uncovered: [{from: 1, to: 18}],
			usual: expect.objectContaining({byLastCoveredDay: '0.00', month: '20.00'}),
		});
		expect(through(null).daily).toEqual([]);
	});

	it('paces a past week through its last day, its uncovered days ending there', () => {
		const pace = buildHomePace({
			grid: calendarGrid('week'),
			start: '2026-10-05',
			asOf: '2026-10-18',
			through: '2026-10-11',
			coveredDays: [...covered('2026-09-01', '2026-10-08'), ...covered('2026-10-17', '2026-10-18')],
			spending: new Map([['2026-10-05', cents({1: 500, 3: 200})]]),
		});

		expect(pace.daily).toHaveLength(7);
		expect(pace.daily.at(-1)).toEqual({day: 7, spending: '0.00', cumulative: '7.00'});
		expect(pace.uncovered).toEqual([{from: 5, to: 7}]);
	});
});

describe('compared paces', () => {
	it('adds up the month before and the month a year earlier day by day, holding a shorter one at its last total', () => {
		const {previous, lastYear} = comparedPaces(
			{grid: calendarGrid('month'), start: '2026-03-01', throughDay: 3},
			{previous: '2026-02-01', lastYear: '2025-03-01'},
			new Map([
				['2026-02-01', cents({3: 500, 28: 700})],
				['2025-03-01', cents({1: 100, 31: 900})],
			]),
		);

		expect(previous).toMatchObject({start: '2026-02-01', end: '2026-02-28', byThrough: '5.00', total: '12.00'});
		expect(previous!.daily).toHaveLength(31);
		expect(previous!.daily.slice(1, 3)).toEqual([
			{day: 2, cumulative: '0.00'},
			{day: 3, cumulative: '5.00'},
		]);
		expect(previous!.daily.at(-1)).toEqual({day: 31, cumulative: '12.00'});
		expect(lastYear).toMatchObject({start: '2025-03-01', end: '2025-03-31', byThrough: '1.00', total: '10.00'});
		expect(lastYear!.daily[0]).toEqual({day: 1, cumulative: '1.00'});
		expect(lastYear!.daily.at(-2)).toEqual({day: 30, cumulative: '1.00'});
	});

	it('compares with nothing for a period without a complete one', () => {
		expect(
			comparedPaces(
				{grid: calendarGrid('week'), start: '2026-10-12', throughDay: 0},
				{previous: null, lastYear: null},
				new Map(),
			),
		).toEqual({previous: null, lastYear: null});
	});
});
