import {MAY_TO_OCT, monthly, payment} from '../../../../../test/fixtures/recurring-candidate.fixture';
import {
	type RecurringCandidate,
	detectRecurringSeries,
	detectUndatedRecurringSeries,
	expectedDatesThrough,
	outsideMissingDays,
} from './recurring-series-detection';

const TODAY = '2026-10-17';

describe('detectRecurringSeries', () => {
	it('recurring continuity: a payment on the predicted current date is not another restart', () => {
		const previous = monthly(3, ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'], '16.00');
		const current = ['2026-07-15', '2026-08-11', '2026-09-09', '2026-10-07'].map((date) =>
			payment(date, '17.00', {bankAccountId: 'account-2'}),
		);
		const rows = [...previous, ...current].map((row) => ({
			...row,
			recurringPayeeKey: 'EXPENSE:automatic-recurring:example-membership',
		}));
		const [before] = detectRecurringSeries(rows, TODAY);
		expect(before.nextExpectedDate).toBe('2026-11-10');
		const next = payment('2026-11-10', '17.00', {
			bankAccountId: 'account-2',
			recurringPayeeKey: 'EXPENSE:automatic-recurring:example-membership',
		});

		expect(detectRecurringSeries([...rows, next], '2026-11-11')).toEqual([
			expect.objectContaining({
				key: before.key,
				transactionIds: [...rows, next].map(({id}) => id),
				restartTransactionIds: before.restartTransactionIds,
				monthlyEquivalent: 1700n,
			}),
		]);
	});

	it('recurring continuity: retains the current account stream anchor when an account is reused', () => {
		const first = monthly(3, ['2026-01', '2026-02', '2026-03'], '24.00');
		const middle = monthly(15, ['2026-04', '2026-05', '2026-06'], '24.00', {bankAccountId: 'account-2'});
		const returned = ['2026-07-15', '2026-08-11', '2026-09-09', '2026-10-07'].map((date) => payment(date, '24.00'));
		const rows = [...first, ...middle, ...returned].map((row) => ({
			...row,
			recurringPayeeKey: 'EXPENSE:automatic-recurring:example-membership',
		}));

		expect(detectRecurringSeries([...first, ...returned], '2026-11-10')[0]).toMatchObject({
			nextExpectedDate: '2026-11-07',
			status: 'ACTIVE',
			flags: ['LATE'],
		});
		expect(detectRecurringSeries(rows, '2026-11-10')).toEqual([
			expect.objectContaining({
				transactionIds: rows.map(({id}) => id),
				nextExpectedDate: '2026-11-07',
				status: 'ACTIVE',
				flags: ['LATE'],
			}),
		]);
	});

	it('recurring continuity: joins one subscription moving accounts', () => {
		const rows = [
			...monthly(3, MAY_TO_OCT.slice(0, 3), '24.00', {bankAccountId: 'account-1'}),
			...monthly(3, MAY_TO_OCT.slice(3), '24.00', {bankAccountId: 'account-2'}),
		].map((row) => ({...row, recurringPayeeKey: 'EXPENSE:automatic-recurring:example-membership'}));

		expect(detectRecurringSeries(rows, TODAY)).toEqual([
			expect.objectContaining({
				transactionIds: rows.map(({id}) => id),
				monthlyEquivalent: 2400n,
				nextExpectedDate: '2026-11-03',
				status: 'ACTIVE',
			}),
		]);
	});

	it('recurring continuity: does not hide a short simultaneous plan inside a long history', () => {
		const months = Array.from(
			{length: 60},
			(_, index) => `${2020 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`,
		);
		const older = monthly(3, months, '24.00', {bankAccountId: 'account-1'});
		const parallel = monthly(11, months.slice(-3), '24.00', {bankAccountId: 'account-2'});
		const rows = [...older, ...parallel].map((row) => ({
			...row,
			recurringPayeeKey: 'EXPENSE:automatic-recurring:example-membership',
		}));

		const result = detectRecurringSeries(rows, TODAY);
		expect(result).toHaveLength(2);
		expect(result.map(({transactionIds}) => transactionIds)).toEqual([
			older.map(({id}) => id),
			parallel.map(({id}) => id),
		]);
	});

	it('recurring continuity: links a continuing history alongside an independent plan', () => {
		const first = monthly(3, MAY_TO_OCT.slice(0, 3), '24.00', {bankAccountId: 'account-1'});
		const second = monthly(3, MAY_TO_OCT.slice(3), '24.00', {bankAccountId: 'account-2'});
		const parallel = monthly(15, MAY_TO_OCT, '58.00', {bankAccountId: 'account-3'});
		const rows = [...first, ...second, ...parallel].map((row) => ({
			...row,
			recurringPayeeKey: 'EXPENSE:automatic-recurring:example-membership',
		}));

		expect(detectRecurringSeries(rows, TODAY).map(({transactionIds}) => transactionIds)).toEqual([
			[...first, ...second].map(({id}) => id),
			parallel.map(({id}) => id),
		]);
	});

	it('recurring continuity: handles an account that is left and later used again', () => {
		const firstAccount = monthly(3, ['2026-01', '2026-02', '2026-03', '2026-07', '2026-08', '2026-09'], '24.00');
		const middle = monthly(3, ['2026-04', '2026-05', '2026-06'], '24.00', {bankAccountId: 'account-2'});
		const rows = [...firstAccount, ...middle].map((row) => ({
			...row,
			recurringPayeeKey: 'EXPENSE:automatic-recurring:example-membership',
		}));
		const expectedIds = [...rows].sort((a, b) => a.date.localeCompare(b.date)).map(({id}) => id);
		const result = detectRecurringSeries(rows, '2026-09-04');

		expect(result).toEqual([
			expect.objectContaining({transactionIds: expectedIds, monthlyEquivalent: 2400n, status: 'ACTIVE'}),
		]);
		expect(detectRecurringSeries([...rows].reverse(), '2026-09-04')).toEqual(result);
	});

	it('recurring continuity: keeps a genuine stopped interval and the later restart', () => {
		const old = monthly(3, ['2026-01', '2026-02', '2026-03'], '24.00');
		const restarted = monthly(3, ['2026-08', '2026-09', '2026-10'], '24.00', {bankAccountId: 'account-2'});
		const map = (row: RecurringCandidate) => ({
			...row,
			recurringPayeeKey: 'EXPENSE:automatic-recurring:example-membership',
		});

		expect(detectRecurringSeries(old.map(map), '2026-04-08')[0]).toMatchObject({status: 'ACTIVE', flags: ['LATE']});
		expect(detectRecurringSeries(old.map(map), '2026-04-09')[0]).toMatchObject({status: 'ENDED'});
		expect(detectRecurringSeries([...old, ...restarted].map(map), TODAY)).toEqual([
			expect.objectContaining({
				transactionIds: [...old, ...restarted].map(({id}) => id),
				restartTransactionIds: [restarted[0].id],
				status: 'ACTIVE',
			}),
		]);
	});

	it('recurring continuity: does not pool irregular activity from another account', () => {
		const bill = MAY_TO_OCT.map((month, index) =>
			payment(`${month}-03`, ['10', '30', '60', '90', '20', '80'][index]),
		);
		const topups = ['2026-05-05', '2026-05-07', '2026-06-22', '2026-08-19', '2026-09-27'].map((date) =>
			payment(date, '11.00', {bankAccountId: 'account-2'}),
		);
		const map = (row: RecurringCandidate) => ({
			...row,
			recurringPayeeKey: 'EXPENSE:automatic-recurring:example-membership',
		});
		const baseline = detectRecurringSeries(bill.map(map), TODAY);

		expect(baseline).toHaveLength(1);
		expect(baseline[0].amountKind).toBe('VARIABLE');
		expect(detectRecurringSeries([...bill, ...topups].map(map), TODAY)).toEqual(baseline);
	});

	it('recurring continuity: does not choose between two plausible predecessor obligations', () => {
		const first = monthly(3, MAY_TO_OCT.slice(0, 3), '24.00');
		const other = monthly(3, MAY_TO_OCT.slice(0, 3), '58.00', {bankAccountId: 'account-2'});
		const later = monthly(3, MAY_TO_OCT.slice(3), '90.00', {bankAccountId: 'account-3'});
		const rows = [...first, ...other, ...later].map((row) => ({
			...row,
			recurringPayeeKey: 'EXPENSE:automatic-recurring:example-membership',
		}));
		const memberships = (input: typeof rows) =>
			detectRecurringSeries(input, TODAY)
				.map(({transactionIds}) => transactionIds.join(','))
				.sort();

		expect(memberships(rows)).toEqual([first, other, later].map((part) => part.map(({id}) => id).join(',')).sort());
		expect(memberships([...rows].reverse())).toEqual(memberships(rows));
	});

	it.each(['24.00', '58.00'])('recurring continuity: keeps skipped-cycle parallel plans at %s separate', (amount) => {
		const months = [
			'2025-01',
			'2025-02',
			'2025-03',
			'2025-04',
			'2025-05',
			'2025-06',
			'2025-07',
			'2025-08',
			'2025-09',
		];
		const first = monthly(3, months, '24.00');
		const parallel = monthly(
			17,
			months.filter((_month, index) => [0, 1, 2, 4, 5, 8].includes(index)),
			amount,
			{bankAccountId: 'account-2'},
		);
		const rows = [...first, ...parallel].map((row) => ({
			...row,
			recurringPayeeKey: 'EXPENSE:automatic-recurring:example-membership',
		}));

		expect(detectRecurringSeries(rows, TODAY).map(({transactionIds}) => transactionIds)).toEqual([
			first.map(({id}) => id),
			parallel.map(({id}) => id),
		]);
	});

	it('shows a missed payment as late for five days, then stops the series', () => {
		const rows = monthly(12, ['2026-06', '2026-07', '2026-08', '2026-09'], '20.00');
		const on = (today: string) => detectRecurringSeries(rows, today)[0];

		expect(on('2026-10-12')).toMatchObject({nextExpectedDate: '2026-10-12', status: 'ACTIVE', flags: []});
		expect(on('2026-10-13')).toMatchObject({status: 'ACTIVE', flags: ['LATE']});
		expect(on('2026-10-17')).toMatchObject({status: 'ACTIVE', flags: ['LATE']});
		expect(on('2026-10-18')).toMatchObject({status: 'ENDED', flags: []});
	});

	it.each([
		{name: 'the last synced day before them', gap: ['2026-07-02', '2026-09-20'], due: '2026-10-01'},
		{
			name: 'a day so shortly before them that it had not ended',
			gap: ['2026-07-07', '2026-09-20'],
			due: '2026-10-01',
		},
		{name: 'a day so long before them that it had ended', gap: ['2026-07-08', '2026-09-20'], due: '2026-07-01'},
		{name: 'their first day', gap: ['2026-07-01', '2026-07-01'], due: '2026-08-01'},
		{name: 'the middle of them', gap: ['2026-06-15', '2026-09-20'], due: '2026-10-01'},
		{name: 'their last day', gap: ['2026-06-15', '2026-07-01'], due: '2026-08-01'},
		{name: 'the day after them', gap: ['2026-06-02', '2026-06-30'], due: '2026-07-01'},
	])('is due on its first date outside missing days, when it was due on $name', ({gap: [from, to], due}) => {
		const [entry] = detectUndatedRecurringSeries(monthly(1, ['2026-03', '2026-04', '2026-05', '2026-06'], '20.00'));

		expect(outsideMissingDays(entry, [{from, to}]).nextExpectedDate).toBe(due);
	});

	it('expects no weekly payment on missing days, however many of its dates they hold', () => {
		const rows = ['2026-08-04', '2026-08-11', '2026-08-18', '2026-08-25'].map((date) => payment(date, '15.00'));
		const [entry] = detectUndatedRecurringSeries(rows);
		const missingDays = [
			{from: '2026-09-02', to: '2026-09-19'},
			{from: '2026-09-29', to: '2026-09-30'},
		];

		expect(expectedDatesThrough(outsideMissingDays(entry, missingDays), '2026-10-10')).toEqual([
			'2026-09-22',
			'2026-10-06',
		]);
	});

	it('is due a year later when the due date of a yearly payment is missing', () => {
		const rows = ['2023-05-10', '2024-05-10', '2025-05-10'].map((date) => payment(date, '60.00'));
		const [entry] = detectUndatedRecurringSeries(rows);

		expect(outsideMissingDays(entry, [{from: '2026-05-01', to: '2026-05-10'}]).nextExpectedDate).toBe('2027-05-10');
	});

	it('is active again when a late payment arrives after the series had stopped', () => {
		const months = ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08'];
		const rows = [...monthly(1, months, '20.00'), payment('2026-09-11', '20.00')];

		expect(detectRecurringSeries(rows, '2026-09-20')[0]).toMatchObject({
			status: 'ACTIVE',
			flags: [],
			transactionIds: rows.map(({id}) => id),
			restartTransactionIds: [rows[6].id],
		});
	});

	it('counts a payment made a few days early as the month it was due in', () => {
		const rows = ['2026-04-01', '2026-05-01', '2026-05-29', '2026-07-01', '2026-08-01', '2026-08-30'].map((date) =>
			payment(date, '20.00'),
		);

		expect(detectRecurringSeries(rows, '2026-09-10')[0]).toMatchObject({
			nextExpectedDate: '2026-10-01',
			status: 'ACTIVE',
			flags: [],
			restartTransactionIds: [],
		});
	});

	it.each([
		[4, '2026-06-25', ['2026-06-30', '2026-07-01']],
		[5, '2026-07-10', ['2026-08-01']],
	] as const)(
		'keeps an even mix of boundary days anchored at month-end with %i payments',
		(count, today, nextDates) => {
			const rows = ['2026-03-01', '2026-03-30', '2026-05-01', '2026-05-30', '2026-07-01']
				.slice(0, count)
				.map((date) => payment(date, '20.00'));

			const [series] = detectRecurringSeries(rows, today);

			expect(series).toMatchObject({
				cadence: 'MONTHLY',
				status: 'ACTIVE',
				flags: [],
				transactionIds: rows.map(({id}) => id),
				restartTransactionIds: [],
			});
			expect(nextDates).toContain(series.nextExpectedDate);
		},
	);

	it.each([
		[[20, 20, 20, 3, 3, 3], '2026-11-03'],
		[[3, 3, 3, 20, 20, 20], '2026-11-20'],
	] as const)('follows a billing day that moved, for monthly days %j', (days, nextExpectedDate) => {
		const rows = MAY_TO_OCT.map((month, index) =>
			payment(`${month}-${String(days[index]).padStart(2, '0')}`, '20.00'),
		);

		expect(detectRecurringSeries(rows, '2026-10-21')[0]).toMatchObject({
			cadence: 'MONTHLY',
			status: 'ACTIVE',
			flags: [],
			nextExpectedDate,
		});
	});

	it('does not treat one early second payment as a moved billing day', () => {
		const rows = ['2026-01-10', '2026-02-04', '2026-03-10', '2026-04-10', '2026-05-10', '2026-06-10'].map((date) =>
			payment(date, '20.00'),
		);

		expect(detectRecurringSeries(rows, '2026-06-12')[0]).toMatchObject({
			cadence: 'MONTHLY',
			status: 'ACTIVE',
			restartTransactionIds: [],
			nextExpectedDate: '2026-07-10',
		});
	});

	it('marks a payment after the grace period as a restart even when older history is added', () => {
		const rows = ['2026-05-05', '2026-06-05', '2026-07-11', '2026-08-05', '2026-09-05', '2026-10-05'].map(
			(date, index) => payment(date, index < 3 ? '10.00' : '20.00'),
		);

		expect(detectRecurringSeries(rows, TODAY)[0]).toMatchObject({
			amountKind: 'FIXED',
			typicalAmount: '20.00',
			restartTransactionIds: [rows[2].id],
		});
	});

	it.each([
		[[8, 10, 12, 10, 14, 14], '2026-11-11'],
		[[13, 14, 15, 16, 18, 18], '2026-11-16'],
		[[25, 27, 29, 27, 29, 29], '2026-11-28'],
	] as const)('keeps the historical median for monthly days %j', (days, nextExpectedDate) => {
		const rows = MAY_TO_OCT.map((month, index) =>
			payment(`${month}-${String(days[index]).padStart(2, '0')}`, '20.00'),
		);

		expect(detectRecurringSeries(rows, TODAY)[0]).toMatchObject({nextExpectedDate});
	});

	it.each([
		[['2026-11-30', '2027-01-01', '2027-01-31'], '2027-02-28'],
		[['2027-11-30', '2028-01-01', '2028-01-31'], '2028-02-29'],
	] as const)('clamps a boundary anchor after year rollover from %j', (dates, nextExpectedDate) => {
		const rows = dates.map((date) => payment(date, '20.00'));

		expect(detectRecurringSeries(rows, dates[dates.length - 1])[0]).toMatchObject({
			nextExpectedDate,
			anchorDay: 31,
			restartTransactionIds: [],
		});
	});

	it.each(
		[2026, 2027, 2028].flatMap((year) =>
			[1, 2, 30, 31].flatMap((day) =>
				[
					[0, -1],
					[0, -2],
					[-1, 0],
					[1, 0],
					[0, 1],
					[-1, 1],
					[0, -1, 0, 1],
				].map((drift) => ({
					year,
					day,
					drift,
				})),
			),
		),
	)('keeps generated boundary histories near day $day from $year with drift $drift', ({year, day, drift}) => {
		const due = (month: number) =>
			Date.UTC(year, month, Math.min(day, new Date(Date.UTC(year, month + 1, 0)).getUTCDate()));
		const rows = Array.from({length: 8}, (_, index) =>
			payment(
				new Date(due(9 + index) + drift[index % drift.length] * 86_400_000).toISOString().slice(0, 10),
				'20.00',
			),
		);

		for (let count = 3; count <= rows.length; count++) {
			const prefix = rows.slice(0, count);
			const result = detectRecurringSeries(prefix, prefix[count - 1].date);
			expect(result).toEqual([
				expect.objectContaining({
					cadence: 'MONTHLY',
					transactionIds: prefix.map(({id}) => id),
					restartTransactionIds: [],
					status: 'ACTIVE',
					flags: [],
				}),
			]);
			const forecastDrift = (Date.parse(result[0].nextExpectedDate) - due(9 + count)) / 86_400_000;
			expect(Math.abs(forecastDrift)).toBeLessThanOrEqual(2);
		}
	});

	it('marks a stopped series ended without flagging its old price', () => {
		const rows = [...monthly(1, ['2026-03', '2026-04', '2026-05'], '20.00'), payment('2026-06-01', '22.00')];

		expect(detectRecurringSeries(rows, TODAY)[0]).toMatchObject({status: 'ENDED', flags: []});
	});
});
