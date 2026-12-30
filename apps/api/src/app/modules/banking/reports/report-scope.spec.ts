import type {DateRange} from '@wisp/contracts';

import {calendarGrid} from './calendar';
import {commonDayReport, usualPeriodStarts} from './report-scope';

const AS_OF = '2026-10-18';
const OCTOBER = {start: '2026-10-01', end: '2026-10-31'};

const account = (bankAccountId: string, ...ranges: Array<[from: string, to: string]>) => ({
	bankAccountId,
	ranges: ranges.map(([from, to]): DateRange => ({from, to})),
});
const current = account('current', ['2026-01-01', '2026-10-18']);

describe('common covered day', () => {
	it.each([
		[
			'the late bank ends it',
			[current, account('late', ['2026-01-01', '2026-10-14'])],
			'2026-10-14',
			'2026-10-14',
			['late'],
			[],
			false,
		],
		['nobody is behind', [current], '2026-10-18', '2026-10-18', [], [], false],
		[
			'35 days behind still ends it',
			[current, account('late', ['2026-01-01', '2026-09-13'])],
			'2026-09-13',
			null,
			['late'],
			[],
			false,
		],
		[
			'36 days behind does not',
			[current, account('stale', ['2026-01-01', '2026-09-12'])],
			'2026-10-18',
			'2026-10-18',
			[],
			['stale'],
			false,
		],
		[
			'an account without data does not',
			[current, account('empty')],
			'2026-10-18',
			'2026-10-18',
			[],
			['empty'],
			false,
		],
		[
			'every account is out of date, so the newest of their days ends it',
			[account('old', ['2026-01-01', '2026-05-31']), account('older', ['2026-01-01', '2026-03-31'])],
			'2026-05-31',
			null,
			['old'],
			['old', 'older'],
			true,
		],
		['no account has data', [account('empty')], null, null, [], ['empty'], true],
	])('%s', (_name, accounts, day, through, heldBackBy, outOfDate, allOutOfDate) => {
		const report = commonDayReport(accounts, AS_OF);
		const scope = report.describe(OCTOBER);

		expect(report.lastCoveredDay).toBe(day);
		expect(report.allOutOfDate).toBe(allOutOfDate);
		expect(report.count(OCTOBER)).toMatchObject({through, covered: through !== null});
		expect(scope.heldBackBy.map(({bankAccountId}) => bankAccountId)).toEqual(heldBackBy);
		expect(scope.outOfDate.map(({bankAccountId}) => bankAccountId)).toEqual(outOfDate);
	});

	it('counts a past period to its end when every account covers it', () => {
		const report = commonDayReport([current, account('late', ['2026-01-01', '2026-10-14'])], AS_OF);

		expect(report.describe({start: '2026-09-01', end: '2026-09-30'})).toMatchObject({
			through: '2026-09-30',
			heldBackBy: [],
		});
	});

	it.each([
		['is over before the first day of data', [account('new', ['2026-11-02', '2026-11-05'])]],
		['lies inside a gap', [account('gapped', ['2026-01-01', '2026-09-20'], ['2026-11-01', '2026-11-05'])]],
	])('counts a period that %s to its end and says no day of it is covered', (_name, accounts) => {
		expect(commonDayReport(accounts, '2026-11-05').count(OCTOBER)).toMatchObject({
			through: '2026-10-31',
			covered: false,
		});
	});

	it('counts a past period to its end after a stale account stops, without missing days', () => {
		const report = commonDayReport(
			[account('stale', ['2026-01-01', '2026-06-20']), account('new', ['2026-08-01', '2026-10-18'])],
			AS_OF,
		);

		expect(report.count({start: '2026-06-01', end: '2026-06-30'})).toMatchObject({
			through: '2026-06-30',
			covered: true,
			missingDays: [],
		});
	});

	it('names missing days at the end and at the start of a past period and compares neither', () => {
		const report = commonDayReport([account('gapped', ['2026-01-01', '2026-08-24'], ['2026-09-06', AS_OF])], AS_OF);

		expect(report.count({start: '2026-08-01', end: '2026-08-31'})).toEqual({
			through: '2026-08-31',
			covered: true,
			comparableDays: [],
			missingDays: [{bankAccountId: 'gapped', from: '2026-08-25', to: '2026-08-31'}],
		});
		expect(report.count({start: '2026-09-01', end: '2026-09-30'})).toEqual({
			through: '2026-09-30',
			covered: true,
			comparableDays: [],
			missingDays: [{bankAccountId: 'gapped', from: '2026-09-01', to: '2026-09-05'}],
		});
	});

	it('names every missing day up to the end when the period has no start', () => {
		const report = commonDayReport([account('gapped', ['2026-01-01', '2026-08-24'], ['2026-09-06', AS_OF])], AS_OF);

		expect(report.count({start: null, end: '2026-09-30'})).toMatchObject({
			through: '2026-09-30',
			covered: true,
			missingDays: [{bankAccountId: 'gapped', from: '2026-08-25', to: '2026-09-05'}],
		});
	});

	it('names the missing days inside the period, not those before an account starts or after a stale one stops', () => {
		const report = commonDayReport(
			[
				account('gapped', ['2026-01-01', '2026-10-03'], ['2026-10-07', '2026-10-18']),
				account('new', ['2026-10-05', '2026-10-18']),
				account('stale', ['2026-01-01', '2026-06-10'], ['2026-06-15', '2026-07-20']),
			],
			AS_OF,
		);

		expect(report.describe(OCTOBER)).toMatchObject({
			through: '2026-10-18',
			missingDays: [{bankAccountId: 'gapped', from: '2026-10-04', to: '2026-10-06'}],
		});
		expect(report.describe({start: '2026-07-01', end: '2026-08-31'}).missingDays).toEqual([]);
		expect(report.describe({start: '2026-10-05', end: '2026-10-31'}).missingDays).toEqual([
			{bankAccountId: 'gapped', from: '2026-10-05', to: '2026-10-06'},
		]);
	});

	it('cuts missing days at the last day counted, and names none in a period after it', () => {
		const report = commonDayReport(
			[
				account('late', ['2026-01-01', '2026-09-30']),
				account('gapped', ['2026-01-01', '2026-09-24'], ['2026-10-06', '2026-10-18']),
			],
			AS_OF,
		);

		expect(report.describe({start: '2026-09-01', end: '2026-09-30'}).missingDays).toEqual([
			{bankAccountId: 'gapped', from: '2026-09-25', to: '2026-09-30'},
		]);
		expect(report.describe(OCTOBER)).toMatchObject({through: null, missingDays: []});
	});

	it('marks an account new while it starts inside the report or after the oldest compared period starts', () => {
		const report = commonDayReport([current, account('new', ['2026-08-10', '2026-10-18'])], AS_OF);
		const names = (...args: Parameters<typeof report.describe>) =>
			report.describe(...args).newAccounts.map(({bankAccountId}) => bankAccountId);

		expect(names(OCTOBER)).toEqual([]);
		expect(names(OCTOBER, '2026-08-01')).toEqual(['new']);
		expect(names(OCTOBER, '2026-08-10')).toEqual([]);
		expect(names({start: '2026-07-01', end: '2026-07-31'}, '2026-03-01')).toEqual([]);
	});

	describe('what a month says about each kind of account beside a current one', () => {
		const SEPTEMBER = {start: '2026-09-01', end: '2026-09-30'};
		const NOTHING = {new: '', later: '', heldBackBy: '', outOfDate: '', missing: ''};
		type Said = Partial<typeof NOTHING> & {period?: typeof OCTOBER; oldest?: string; through?: string};
		const starts = (accounts: {bankAccountId: string; coveredFrom: string}[]) =>
			accounts.map(({bankAccountId, coveredFrom}) => `${bankAccountId} ${coveredFrom}`).join();

		it.each([
			['one that covers it all', [current], {}],
			['one that starts before it', [current, account('A', ['2026-08-10', AS_OF])], {}],
			['one that starts on its first day', [current, account('A', ['2026-10-01', AS_OF])], {}],
			['one that starts inside it', [current, account('A', ['2026-10-05', AS_OF])], {new: 'A 2026-10-05'}],
			[
				'two that start inside it',
				[current, account('A', ['2026-10-05', AS_OF]), account('B', ['2026-10-07', AS_OF])],
				{new: 'A 2026-10-05,B 2026-10-07'},
			],
			['one that starts inside it alone', [account('A', ['2026-10-05', AS_OF])], {new: 'A 2026-10-05'}],
			[
				'one with a day missing inside it',
				[current, account('A', ['2026-01-01', '2026-10-03'], ['2026-10-05', AS_OF])],
				{missing: 'A 2026-10-04 2026-10-04'},
			],
			[
				'one with days missing across its first day',
				[current, account('A', ['2026-01-01', '2026-09-20'], ['2026-10-05', AS_OF])],
				{missing: 'A 2026-10-01 2026-10-04'},
			],
			[
				'one with days missing before it',
				[current, account('A', ['2026-01-01', '2026-08-20'], ['2026-09-05', AS_OF])],
				{},
			],
			[
				'one with every day of it missing',
				[current, account('A', ['2026-01-01', '2026-08-20'], ['2026-10-05', AS_OF])],
				{period: SEPTEMBER, through: '2026-09-30', missing: 'A 2026-09-01 2026-09-30'},
			],
			[
				'one with days missing across its last day',
				[current, account('A', ['2026-01-01', '2026-09-24'], ['2026-10-05', AS_OF])],
				{period: SEPTEMBER, through: '2026-09-30', missing: 'A 2026-09-25 2026-09-30'},
			],
			[
				'one with days missing twice inside it',
				[
					current,
					account('A', ['2026-01-01', '2026-10-03'], ['2026-10-05', '2026-10-08'], ['2026-10-11', AS_OF]),
				],
				{missing: 'A 2026-10-04 2026-10-04,A 2026-10-09 2026-10-10'},
			],
			[
				'one that starts in an earlier period it is compared with',
				[current, account('A', ['2026-08-10', AS_OF])],
				{oldest: '2026-07-01', new: 'A 2026-08-10'},
			],
			[
				'one that starts in an earlier period it is compared with and has a day missing inside it',
				[current, account('A', ['2026-08-10', '2026-10-03'], ['2026-10-05', AS_OF])],
				{oldest: '2026-07-01', new: 'A 2026-08-10', missing: 'A 2026-10-04 2026-10-04'},
			],
			[
				'one that starts inside it and has a day missing',
				[current, account('A', ['2026-10-05', '2026-10-08'], ['2026-10-10', AS_OF])],
				{new: 'A 2026-10-05', missing: 'A 2026-10-09 2026-10-09'},
			],
			[
				'one that ends inside it',
				[current, account('A', ['2026-01-01', '2026-10-10'])],
				{through: '2026-10-10', heldBackBy: 'A'},
			],
			[
				'one that ends inside it and one that starts after that day',
				[current, account('A', ['2026-01-01', '2026-10-10']), account('B', ['2026-10-15', AS_OF])],
				{through: '2026-10-10', heldBackBy: 'A', later: 'B 2026-10-15'},
			],
			[
				'one that ends inside it and one that starts on that day',
				[current, account('A', ['2026-01-01', '2026-10-10']), account('B', ['2026-10-10', AS_OF])],
				{through: '2026-10-10', heldBackBy: 'A', new: 'B 2026-10-10'},
			],
			[
				'one that ends inside it before a missing day of another',
				[
					current,
					account('A', ['2026-01-01', '2026-10-10']),
					account('B', ['2026-01-01', '2026-10-12'], ['2026-10-14', AS_OF]),
				],
				{through: '2026-10-10', heldBackBy: 'A'},
			],
			['one that ended long ago', [current, account('A', ['2026-01-01', '2026-06-20'])], {outOfDate: 'A'}],
			['one without any data', [current, account('A')], {outOfDate: 'A'}],
		])('%s', (_kind, accounts, {period = OCTOBER, oldest, through = AS_OF, ...said}: Said) => {
			const scope = commonDayReport(accounts, AS_OF).describe(period, oldest);

			expect({
				through: scope.through,
				new: starts(scope.newAccounts),
				later: starts(scope.laterAccounts),
				heldBackBy: scope.heldBackBy.map(({bankAccountId}) => bankAccountId).join(),
				outOfDate: scope.outOfDate.map(({bankAccountId}) => bankAccountId).join(),
				missing: scope.missingDays.map(({bankAccountId, from, to}) => `${bankAccountId} ${from} ${to}`).join(),
			}).toEqual({...NOTHING, through, ...said});
		});
	});

	it('tells an account that starts after the last day counted apart from the new ones', () => {
		const report = commonDayReport(
			[account('late', ['2026-01-01', '2026-10-14']), account('new', ['2026-10-16', '2026-10-18'])],
			AS_OF,
		);

		expect(report.describe(OCTOBER)).toMatchObject({
			through: '2026-10-14',
			newAccounts: [],
			laterAccounts: [{bankAccountId: 'new', coveredFrom: '2026-10-16'}],
		});
		expect(report.describe({start: '2026-09-01', end: '2026-09-30'})).toMatchObject({
			newAccounts: [],
			laterAccounts: [{bankAccountId: 'new', coveredFrom: '2026-10-16'}],
		});
		expect(report.describe({start: '2026-11-01', end: '2026-11-30'})).toMatchObject({
			through: null,
			newAccounts: [],
			laterAccounts: [{bankAccountId: 'new', coveredFrom: '2026-10-16'}],
		});
	});
});

