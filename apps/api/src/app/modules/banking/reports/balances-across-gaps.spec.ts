import {formatUnits, toUnits} from '../connections/file-account-balance';
import type {CoveredPeriod} from '../transactions/imported-row-records';
import {type CurrentBalance, countBackOverCoveredDays, joinCoveredDays} from './balances-across-gaps';

type Statement = {from: string; through: string; opening?: string; closing?: string; firstPayment?: string | null};

const covered = ({from, through, opening, closing, firstPayment = from}: Statement): CoveredPeriod => ({
	from,
	through,
	firstPayment,
	opening: opening ?? null,
	stated: closing === undefined ? null : {day: through, amount: closing},
});

const NEWEST = {day: '2026-04-30', amount: '500.00'};
const APRIL = {from: '2026-04-01', through: '2026-04-30', opening: '400.00', closing: '500.00'};
const JANUARY = {from: '2026-01-01', through: '2026-01-31', opening: '10.00', closing: '90.00'};

const ROWS = [
	{day: '2026-01-10', amount: '80.00'},
	{day: '2026-04-10', amount: '100.00'},
];

function countBack(
	statements: Statement[],
	{current = NEWEST, rows = ROWS, source = 'file' as CurrentBalance['source']} = {},
) {
	return countBackOverCoveredDays(
		{day: current.day, units: toUnits(current.amount), source},
		joinCoveredDays(statements.map(covered)),
		(after, through) =>
			rows.reduce((sum, {day, amount}) => (day > after && day <= through ? sum + toUnits(amount) : sum), 0n),
	).map(({through, units}) => [through, units === null ? null : Number(formatUnits(units))]);
}

