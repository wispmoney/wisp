import {MAY_TO_OCT, monthly, payment, soonAfter} from '../../../../../test/fixtures/recurring-candidate.fixture';
import {detectRecurringSeries} from './recurring-series-detection';

const TODAY = '2026-10-17';

describe('detectRecurringSeries', () => {
	it('splits two plans billed by one payee into separate series', () => {
		const rows = [...monthly(5, MAY_TO_OCT, '9.99'), ...monthly(5, MAY_TO_OCT, '49.00')];

		const series = detectRecurringSeries(rows, TODAY);

		expect(series.map((entry) => entry.typicalAmount).sort()).toEqual(['49.00', '9.99']);
		expect(new Set(series.map((entry) => entry.key)).size).toBe(2);
	});

	it('keeps a price step in one series and shows the new price with its change', () => {
		const rows = [...monthly(8, MAY_TO_OCT.slice(0, 5), '10.00'), payment('2026-10-08', '11.50')];

		const [series, ...rest] = detectRecurringSeries(rows, TODAY);

		expect(rest).toHaveLength(0);
		expect(series).toMatchObject({
			typicalAmount: '11.50',
			latestAmount: '11.50',
			monthlyEquivalent: 1150n,
			priceChange: {amount: '1.50', since: '2026-10-08'},
			flags: [],
		});
	});

	it('shows a price drop until the new price has been paid three times', () => {
		const older = monthly(23, ['2026-01', '2026-02', '2026-03', '2026-04'], '12.00', {
			merchantKey: 'EXPENSE:example mobile',
		});
		const newer = monthly(23, ['2026-05', '2026-06', '2026-07', '2026-08'], '8.50', {
			merchantKey: 'EXPENSE:example mobile',
		});
		const change = (count: number) =>
			detectRecurringSeries([...older, ...newer.slice(0, count)], soonAfter(newer[count - 1].date))[0]
				.priceChange;

		expect(change(1)).toEqual({amount: '-3.50', since: '2026-05-23'});
		expect(change(2)).toEqual({amount: '-3.50', since: '2026-05-23'});
		expect(change(3)).toEqual({amount: '-3.50', since: '2026-05-23'});
		expect(change(4)).toBeNull();
		expect(detectRecurringSeries([...older, newer[0]], '2026-08-01')[0]).toMatchObject({
			status: 'ENDED',
			priceChange: null,
		});
	});

	it('shows no price change for small differences or a variable bill', () => {
		const jitter = ['9.00', '9.30', '9.00', '9.00', '9.20', '9.00'].map((amount, index) =>
			payment(`2026-0${index + 3}-05`, amount, {merchantKey: 'EXPENSE:example jitter'}),
		);
		const variable = ['40.00', '25.00', '100.00', '75.00', '60.00', '50.00'].map((amount, index) =>
			payment(`2026-0${index + 3}-12`, amount, {merchantKey: 'EXPENSE:example energy'}),
		);

		expect(detectRecurringSeries(jitter, '2026-08-06')).toEqual([
			expect.objectContaining({amountKind: 'FIXED', typicalAmount: '9.00', priceChange: null}),
		]);
		expect(detectRecurringSeries(variable, '2026-08-13')).toEqual([
			expect.objectContaining({amountKind: 'VARIABLE', typicalAmount: '55.00', priceChange: null}),
		]);
	});

	it.each([
		['increase', '18.00', '42.00', 4200n],
		['decrease', '42.00', '18.00', 1800n],
	] as const)('joins sequential fixed prices after a large %s', (_label, oldPrice, newPrice, cost) => {
		const older = monthly(8, ['2026-02', '2026-03', '2026-04', '2026-05'], oldPrice);
		const newer = monthly(8, ['2026-06', '2026-07', '2026-08'], newPrice);
		const rows = [...older, ...newer];

		expect(detectRecurringSeries(rows, '2026-08-10')).toEqual([
			expect.objectContaining({
				cadence: 'MONTHLY',
				amountKind: 'FIXED',
				typicalAmount: newPrice,
				latestAmount: newPrice,
				monthlyEquivalent: cost,
				transactionIds: rows.map(({id}) => id),
			}),
		]);
	});

	it.each([11, 24])('joins successive prices without consuming a concurrent plan billed on day %i', (day) => {
		const older = monthly(11, ['2028-02', '2028-03', '2028-04'], '27.00');
		const newer = monthly(
			11,
			['2028-05', '2028-06', '2028-07', '2028-08', '2028-09', '2028-10', '2028-11'],
			'64.00',
		);
		const concurrent = monthly(
			day,
			[
				'2028-02',
				'2028-03',
				'2028-04',
				'2028-05',
				'2028-06',
				'2028-07',
				'2028-08',
				'2028-09',
				'2028-10',
				'2028-11',
			],
			'103.00',
		);
		const before = detectRecurringSeries([...older, ...concurrent.slice(0, 3)], '2028-04-25');
		const prior = before.find(({transactionIds}) => transactionIds.includes(older[0].id))!;
		const sibling = before.find(({transactionIds}) => transactionIds.includes(concurrent[0].id))!;

		const result = detectRecurringSeries([...older, ...newer, ...concurrent], '2028-11-25');

		expect(result).toHaveLength(2);
		expect(result).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					key: prior.key,
					cadence: 'MONTHLY',
					amountKind: 'FIXED',
					typicalAmount: '64.00',
					monthlyEquivalent: 6400n,
					status: 'ACTIVE',
					transactionIds: [...older, ...newer].map(({id}) => id),
				}),
				expect.objectContaining({
					key: sibling.key,
					typicalAmount: '103.00',
					monthlyEquivalent: 10300n,
					transactionIds: concurrent.map(({id}) => id),
				}),
			]),
		);
	});

	it('retains an unambiguous trailing outlier when a concurrent plan blocks whole-partition reconciliation', () => {
		const older = monthly(11, ['2034-02', '2034-03', '2034-04', '2034-05'], '27.00');
		const newer = monthly(11, ['2034-06', '2034-07', '2034-08'], '64.00');
		const outlier = payment('2034-09-11', '175.00');
		const history = [...older, ...newer, outlier];
		const concurrent = monthly(
			24,
			['2034-02', '2034-03', '2034-04', '2034-05', '2034-06', '2034-07', '2034-08'],
			'250.00',
		);
		const before = detectRecurringSeries(history, '2034-09-12')[0];

		expect(detectRecurringSeries([...history, ...concurrent], '2034-09-12')).toEqual([
			expect.objectContaining({
				key: before.key,
				typicalAmount: '64.00',
				latestAmount: '175.00',
				monthlyEquivalent: 6400n,
				nextExpectedDate: '2034-10-11',
				flags: [],
				transactionIds: history.map(({id}) => id),
			}),
			expect.objectContaining({transactionIds: concurrent.map(({id}) => id)}),
		]);
	});

	it('does not assign an isolated payment that fits two established streams', () => {
		const older = monthly(11, ['2035-02', '2035-03', '2035-04'], '27.00');
		const newer = monthly(11, ['2035-05', '2035-06', '2035-07'], '64.00');
		const concurrent = monthly(11, ['2035-02', '2035-03', '2035-04', '2035-05', '2035-06', '2035-07'], '103.00');
		const outlier = payment('2035-08-11', '175.00');

		expect(detectRecurringSeries([...older, ...newer, ...concurrent, outlier], '2035-08-12')).toEqual([
			expect.objectContaining({transactionIds: [...older, ...newer].map(({id}) => id)}),
			expect.objectContaining({transactionIds: concurrent.map(({id}) => id)}),
		]);
	});

	it('does not choose between isolated payments competing for one cadence slot', () => {
		const older = monthly(11, ['2035-02', '2035-03', '2035-04'], '27.00');
		const newer = monthly(11, ['2035-05', '2035-06', '2035-07'], '64.00');
		const concurrent = monthly(24, ['2035-02', '2035-03', '2035-04', '2035-05', '2035-06', '2035-07'], '103.00');
		const outliers = [payment('2035-08-11', '175.00'), payment('2035-08-11', '400.00')];
		const rows = [...older, ...newer, ...concurrent, ...outliers];

		for (const input of [rows, [...rows].reverse()]) {
			expect(detectRecurringSeries(input, '2035-08-12')).toEqual([
				expect.objectContaining({transactionIds: [...older, ...newer].map(({id}) => id)}),
				expect.objectContaining({transactionIds: concurrent.map(({id}) => id)}),
			]);
		}
	});

	it('retains an isolated payment in an unambiguous interior cadence slot', () => {
		const older = monthly(11, ['2035-01', '2035-02', '2035-03'], '27.00');
		const newer = monthly(11, ['2035-04', '2035-05', '2035-07', '2035-08'], '64.00');
		const outlier = payment('2035-06-11', '175.00');
		const history = [...older, ...newer.slice(0, 2), outlier, ...newer.slice(2)];
		const concurrent = monthly(
			24,
			['2035-01', '2035-02', '2035-03', '2035-04', '2035-05', '2035-06', '2035-07', '2035-08'],
			'250.00',
		);

		expect(detectRecurringSeries([...history, ...concurrent], '2035-08-25')).toEqual([
			expect.objectContaining({
				typicalAmount: '64.00',
				monthlyEquivalent: 6400n,
				transactionIds: history.map(({id}) => id),
			}),
			expect.objectContaining({transactionIds: concurrent.map(({id}) => id)}),
		]);
	});

	it('retains a unique trailing outlier despite competing payments in an unrelated interior slot', () => {
		const older = monthly(11, ['2037-01', '2037-02', '2037-03'], '29.00');
		const newer = monthly(11, ['2037-04', '2037-05', '2037-07', '2037-08'], '68.00');
		const competing = [payment('2037-06-11', '177.00'), payment('2037-06-11', '410.00')];
		const trailing = payment('2037-09-11', '725.00');
		const concurrent = monthly(
			24,
			['2037-01', '2037-02', '2037-03', '2037-04', '2037-05', '2037-06', '2037-07', '2037-08'],
			'255.00',
		);

		expect(
			detectRecurringSeries([...older, ...newer, ...competing, trailing, ...concurrent], '2037-09-12'),
		).toEqual([
			expect.objectContaining({
				typicalAmount: '68.00',
				latestAmount: '725.00',
				monthlyEquivalent: 6800n,
				flags: [],
				transactionIds: [...older, ...newer, trailing].map(({id}) => id),
			}),
			expect.objectContaining({transactionIds: concurrent.map(({id}) => id)}),
		]);
	});

	it('retains repeated isolated amounts that never establish their own cadence', () => {
		const months = Array.from({length: 16}, (_, index) =>
			new Date(Date.UTC(2037, index, 1)).toISOString().slice(0, 7),
		);
		const older = monthly(11, months.slice(0, 3), '29.00');
		const newer = monthly(
			11,
			months.slice(3, 15).filter((month) => month !== '2037-07' && month !== '2037-11'),
			'68.00',
		);
		const outliers = monthly(11, ['2037-07', '2037-11', '2038-04'], '177.00');
		const history = [...older, ...newer, ...outliers].sort((a, b) => a.date.localeCompare(b.date));
		const concurrent = monthly(24, months.slice(0, 15), '255.00');
		const before = detectRecurringSeries(history, '2038-04-12')[0];

		expect(before.transactionIds).toEqual(history.map(({id}) => id));
		expect(detectRecurringSeries([...history, ...concurrent], '2038-04-12')).toEqual([
			expect.objectContaining({
				key: before.key,
				typicalAmount: '68.00',
				latestAmount: '177.00',
				monthlyEquivalent: 6800n,
				flags: [],
				transactionIds: history.map(({id}) => id),
			}),
			expect.objectContaining({transactionIds: concurrent.map(({id}) => id)}),
		]);
	});

	it.each(['predecessors', 'successors'] as const)(
		'keeps ambiguous successive-price %s separate in either input order',
		(alternatives) => {
			const earlierMonths = ['2029-04', '2029-05', '2029-06'];
			const laterMonths = ['2029-07', '2029-08', '2029-09'];
			const older = monthly(11, earlierMonths, '27.00');
			const newer = monthly(11, laterMonths, '64.00');
			const competing = monthly(13, alternatives === 'predecessors' ? earlierMonths : laterMonths, '103.00');
			const streams = [older, newer, competing];
			const rows = streams.flat();

			for (const input of [rows, [...rows].reverse()]) {
				const result = detectRecurringSeries(input, '2029-09-25');

				expect(result).toHaveLength(3);
				expect(result).toEqual(
					expect.arrayContaining(
						streams.map((stream) =>
							expect.objectContaining({
								amountKind: 'FIXED',
								transactionIds: stream.map(({id}) => id),
							}),
						),
					),
				);
			}
		},
	);

	it('follows multiple unique price transitions alongside a concurrent plan', () => {
		const first = monthly(11, ['2029-04', '2029-05', '2029-06'], '27.00');
		const second = monthly(11, ['2029-07', '2029-08', '2029-09'], '64.00');
		const third = monthly(11, ['2029-10', '2029-11', '2029-12'], '12.00');
		const concurrent = monthly(
			24,
			['2029-04', '2029-05', '2029-06', '2029-07', '2029-08', '2029-09', '2029-10', '2029-11', '2029-12'],
			'103.00',
		);

		expect(detectRecurringSeries([...first, ...second, ...third, ...concurrent], '2029-12-25')).toEqual([
			expect.objectContaining({
				amountKind: 'FIXED',
				typicalAmount: '12.00',
				monthlyEquivalent: 1200n,
				transactionIds: [...first, ...second, ...third].map(({id}) => id),
			}),
			expect.objectContaining({transactionIds: concurrent.map(({id}) => id)}),
		]);
	});

	it('retains valid histories when a longer price chain breaks the cadence', () => {
		const older = ['2032-01-01', '2032-01-26', '2032-03-01'].map((date) => payment(date, '27.00'));
		const middle = ['2032-03-28', '2032-04-22', '2032-05-22', '2032-06-26'].map((date) => payment(date, '64.00'));
		const newer = ['2032-07-23', '2032-08-17', '2032-09-21'].map((date) => payment(date, '103.00'));
		const rows = [...older, ...middle, ...newer];

		for (const input of [rows, [...rows].reverse()]) {
			expect(detectRecurringSeries(input, '2032-09-22')).toEqual([
				expect.objectContaining({
					cadence: 'MONTHLY',
					typicalAmount: '64.00',
					transactionIds: [...older, ...middle].map(({id}) => id),
				}),
				expect.objectContaining({
					cadence: 'MONTHLY',
					typicalAmount: '103.00',
					transactionIds: newer.map(({id}) => id),
				}),
			]);
		}
	});

	it('keeps prorated interruptions inside sustained sequential prices', () => {
		const rows = [
			...monthly(8, ['2026-01', '2026-02', '2026-03', '2026-04'], '18.00'),
			payment('2026-05-08', '7.00'),
			...monthly(8, ['2026-06', '2026-07', '2026-08'], '42.00'),
			payment('2026-09-08', '12.00'),
			payment('2026-10-08', '42.00'),
		];

		expect(detectRecurringSeries(rows, TODAY)).toEqual([
			expect.objectContaining({
				amountKind: 'FIXED',
				typicalAmount: '42.00',
				monthlyEquivalent: 4200n,
				transactionIds: rows.map(({id}) => id),
			}),
		]);
	});

	it('does not replace the established price with one isolated latest outlier', () => {
		const rows = [
			...monthly(8, ['2026-01', '2026-02', '2026-03', '2026-04'], '42.00'),
			...monthly(8, ['2026-05', '2026-06', '2026-07'], '18.00'),
			payment('2026-08-08', '90.00'),
		];

		expect(detectRecurringSeries(rows, '2026-08-12')).toEqual([
			expect.objectContaining({
				amountKind: 'FIXED',
				typicalAmount: '18.00',
				latestAmount: '90.00',
				monthlyEquivalent: 1800n,
				flags: [],
				transactionIds: rows.map(({id}) => id),
			}),
		]);
	});

	it('does not label an isolated outlier as the new price after an established increase', () => {
		const rows = [
			...monthly(8, ['2026-01', '2026-02', '2026-03', '2026-04'], '18.00'),
			...monthly(8, ['2026-05', '2026-06', '2026-07'], '42.00'),
			payment('2026-08-08', '90.00'),
		];

		expect(detectRecurringSeries(rows, '2026-08-12')).toEqual([
			expect.objectContaining({
				typicalAmount: '42.00',
				latestAmount: '90.00',
				monthlyEquivalent: 4200n,
				flags: [],
			}),
		]);
	});

	it('keeps sustained prices that return to a previous amount in one fixed stream', () => {
		const rows = [
			...monthly(8, ['2026-02', '2026-03', '2026-04'], '18.00'),
			...monthly(8, ['2026-05', '2026-06', '2026-07'], '42.00'),
			...monthly(8, ['2026-08', '2026-09', '2026-10'], '18.00'),
		];

		expect(detectRecurringSeries(rows, TODAY)).toEqual([
			expect.objectContaining({
				amountKind: 'FIXED',
				typicalAmount: '18.00',
				monthlyEquivalent: 1800n,
				transactionIds: rows.map(({id}) => id),
			}),
		]);
	});

	it.each([8, 20])('keeps streams with an overlapping billing cycle apart on day %i', (day) => {
		const older = monthly(8, ['2026-01', '2026-02', '2026-03', '2026-04'], '18.00');
		const newer = monthly(day, ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'], '42.00');

		expect(detectRecurringSeries([...older, ...newer], TODAY)).toEqual([
			expect.objectContaining({amountKind: 'FIXED', transactionIds: older.map(({id}) => id)}),
			expect.objectContaining({amountKind: 'FIXED', transactionIds: newer.map(({id}) => id)}),
		]);
	});

	it('keeps interleaved established chains separate when skipped cycles hide concurrent plans', () => {
		const older = monthly(11, ['2030-04', '2030-05', '2030-06', '2030-08'], '27.00');
		const newer = monthly(11, ['2030-07', '2030-09', '2030-10', '2030-11'], '64.00');
		const rows = [...older, ...newer];

		for (const input of [rows, [...rows].reverse()]) {
			expect(detectRecurringSeries(input, '2030-11-12')).toEqual([
				expect.objectContaining({transactionIds: older.map(({id}) => id), typicalAmount: '27.00'}),
				expect.objectContaining({transactionIds: newer.map(({id}) => id), typicalAmount: '64.00'}),
			]);
		}
	});

	it('joins prices across two billing dates in the same calendar month', () => {
		const rows = ['2026-03-01', '2026-03-31', '2026-05-01', '2026-05-30', '2026-07-01', '2026-07-31'].map(
			(date, index) => payment(date, index < 3 ? '18.00' : '42.00'),
		);
		const before = detectRecurringSeries(rows.slice(0, 3), '2026-05-02')[0];

		const result = detectRecurringSeries(rows, '2026-08-10');
		expect(result).toEqual([
			expect.objectContaining({
				key: before.key,
				amountKind: 'FIXED',
				typicalAmount: '42.00',
				monthlyEquivalent: 4200n,
				transactionIds: rows.map(({id}) => id),
				restartTransactionIds: [],
				status: 'ACTIVE',
			}),
		]);
		expect(['2026-08-31', '2026-09-01']).toContain(result[0].nextExpectedDate);
	});

	it('keeps alternating prices variable rather than treating repeated values as stable periods', () => {
		const rows = MAY_TO_OCT.map((month, index) => payment(`${month}-08`, index % 2 ? '42.00' : '18.00'));

		expect(detectRecurringSeries(rows, TODAY)).toEqual([
			expect.objectContaining({
				amountKind: 'VARIABLE',
				typicalAmount: '30.00',
				monthlyEquivalent: 4200n,
				flags: [],
				transactionIds: rows.map(({id}) => id),
			}),
		]);
	});

	it('keeps the five-day late window after reconciling prices', () => {
		const rows = [...monthly(12, MAY_TO_OCT.slice(0, 3), '18.00'), ...monthly(12, MAY_TO_OCT.slice(3), '42.00')];
		const on = (today: string) => detectRecurringSeries(rows, today)[0];

		expect(on('2026-11-12')).toMatchObject({amountKind: 'FIXED', status: 'ACTIVE', nextExpectedDate: '2026-11-12'});
		expect(on('2026-11-13')).toMatchObject({status: 'ACTIVE', flags: expect.arrayContaining(['LATE'])});
		expect(on('2026-11-17')).toMatchObject({status: 'ACTIVE', flags: expect.arrayContaining(['LATE'])});
		expect(on('2026-11-18')).toMatchObject({status: 'ENDED', flags: []});
	});

	it('requires converted amounts for the entire reconciled history', () => {
		const rows = [
			...monthly(8, MAY_TO_OCT.slice(0, 3), '18.00', {baseAmountCents: 2000n}),
			...monthly(8, MAY_TO_OCT.slice(3), '42.00', {baseAmountCents: 4500n}),
		];

		expect(detectRecurringSeries(rows, TODAY)[0]).toMatchObject({typicalAmount: '42.00', monthlyEquivalent: 4500n});
		rows[0].baseAmountCents = null;
		expect(detectRecurringSeries(rows, TODAY)[0]).toMatchObject({typicalAmount: '42.00', monthlyEquivalent: null});
	});

	it.each([
		{bankAccountId: 'account-2'},
		{currency: 'GBP'},
		{merchantKey: 'INCOME:example gym'},
		{merchantKey: 'EXPENSE:other example gym'},
	])('never reconciles prices across partition boundaries %j', (overrides) => {
		const older = monthly(8, MAY_TO_OCT.slice(0, 3), '18.00');
		const newer = monthly(8, MAY_TO_OCT.slice(3), '42.00', overrides);

		expect(detectRecurringSeries([...older, ...newer], TODAY)).toEqual([
			expect.objectContaining({transactionIds: older.map(({id}) => id), typicalAmount: '18.00'}),
			expect.objectContaining({transactionIds: newer.map(({id}) => id), typicalAmount: '42.00'}),
		]);
	});

	it('does not join established prices with different cadences', () => {
		const quarterly = ['2025-10-08', '2026-01-08', '2026-04-08'].map((date) => payment(date, '18.00'));
		const monthlyRows = monthly(8, MAY_TO_OCT, '42.00');

		expect(detectRecurringSeries([...quarterly, ...monthlyRows], TODAY)).toEqual([
			expect.objectContaining({cadence: 'QUARTERLY', transactionIds: quarterly.map(({id}) => id)}),
			expect.objectContaining({cadence: 'MONTHLY', transactionIds: monthlyRows.map(({id}) => id)}),
		]);
	});

	it('does not flag a small price change', () => {
		const rows = [...monthly(8, MAY_TO_OCT.slice(0, 5), '10.00'), payment('2026-10-08', '10.40')];

		expect(detectRecurringSeries(rows, TODAY)[0].flags).toEqual([]);
	});
});
