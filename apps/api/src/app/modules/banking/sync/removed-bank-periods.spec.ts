import {readRemovedBankPeriods, withoutPeriods} from './removed-bank-periods';

const BOOKED = {amount: '900.00', day: '2025-06-30', booked: true};
const JUNE = {from: '2025-06-01', through: '2025-06-30', balances: [BOOKED]};
const WITHOUT_BALANCE = {from: '2025-06-01', through: '2025-06-30', balances: []};

describe('readRemovedBankPeriods', () => {
	it.each([
		{name: 'nothing stored', stored: null, read: []},
		{name: 'something other than a list', stored: {from: '2025-06-01'}, read: []},
		{name: 'entries that are no period', stored: [null, 7, 'June', {}, JUNE], read: [JUNE]},
		{name: 'a period that ends before it starts', stored: [{...JUNE, from: '2025-07-01'}], read: []},
		{name: 'a day that does not exist', stored: [{...JUNE, through: '2025-13-40'}], read: []},
		{name: 'a day its month does not have', stored: [{...JUNE, from: '2025-02-30'}], read: []},
		{
			name: 'a balance of a day its month does not have, next to a sound one',
			stored: [{...JUNE, balances: [{...BOOKED, day: '2025-02-30'}, BOOKED]}],
			read: [JUNE],
		},
		{name: 'a period without a balance', stored: [WITHOUT_BALANCE], read: [WITHOUT_BALANCE]},
		{
			name: 'a balance whose amount is no number',
			stored: [{...JUNE, balances: [{...BOOKED, amount: 'many'}]}],
			read: [WITHOUT_BALANCE],
		},
		{
			name: 'a balance that does not say whether it is booked',
			stored: [{...JUNE, balances: [{amount: '900.00', day: '2025-06-30'}]}],
			read: [WITHOUT_BALANCE],
		},
	])('reads $name', ({stored, read}) => {
		expect(readRemovedBankPeriods(stored)).toEqual(read);
	});
});

describe('withoutPeriods', () => {
	it('takes each period off once, and leaves an equal one that was there already', () => {
		expect(withoutPeriods([JUNE, WITHOUT_BALANCE, JUNE], [JUNE])).toEqual([JUNE, WITHOUT_BALANCE]);
	});

	it('leaves the periods as they are when the one to take off is not among them', () => {
		expect(withoutPeriods([WITHOUT_BALANCE], [JUNE])).toEqual([WITHOUT_BALANCE]);
	});
});
