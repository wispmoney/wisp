import {allowanceOn, refillDateFor} from './ai-allowance';

const FREE = {max: 10_000, dailyRefill: 50};
const SUBSCRIBER = {max: 20_000, dailyRefill: 100};

describe('allowanceOn', () => {
	it.each([
		['an account that never used any is full', null, FREE, '2026-12-04', 10_000],
		['the day it was used it has what was left', {balance: 120, updatedOn: '2026-12-04'}, FREE, '2026-12-04', 120],
		['each day adds the daily refill', {balance: 120, updatedOn: '2026-12-04'}, FREE, '2026-12-07', 270],
		['the refill stops at the maximum', {balance: 9_980, updatedOn: '2026-12-04'}, FREE, '2026-12-05', 10_000],
		['a day before its last use adds nothing', {balance: 120, updatedOn: '2026-12-04'}, FREE, '2026-12-03', 120],
		['a month boundary counts its days', {balance: 0, updatedOn: '2027-01-30'}, FREE, '2027-02-02', 150],
		['February ends after its 28 days', {balance: 0, updatedOn: '2027-02-28'}, FREE, '2027-03-01', 50],
		['a year boundary counts its days', {balance: 0, updatedOn: '2026-12-31'}, SUBSCRIBER, '2027-01-01', 100],
		['a long pause refills to the maximum', {balance: 0, updatedOn: '2025-01-01'}, FREE, '2026-12-04', 10_000],
		['a subscriber refills at its own rate', {balance: 0, updatedOn: '2026-12-01'}, SUBSCRIBER, '2026-12-04', 300],
		[
			'a free account that subscribes keeps its balance and refills at the new rate up to the new maximum',
			{balance: 9_950, updatedOn: '2026-12-01'},
			SUBSCRIBER,
			'2026-12-04',
			10_250,
		],
		[
			'a subscriber that becomes free keeps its balance up to the free maximum',
			{balance: 15_000, updatedOn: '2026-12-04'},
			FREE,
			'2026-12-04',
			10_000,
		],
	])('%s', (_name, stored, size, today, expected) => {
		expect(allowanceOn(stored, size, today)).toBe(expected);
	});
});

describe('refillDateFor', () => {
	it.each([
		['the first row past the allowance fits tomorrow', 0, FREE, '2026-12-04', '2026-12-05'],
		['the last row of the first refill fits tomorrow', 49, FREE, '2026-12-04', '2026-12-05'],
		['the next row fits the day after', 50, FREE, '2026-12-04', '2026-12-06'],
		['a subscriber row fits by the larger refill', 150, SUBSCRIBER, '2026-12-04', '2026-12-06'],
		['the date crosses a month boundary', 120, FREE, '2027-01-30', '2027-02-02'],
	])('%s', (_name, position, size, today, expected) => {
		expect(refillDateFor(position, size, today)).toBe(expected);
	});
});