describe('countBackOverCoveredDays', () => {
	it.each<{name: string; statements: Statement[]; expected: Array<[string, number | null]>}>([
		{name: 'one statement', statements: [APRIL], expected: []},
		{
			name: 'a gap',
			statements: [JANUARY, APRIL],
			expected: [
				['2026-03-31', null],
				['2026-01-31', 90],
			],
		},
		{
			name: 'a gap across which the balances agree',
			statements: [{...JANUARY, closing: '400.00'}, APRIL],
			expected: [],
		},
		{
			name: 'a day in the gap that is covered without a balance',
			statements: [JANUARY, {from: '2026-02-10', through: '2026-02-20'}, APRIL],
			expected: [
				['2026-03-31', null],
				['2026-01-31', 90],
			],
		},
		{
			name: 'nothing stated before the gap',
			statements: [{from: '2026-01-01', through: '2026-01-31'}, APRIL],
			expected: [['2026-03-31', null]],
		},
		{
			name: 'nothing stated on covered days that lead up to a statement',
			statements: [{from: '2026-03-01', through: '2026-03-31'}, APRIL],
			expected: [],
		},
		{
			name: 'a payment missing between two days that follow each other',
			statements: [{from: '2026-01-01', through: '2026-03-31', opening: '310.00', closing: '390.00'}, APRIL],
			expected: [['2026-03-31', 390]],
		},
		{
			name: 'a balance that does not follow from its payments, on the day before a statement',
			statements: [{from: '2026-01-01', through: '2026-03-31', opening: '300.00', closing: '390.00'}, APRIL],
			expected: [],
		},
		{
			name: 'a statement without an opening balance between two that prove themselves',
			statements: [JANUARY, {from: '2026-02-01', through: '2026-03-31', closing: '390.00'}, APRIL],
			expected: [['2026-01-31', 90]],
		},
		{
			name: 'a balance without an opening one, on the day before a statement',
			statements: [{from: '2026-01-01', through: '2026-03-31', closing: '390.00'}, APRIL],
			expected: [],
		},
		{
			name: 'a balance stated before the last covered day',
			statements: [JANUARY, {from: '2026-01-31', through: '2026-02-28'}, APRIL],
			expected: [
				['2026-03-31', null],
				['2026-02-28', 90],
			],
		},
		{
			name: 'two balances of one day before a gap, of which one follows from its payments',
			statements: [{...JANUARY, closing: '70.00'}, JANUARY, APRIL],
			expected: [
				['2026-03-31', null],
				['2026-01-31', 90],
			],
		},
		{
			name: 'two balances of one day, of which one agrees',
			statements: [{...JANUARY, closing: '400.00'}, JANUARY, APRIL],
			expected: [],
		},
	])('counts back over $name, in any order', ({statements, expected}) => {
		expect(countBack(statements)).toEqual(expected);
		expect(countBack(statements.toReversed())).toEqual(expected);
	});

	it('goes on over days whose opening balance is the closing one before, whatever payment is gone', () => {
		const statements = [{...JANUARY, closing: '400.00'}, APRIL];

		expect(countBack(statements, {rows: ROWS.slice(0, 1)})).toEqual([]);
	});

	it('has no balance in a gap whose known payments do not lead from one balance to the next', () => {
		const statements = [{...JANUARY, closing: '400.00'}, APRIL];
		const rows = [...ROWS, {day: '2026-02-10', amount: '-20.00'}];

		expect(countBack(statements, {rows})).toEqual([
			['2026-03-31', null],
			['2026-01-31', 400],
		]);
	});

	it('proves a statement by its own opening balance when a bank’s last balance is the same as that', () => {
		const march = {from: '2026-03-01', through: '2026-03-31', opening: '390.00', closing: '395.00'};
		const bank = covered({from: '2026-01-01', through: '2026-02-28', closing: '390.00'});
		const blocks = joinCoveredDays([
			{...bank, stated: {...bank.stated!, byBank: 'restarts'}},
			covered(march),
			covered(APRIL),
		]);
		const booked = (after: string, through: string) =>
			toUnits(after < '2026-03-05' && through >= '2026-03-05' ? '5.00' : '0.00') +
			toUnits(after < '2026-04-10' && through >= '2026-04-10' ? '100.00' : '0.00');

		expect(
			countBackOverCoveredDays({day: NEWEST.day, units: toUnits(NEWEST.amount), source: 'file'}, blocks, booked),
		).toEqual([{through: '2026-03-31', units: toUnits('395.00')}]);
	});

	it('leaves the days before a balance entered on a statement’s last day to that statement', () => {
		expect(countBack([APRIL], {current: {...NEWEST, amount: '700.00'}, source: 'stated'})).toEqual([
			['2026-04-29', 500],
		]);
	});

	it.each(['400.00', undefined])(
		'restarts from a bank’s booked balance when the entered one agrees only with its shown one, over a statement opening at %s',
		(opening) => {
			const bank = covered({from: '2026-01-01', through: '2026-02-28', closing: '420.00'});
			const booked = {...bank, stated: {...bank.stated!, byBank: 'restarts' as const}};
			const shown = {...bank, stated: {day: '2026-02-28', amount: '400.00', byBank: 'confirms' as const}};
			const current = {day: '2026-05-20', units: toUnits('500.00'), source: 'stated' as const};
			const blocks = joinCoveredDays([booked, shown, covered({...APRIL, opening})]);
			const april = (after: string, through: string) =>
				toUnits(after < '2026-04-10' && through >= '2026-04-10' ? '100.00' : '0.00');

			expect(countBackOverCoveredDays(current, blocks, april)).toEqual([
				{through: '2026-03-31', units: null},
				{through: '2026-02-28', units: toUnits('420.00')},
			]);
		},
	);

	it('goes on from a newer balance over a statement that does not follow from its payments', () => {
		const current = {day: '2026-05-20', amount: '800.00'};

		expect(countBack([{...APRIL, opening: '410.00'}], {current})).toEqual([]);
	});

	it('takes a statement’s own balance from its last day back when a newer balance does not agree', () => {
		const current = {day: '2026-05-20', amount: '800.00'};

		expect(countBack([APRIL], {current})).toEqual([['2026-04-30', 500]]);
	});
});
