import {bankTransactionFilterQuerySchema, bankTransactionSummaryQuerySchema, calendarDate} from '@wisp/contracts';

const validDates = ['2026-10-18', '2024-02-29', '2000-02-29', '0100-01-01'];
const invalidDates = [
	'0050-04-01',
	'0099-12-31',
	'2026-02-30',
	'2026-02-29',
	'1900-02-29',
	'2026-13-01',
	'2026-10-32',
	'2026-1-01',
	'2026-10-1',
	'2026-10-18T00:00:00.000Z',
	' 2026-10-18',
	'2026-10-18 ',
	'',
	undefined,
	null,
	20261018,
	new Date('2026-10-18T00:00:00.000Z'),
];

describe('calendar dates in requests', () => {
	it.each(validDates)('accepts the calendar date %s', (date) => {
		expect(calendarDate().safeParse(date)).toEqual({success: true, data: date});
	});

	it.each(invalidDates)('refuses %p', (date) => {
		expect(calendarDate().safeParse(date).success).toBe(false);
	});

	it.each([...validDates, ...invalidDates])('reads %p the same in the date filter and the summary', (date) => {
		const dateFilter = bankTransactionFilterQuerySchema.safeParse({date: {from: date, to: date}});
		const summary = bankTransactionSummaryQuerySchema.safeParse({month: '2026-10', asOf: date});

		expect(dateFilter.success).toBe(date == null || summary.success);
	});

	it.each(['0050-04', '2026-1', '2026-13', '2100-01'])('refuses the summary month %s', (month) => {
		const summary = bankTransactionSummaryQuerySchema.safeParse({month, asOf: '2026-10-18'});
		expect(summary.error?.issues.map(({path}) => path)).toEqual([['month']]);
	});
});
