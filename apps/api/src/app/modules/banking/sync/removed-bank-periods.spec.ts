import {readRemovedBankPeriods, settledPeriods, withoutPeriods} from './removed-bank-periods';

const JUNE = {
	from: '2025-06-01',
	through: '2025-06-30',
	shown: {amount: '880.00', holdsPending: true},
	settled: {amount: '900.00', holdsPending: false},
	removedAt: '2025-07-02T10:00:00.000Z',
	holdsCurrent: true,
};
const WITHOUT_BALANCE = {...JUNE, shown: null, settled: null};
const LATER_REMOVAL = {...JUNE, removedAt: '2025-07-02T10:00:00.001Z'};

describe('readRemovedBankPeriods', () => {
	it.each([
		{name: 'nothing stored', stored: null, read: []},
		{name: 'something other than a list', stored: {from: '2025-06-01'}, read: []},
		{name: 'entries that are no period', stored: [null, 7, 'June', {}, JUNE], read: [JUNE]},
		{name: 'a period that ends before it starts', stored: [{...JUNE, from: '2025-07-01'}], read: []},
		{name: 'a day that does not exist', stored: [{...JUNE, through: '2025-13-40'}], read: []},
		{name: 'a day its month does not have', stored: [{...JUNE, from: '2025-02-30'}], read: []},
		{name: 'a removal without a time', stored: [{...JUNE, removedAt: '2025-07-02'}], read: []},
		{
			name: 'a day of which only the balance was fetched',
			stored: [{...JUNE, from: null}],
			read: [{...JUNE, from: null}],
		},
		{name: 'a period without a balance', stored: [WITHOUT_BALANCE], read: [WITHOUT_BALANCE]},
		{
			name: 'balances that are no number',
			stored: [{...JUNE, shown: {amount: 'many', holdsPending: true}, settled: 900}],
			read: [WITHOUT_BALANCE],
		},
		{
			name: 'an entry that does not say whether it holds the current balance',
			stored: [{...JUNE, holdsCurrent: 'yes'}],
			read: [{...JUNE, holdsCurrent: false}],
		},
	])('reads $name', ({stored, read}) => {
		expect(readRemovedBankPeriods(stored)).toEqual(read);
	});
});

describe('withoutPeriods', () => {
	it('takes each period off once, and leaves an equal one that was there already', () => {
		expect(withoutPeriods([JUNE, WITHOUT_BALANCE, JUNE], [JUNE])).toEqual([JUNE, WITHOUT_BALANCE]);
	});

	it('takes off a period that gave up the current balance', () => {
		expect(withoutPeriods([WITHOUT_BALANCE, ...settledPeriods([JUNE])], [JUNE])).toEqual([WITHOUT_BALANCE]);
	});

	it('leaves periods of the same days with another shown balance or another removal', () => {
		const others = [{...JUNE, shown: {amount: '870.00', holdsPending: true}}, LATER_REMOVAL];

		expect(withoutPeriods(others, [JUNE])).toEqual(others);
	});
});
