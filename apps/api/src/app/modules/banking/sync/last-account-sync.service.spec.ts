import {balanceDay} from './last-account-sync.service';

describe('balanceDay', () => {
	const SYNCED_THROUGH = '2020-03-02';
	const CHANGED = new Date('2020-03-01T12:00:00Z');

	it.each([
		{type: 'ITBD', changed: CHANGED, refersTo: '2020-02-28', expected: '2020-03-01'},
		{type: 'ITBD', changed: null, refersTo: '2020-02-28', expected: '2020-02-28'},
		{type: 'ITBD', changed: null, refersTo: null, expected: SYNCED_THROUGH},
		{type: 'CLBD', changed: CHANGED, refersTo: '2020-02-29', expected: '2020-02-29'},
		{type: 'closing_booked', changed: CHANGED, refersTo: null, expected: '2020-03-01'},
		{type: 'OPBD', changed: CHANGED, refersTo: '2020-03-02', expected: '2020-03-01'},
		{type: 'FWAV', changed: null, refersTo: '2020-03-09', expected: SYNCED_THROUGH},
		{type: 'ITAV', changed: new Date('2020-02-29T23:30:00Z'), refersTo: null, expected: '2020-03-01'},
	])('is $expected for $type changed at $changed that refers to $refersTo', ({type, changed, refersTo, expected}) => {
		const balance = {balanceType: type, lastChangeDateTime: changed, referenceDate: refersTo};
		expect(balanceDay(balance, SYNCED_THROUGH)).toBe(expected);
	});
});