describe('earlier months usual averages', () => {
	const SIX_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
	const split = [account('stale', ['2026-02-01', '2026-06-10']), account('new', ['2026-08-20', AS_OF])];

	it.each([
		['one account that covers them all', [current], [], [], SIX_MONTHS],
		['a new account beside it', [current, account('new', ['2026-08-10', '2026-10-18'])], [], [], SIX_MONTHS],
		[
			'an abandoned account beside it',
			[current, account('stale', ['2026-01-01', '2026-06-10'])],
			[],
			[],
			SIX_MONTHS,
		],
		[
			'an earlier gap takes its month out',
			[current, account('gapped', ['2026-01-01', '2026-07-09'], ['2026-07-20', '2026-10-18'])],
			[],
			[],
			['2026-03', '2026-04', '2026-05', '2026-06', '2026-08', '2026-09'],
		],
		['data that starts mid-month', [account('only', ['2026-07-02', '2026-10-18'])], [], [], ['2026-08', '2026-09']],
		[
			'a month one account ends in and another starts in',
			[account('stale', ['2026-06-01', '2026-07-10']), account('new', ['2026-07-20', '2026-10-18'])],
			[],
			[],
			['2026-06', '2026-07', '2026-08', '2026-09'],
		],
		[
			'a month between two accounts that stores nothing is unknown',
			split,
			[],
			['2026-07'],
			['2026-03', '2026-04', '2026-05', '2026-06', '2026-08', '2026-09'],
		],
		['a month between two accounts that stores a transaction', split, ['2026-07'], ['2026-07'], SIX_MONTHS],
		[
			'a month that stores a transaction before the first month covered whole',
			[account('stale', ['2026-06-20', '2026-06-25']), account('new', ['2026-08-01', '2026-10-18'])],
			['2026-07'],
			['2026-07'],
			['2026-07', '2026-08', '2026-09'],
		],
		[
			'a gap inside the period itself',
			[account('gapped', ['2026-01-01', '2026-10-03'], ['2026-10-07', '2026-10-18'])],
			[],
			[],
			[],
		],
		['a single complete month is too few', [account('only', ['2026-08-02', '2026-10-18'])], [], [], []],
		[
			'an uncovered month older than the six needed is not asked about',
			[
				account('oldest', ['2025-01-01', '2025-03-31']),
				account('older', ['2025-06-01', '2026-06-30']),
				account('new', ['2026-08-01', AS_OF]),
			],
			[],
			['2026-07'],
			['2026-03', '2026-04', '2026-05', '2026-06', '2026-08', '2026-09'],
		],
	])('%s', async (_name, accounts, stored, expectedLookup, months) => {
		const asked: Array<readonly string[]> = [];
		const findStored = async (periods: readonly DateRange[]) => {
			asked.push(periods.map(({from}) => from.slice(0, 7)));
			return new Set(stored.map((month) => `${month}-01`));
		};

		const starts = await usualPeriodStarts(
			commonDayReport(accounts, AS_OF),
			calendarGrid('month'),
			'2026-10-01',
			findStored,
		);
		expect(starts.map((start) => start.slice(0, 7))).toEqual(months);
		expect(asked).toEqual(expectedLookup.length > 0 ? [expectedLookup] : []);
	});
});
