import {readRemovedBankPeriods, withoutPeriods} from './removed-bank-periods';

const JUNE = {from: '2025-06-01', through: '2025-06-30', lastBalance: '900.00', firstBalance: '880.00'};
const SETTLED_JUNE = {from: '2025-06-01', through: '2025-06-30', lastBalance: '900.00'};
const WITHOUT_BALANCE = {from: '2025-06-01', through: '2025-06-30', lastBalance: null};

describe('readRemovedBankPeriods', () => {
	it.each([
		{name: 'nothing stored', stored: null, read: []},
		{name: 'something other than a list', stored: {from: '2025-06-01'}, read: []},
		{name: 'entries that are no period', stored: [null, 7, 'June', {}, JUNE], read: [JUNE]},
		{name: 'a period that ends before it starts', stored: [{...JUNE, from: '2025-07-01'}], read: []},
		{name: 'a day that does not exist', stored: [{...JUNE, through: '2025-13-40'}], read: []},
		{name: 'a day its month does not have', stored: [{...JUNE, from: '2025-02-30'}], read: []},
		{
			name: 'a day of which only the balance was fetched',
			stored: [{...SETTLED_JUNE, onlyBalance: true}],
			read: [{...SETTLED_JUNE, onlyBalance: true}],
		},
		{name: 'a period without a balance', stored: [WITHOUT_BALANCE], read: [WITHOUT_BALANCE]},
		{
			name: 'a balance that is no number',
			stored: [{...SETTLED_JUNE, lastBalance: 'many'}],
			read: [WITHOUT_BALANCE],
		},
		{
			name: 'a first balance that is no number',
			stored: [{...JUNE, firstBalance: 880}],
			read: [SETTLED_JUNE],
		},
	])('reads $name', ({stored, read}) => {
		expect(readRemovedBankPeriods(stored)).toEqual(read);
	});
});

describe('withoutPeriods', () => {
	it('takes each period off once, and leaves an equal one that was there already', () => {
		expect(withoutPeriods([JUNE, WITHOUT_BALANCE, JUNE], [JUNE])).toEqual([JUNE, WITHOUT_BALANCE]);
	});

	it('takes off a period whose first balance is gone', () => {
		expect(withoutPeriods([WITHOUT_BALANCE, SETTLED_JUNE], [JUNE])).toEqual([WITHOUT_BALANCE]);
	});

	it('leaves the periods as they are when the one to take off is not among them', () => {
		expect(withoutPeriods([WITHOUT_BALANCE], [JUNE])).toEqual([WITHOUT_BALANCE]);
	});
});
