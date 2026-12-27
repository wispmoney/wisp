import {type StatedBalance, oneBalancePerDay} from './stated-balances';

const stated = (day: string, amount: string, from: string | null, opening: string | null = null): StatedBalance => ({
	bankAccountId: 'one',
	day,
	amount,
	from,
	opening,
	reportedByBank: false,
});

describe('oneBalancePerDay', () => {
	it.each([
		{
			name: 'the later statement’s of two amounts stated for one day',
			given: [
				stated('2026-01-31', '5.00', '2026-01-01', '1.00'),
				stated('2026-01-31', '9.00', '2026-01-31', '7.00'),
			],
			kept: [stated('2026-01-31', '9.00', '2026-01-31', '7.00')],
		},
		{
			name: 'the start of the longest statement that states an amount',
			given: [
				stated('2026-01-31', '5.00', '2026-01-20', '4.00'),
				stated('2026-01-31', '5.00', '2026-01-01', '1.00'),
				stated('2026-01-31', '5.00', null),
			],
			kept: [stated('2026-01-31', '5.00', '2026-01-01', '1.00')],
		},
		{
			name: 'no balance from the middle of a day that a later statement holds too',
			given: [stated('2026-01-31', '5.00', '2026-01-01'), stated('2026-02-28', '9.00', '2026-01-31')],
			kept: [stated('2026-02-28', '9.00', '2026-01-31')],
		},
		{
			name: 'both of two statements that share days when the earlier states its opening balance',
			given: [stated('2026-01-31', '5.00', '2026-01-01', '1.00'), stated('2026-02-28', '9.00', '2026-01-15')],
			kept: [stated('2026-01-31', '5.00', '2026-01-01', '1.00'), stated('2026-02-28', '9.00', '2026-01-15')],
		},
	])('keeps $name, in any order', ({given, kept}) => {
		for (const order of [given, given.toReversed()])
			expect(oneBalancePerDay(order).sort((a, b) => a.day.localeCompare(b.day))).toEqual(kept);
	});
});
