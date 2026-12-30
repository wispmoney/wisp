import {type BalanceHistory, knownDays} from './known-days';

const LAST = '2026-11-20';
const of = (first: string, ...stretches: Array<[through: string, amount: string | null]>): BalanceHistory => ({
	first,
	stretches: stretches.map(([through, amount]) => ({through, amount})),
});

describe('knownDays', () => {
	it.each<[string, BalanceHistory[], [string, string] | null]>([
		['one account from its first day', [of('2026-11-16')], ['2026-11-16', LAST]],
		['the first of two', [of('2026-11-16'), of('2026-09-01')], ['2026-09-01', LAST]],
		[
			'two statements around a gap',
			[of('2026-11-02', ['2026-11-05', '1.00'], ['2026-11-14', null])],
			['2026-11-02', LAST],
		],
		['a history that starts unknown', [of('2026-11-02', ['2026-11-14', null])], ['2026-11-15', LAST]],
		[
			'two accounts unknown one after the other',
			[of('2026-11-02', ['2026-11-14', null]), of('2026-11-10', ['2026-11-17', null])],
			['2026-11-18', LAST],
		],
		[
			'a second account unknown at the end',
			[of('2026-11-02'), of('2026-11-10', ['2026-11-12', '1.00'], ['2026-11-30', null])],
			['2026-11-02', '2026-11-12'],
		],
		['a single day', [of(LAST)], [LAST, LAST]],
		['only days after the last', [of('2026-11-21')], null],
		['only unknown days', [of('2026-11-02', ['2026-11-30', null])], null],
		['no account', [], null],
	])('gives %s', (_, accounts, days) => {
		expect(knownDays(accounts, LAST)).toEqual(days && {from: days[0], to: days[1]});
	});
});
