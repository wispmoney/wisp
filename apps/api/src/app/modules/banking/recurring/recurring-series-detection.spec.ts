import {addDays} from '@core/time/days';

import {MAY_TO_OCT, isoMonth, monthly, payment} from '../../../../../test/fixtures/recurring-candidate.fixture';
import {
	type RecurringCandidate,
	atDate,
	detectRecurringSeries,
	detectUndatedRecurringSeries,
	expectedDatesBetween,
	paymentMonth,
	seriesFrom,
} from './recurring-series-detection';

const TODAY = '2026-10-17';

describe('atDate', () => {
	it('renders status and a recent price label from the same stored history on each read date', () => {
		const rows = [...monthly(8, MAY_TO_OCT.slice(0, 5), '10.00'), payment('2026-10-08', '11.50')];
		const [undated] = detectUndatedRecurringSeries(rows);
		expect(atDate(undated, '2026-11-16')).toMatchObject({status: 'ENDED', flags: [], priceChange: null});
		expect(atDate(undated, '2026-10-20')).toMatchObject({
			status: 'ACTIVE',
			flags: [],
			monthlyEquivalent: 1150n,
			priceChange: {amount: '1.50', since: '2026-10-08'},
		});
		expect(undated.priceChange).toEqual({amount: '1.50', since: '2026-10-08'});
	});
});

describe('seriesFrom', () => {
	const recurringPayeeKey = 'EXPENSE:automatic-recurring:example-membership';
	const linked = (rows: RecurringCandidate[]) => rows.map((row) => ({...row, recurringPayeeKey}));
	const rebuilt = (rows: readonly RecurringCandidate[], through: string) => {
		const [entry] = detectUndatedRecurringSeries(rows);
		return {
			entry,
			rebuilt: seriesFrom(
				entry,
				rows.filter(({date}) => date <= through),
			),
		};
	};

	it('gives the series detection built from all its payments', () => {
		const histories = [
			linked([
				...Array.from({length: 24}, (_, index) =>
					payment(isoMonth(2024, index + 7, 3), '16.00', {merchantKey: 'EXPENSE:example old name'}),
				),
				...['50.00', '25.00', '100.00', '75.00'].map((amount, index) =>
					payment(`2026-${String(index + 7).padStart(2, '0')}-10`, amount, {
						merchantKey: `EXPENSE:example new name ${index % 2}`,
					}),
				),
			]),
			linked([
				...monthly(3, ['2026-01', '2026-02', '2026-03'], '24.00'),
				...monthly(15, ['2026-04', '2026-05', '2026-06'], '24.00', {bankAccountId: 'account-2'}),
				...['2026-07-15', '2026-08-11', '2026-09-09', '2026-10-07'].map((date) => payment(date, '24.00')),
			]),
		];
		for (const rows of histories) {
			const {entry, rebuilt: whole} = rebuilt(rows, '9999-12-31');
			expect(whole).toEqual(entry);
		}
	});

	it('dates and prices a series from the payments through a day, each taken from the ones detection used', () => {
		const old = Array.from({length: 24}, (_, index) =>
			payment(isoMonth(2024, index + 7, 3), '16.00', {merchantKey: 'EXPENSE:example old name'}),
		);
		const current = ['50.00', '25.00', '100.00', '75.00'].map((amount, index) =>
			payment(`2026-${String(index + 7).padStart(2, '0')}-10`, amount, {
				merchantKey: `EXPENSE:example new name ${index % 2}`,
			}),
		);
		expect(rebuilt(linked([...old, ...current]), '2026-09-30').rebuilt).toMatchObject({
			typicalAmount: '50.00',
			lastDate: '2026-09-10',
			nextExpectedDate: '2026-10-10',
			transactionIds: [...old, ...current.slice(0, 3)].map(({id}) => id),
		});

		const moved = linked([
			...monthly(3, ['2026-05', '2026-06', '2026-07'], '40.00'),
			...monthly(16, ['2026-08', '2026-09', '2026-10'], '40.00', {bankAccountId: 'account-2'}),
		]);
		expect(rebuilt(moved, '2026-10-14').rebuilt).toMatchObject({
			anchorDay: 16,
			lastDate: '2026-09-16',
			nextExpectedDate: '2026-10-16',
		});
	});

	it('gives nothing before the first payment', () => {
		expect(rebuilt(monthly(8, MAY_TO_OCT, '10.00'), '2026-05-07').rebuilt).toBeNull();
	});
});

describe('paymentMonth', () => {
	it('counts a payment within its rhythm’s tolerance of a slot in that slot’s month, and any other in its own', () => {
		const monthly = {cadence: 'MONTHLY', anchorDay: 1, nextExpectedDate: '2026-12-01'} as const;
		expect(paymentMonth(monthly, '2026-11-28')).toBe('2026-12');
		expect(paymentMonth(monthly, '2026-11-03')).toBe('2026-11');
		expect(paymentMonth(monthly, '2026-11-20')).toBe('2026-11');
		const yearly = {cadence: 'YEARLY', anchorDay: 20, nextExpectedDate: '2027-01-20'} as const;
		expect(paymentMonth(yearly, '2027-01-03')).toBe('2027-01');
		expect(paymentMonth(yearly, '2026-12-31')).toBe('2027-01');
		const quarterly = {cadence: 'QUARTERLY', anchorDay: 5, nextExpectedDate: '2026-10-05'} as const;
		expect(paymentMonth(quarterly, '2027-03-28')).toBe('2027-04');
		expect(paymentMonth({cadence: 'WEEKLY', anchorDay: null, nextExpectedDate: '2026-12-01'}, '2026-11-30')).toBe(
			'2026-11',
		);
	});
});

describe('expectedDatesBetween', () => {
	it('expects a month-end bill on each month’s last day after a short month, and a weekly one every seven days', () => {
		const [monthEnd] = detectUndatedRecurringSeries(
			['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31'].map((date) =>
				payment(date, '10.00'),
			),
		);
		expect(monthEnd).toMatchObject({anchorDay: 31, nextExpectedDate: '2027-02-28'});
		expect(expectedDatesBetween(monthEnd, '2027-03-01', '2027-04-30')).toEqual(['2027-03-31', '2027-04-30']);

		const [weekly] = detectUndatedRecurringSeries(
			['2027-01-07', '2027-01-14', '2027-01-21', '2027-01-28'].map((date) => payment(date, '5.00')),
		);
		expect(expectedDatesBetween(weekly, '2027-02-05', '2027-02-18')).toEqual(['2027-02-11', '2027-02-18']);
	});

	it('expects payments in a range far from the next payment, up to the last calendar day', () => {
		const [monthEnd] = detectUndatedRecurringSeries(
			['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31'].map((date) =>
				payment(date, '10.00'),
			),
		);
		const [weekly] = detectUndatedRecurringSeries(
			['2027-01-07', '2027-01-14', '2027-01-21', '2027-01-28'].map((date) => payment(date, '5.00')),
		);
		const started = performance.now();
		expect(expectedDatesBetween(monthEnd, '9999-11-01', '9999-12-31')).toEqual(['9999-11-30', '9999-12-31']);
		expect(expectedDatesBetween(weekly, '9999-12-14', '9999-12-31')).toEqual([
			'9999-12-16',
			'9999-12-23',
			'9999-12-30',
		]);
		expect(performance.now() - started).toBeLessThan(500);
	});
});

describe('detectRecurringSeries', () => {
	it('detects a fixed monthly payment with its next date and monthly cost', () => {
		const [series, ...rest] = detectRecurringSeries(monthly(3, MAY_TO_OCT, '29.99'), TODAY);

		expect(rest).toHaveLength(0);
		expect(series).toMatchObject({
			cadence: 'MONTHLY',
			amountKind: 'FIXED',
			direction: 'EXPENSE',
			typicalAmount: '29.99',
			monthlyEquivalent: 2999n,
			firstDate: '2026-05-03',
			lastDate: '2026-10-03',
			nextExpectedDate: '2026-11-03',
			status: 'ACTIVE',
			flags: [],
		});
		expect(series.transactionIds).toHaveLength(6);
	});

	it('tolerates drifting days and one skipped month', () => {
		const rows = [
			payment('2026-04-01', '12.00'),
			payment('2026-05-03', '12.00'),
			payment('2026-05-30', '12.00'),
			payment('2026-08-01', '12.00'),
			payment('2026-09-02', '12.00'),
			payment('2026-10-01', '12.00'),
		];

		expect(detectRecurringSeries(rows, TODAY)).toEqual([
			expect.objectContaining({cadence: 'MONTHLY', transactionIds: rows.map((row) => row.id)}),
		]);
	});

	it.each([
		['three-payment ambiguous', ['2033-01-19', '2033-02-16', '2033-03-16'], 'MONTHLY'],
		['short four-weekly', ['2033-01-19', '2033-02-16', '2033-03-16', '2033-04-13'], 'FOUR_WEEKLY'],
		[
			'four-weekly with bank-date drift',
			Array.from({length: 8}, (_, index) => addDays('2033-01-03', 28 * index + (index % 2))),
			'FOUR_WEEKLY',
		],
		[
			'four-weekly with three-day bank-date drift',
			Array.from({length: 12}, (_, index) => addDays('2033-01-03', 28 * index + 3 * (index % 2))),
			'FOUR_WEEKLY',
		],
		[
			'four-weekly with skipped cycles',
			[0, 1, 3, 4, 5, 7].map((cycle) => addDays('2033-01-03', 28 * cycle)),
			'FOUR_WEEKLY',
		],
		[
			'calendar-month with an occasional late cycle',
			['2033-01-04', '2033-02-01', '2033-03-01', '2033-03-29', '2033-05-05'],
			'MONTHLY',
		],
		[
			'calendar-month with overlapping gap tolerances',
			['2033-01-18', '2033-02-15', '2033-03-15', '2033-04-15', '2033-05-13', '2033-06-13'],
			'MONTHLY',
		],
		[
			'calendar-month with bank-date drift',
			[
				'2033-01-19',
				'2033-02-16',
				'2033-03-16',
				'2033-04-19',
				'2033-05-17',
				'2033-06-14',
				'2033-07-19',
				'2033-08-16',
				'2033-09-13',
				'2033-10-18',
				'2033-11-15',
				'2033-12-13',
			],
			'MONTHLY',
		],
	] as const)('recognizes the complete %s rhythm', (_label, dates, cadence) => {
		const rows = dates.map((date) => payment(date, '24.00'));
		expect(detectRecurringSeries(rows, dates.at(-1)!)).toEqual([
			expect.objectContaining({
				cadence,
				transactionIds: rows.map(({id}) => id),
				monthlyEquivalent: cadence === 'FOUR_WEEKLY' ? 2600n : 2400n,
				...(cadence === 'FOUR_WEEKLY' ? {nextExpectedDate: addDays(dates.at(-1)!, 28)} : {}),
			}),
		]);
	});

	it.each([-56, -58, -86])('recognizes a four-weekly price after an earlier one-off charge at day %i', (offset) => {
		const recurring = Array.from({length: 4}, (_, index) => payment(addDays('2033-01-03', 28 * index), '24.00'));
		const oneOff = payment(addDays(recurring[0].date, offset), '4.50');
		const newPrice = Array.from({length: 4}, (_, index) =>
			payment(addDays(recurring.at(-1)!.date, 28 * (index + 1)), '30.00'),
		);
		const extra = payment(addDays(recurring[0].date, 7), '39.00');
		const histories = Array.from({length: 5}, (_, count) => [...recurring, ...newPrice.slice(0, count)]);
		const snapshots = (extras: RecurringCandidate[]) =>
			histories.map((history) => detectRecurringSeries([oneOff, ...history, ...extras], history.at(-1)!.date));
		const expected = histories.map((history, count) => [
			expect.objectContaining({
				cadence: 'FOUR_WEEKLY',
				amountKind: 'FIXED',
				typicalAmount: count ? '30.00' : '24.00',
				monthlyEquivalent: count ? 3250n : 2600n,
				firstDate: recurring[0].date,
				lastDate: history.at(-1)!.date,
				nextExpectedDate: addDays(history.at(-1)!.date, 28),
				latestAmount: count ? '30.00' : '24.00',
				status: 'ACTIVE',
				flags: [],
				restartTransactionIds: [],
				transactionIds: history.map(({id}) => id),
			}),
		]);
		expect({alone: snapshots([]), interleaved: snapshots([extra])}).toEqual({
			alone: expected,
			interleaved: expected,
		});
	});

	it.each([
		{
			label: 'four-weekly variable',
			dates: Array.from({length: 10}, (_, index) => addDays('2033-01-03', 28 * index)),
			amounts: ['24.00', '49.00', '18.00', '65.00', '31.00', '77.00', ...Array<string>(4).fill('30.00')],
			cadence: 'FOUR_WEEKLY',
			amountKind: 'VARIABLE',
			typicalAmount: '30.00',
			monthlyEquivalent: 3250n,
			restartIndices: [],
		},
		...[0, 1].flatMap((joiningOffset) =>
			[false, true].map((variable) => ({
				label: `monthly ${variable ? 'variable' : 'fixed'} joining at offset ${joiningOffset}`,
				dates: [
					'2033-01-03',
					'2033-02-03',
					'2033-03-03',
					...Array.from({length: 4}, (_, index) => addDays('2033-04-03', joiningOffset + 28 * index)),
				],
				amounts: [
					...(variable ? ['24.00', '4.50', '30.00'] : Array<string>(3).fill('4.50')),
					...Array<string>(4).fill('24.00'),
				],
				cadence: 'MONTHLY',
				amountKind: variable ? 'VARIABLE' : 'FIXED',
				typicalAmount: '24.00',
				monthlyEquivalent: 2400n,
				restartIndices: [],
			})),
		),
		{
			label: 'monthly variable completed before the joining payment',
			dates: ['2033-01-03', '2033-02-03', '2033-03-03', '2033-04-09', '2033-05-07', '2033-06-04', '2033-07-02'],
			amounts: ['24.00', '4.50', '30.00', ...Array<string>(4).fill('24.00')],
			cadence: 'MONTHLY',
			amountKind: 'VARIABLE',
			typicalAmount: '24.00',
			monthlyEquivalent: 2400n,
			nextExpectedDate: '2033-08-03',
			restartIndices: [3],
		},
		...[-1, 0].flatMap((joiningOffset) =>
			[false, true].map((samePrice) => ({
				label: `monthly ${samePrice ? 'fixed' : 'variable'} with a shared joining payment at offset ${joiningOffset}`,
				dates: [
					'2033-01-03',
					'2033-02-03',
					...Array.from({length: 5}, (_, index) => addDays('2033-03-03', joiningOffset + 28 * index)),
				],
				amounts: ['24.00', samePrice ? '24.00' : '4.50', ...Array<string>(5).fill('24.00')],
				cadence: 'FOUR_WEEKLY',
				amountKind: samePrice ? 'FIXED' : 'VARIABLE',
				latestAmount: '24.00',
				typicalAmount: '24.00',
				monthlyEquivalent: 2600n,
				nextExpectedDate: addDays('2033-07-21', joiningOffset),
				restartIndices: [],
			})),
		),
	])(
		'recognizes a supported $label history before a settled price',
		({label: _label, dates, amounts, restartIndices, ...expected}) => {
			const rows = dates.map((date, index) => payment(date, amounts[index]));
			const supported = rows.slice(0, 3);
			expect(detectRecurringSeries(supported, supported.at(-1)!.date)).toEqual([
				expect.objectContaining({
					cadence: 'MONTHLY',
					amountKind: expected.amountKind,
					transactionIds: supported.map(({id}) => id),
				}),
			]);
			expect(detectRecurringSeries(rows, rows.at(-1)!.date)).toEqual([
				expect.objectContaining({
					...expected,
					latestAmount: amounts.at(-1),
					status: 'ACTIVE',
					flags: [],
					restartTransactionIds: restartIndices.map((index) => rows[index].id),
					firstDate: rows[0].date,
					lastDate: rows.at(-1)!.date,
					transactionIds: rows.map(({id}) => id),
				}),
			]);
		},
	);

	it('needs three monthly payments', () => {
		expect(detectRecurringSeries(monthly(3, ['2026-08', '2026-09'], '9.99'), TODAY)).toEqual([]);
	});

	it('detects weekly, four-weekly and quarterly payments with their monthly equivalents', () => {
		const weekly = ['2026-09-19', '2026-09-26', '2026-10-03', '2026-10-10', '2026-10-17'].map((date) =>
			payment(date, '6.00', {merchantKey: 'EXPENSE:example lessons'}),
		);
		const quarterly = ['2026-01-15', '2026-04-15', '2026-07-15', '2026-10-15'].map((date) =>
			payment(date, '90.00', {merchantKey: 'EXPENSE:example water'}),
		);

		const fourWeekly = Array.from({length: 6}, (_, index) =>
			payment(addDays('2026-05-03', 28 * index), '12.00', {merchantKey: 'EXPENSE:example four-weekly lessons'}),
		);
		const series = detectRecurringSeries([...weekly, ...fourWeekly, ...quarterly], TODAY);

		expect(series).toHaveLength(3);
		const fourWeeklySeries = series.find(({cadence}) => cadence === 'FOUR_WEEKLY')!;
		const due = fourWeeklySeries.nextExpectedDate;
		expect(atDate(fourWeeklySeries, due)).toMatchObject({status: 'ACTIVE', flags: [], monthlyEquivalent: 1300n});
		expect(atDate(fourWeeklySeries, addDays(due, 5))).toMatchObject({status: 'ACTIVE', flags: ['LATE']});
		expect(atDate(fourWeeklySeries, addDays(due, 6))).toMatchObject({status: 'ENDED', flags: []});
		const onTime = payment(due, '12.00', {merchantKey: fourWeekly[0].merchantKey});
		expect(detectRecurringSeries([...fourWeekly, onTime], due)).toEqual([
			expect.objectContaining({
				cadence: 'FOUR_WEEKLY',
				nextExpectedDate: addDays(due, 28),
				restartTransactionIds: [],
				monthlyEquivalent: 1300n,
				status: 'ACTIVE',
			}),
		]);
		expect(series).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					cadence: 'FOUR_WEEKLY',
					amountKind: 'FIXED',
					typicalAmount: '12.00',
					monthlyEquivalent: 1300n,
					nextExpectedDate: addDays(fourWeekly.at(-1)!.date, 28),
					transactionIds: fourWeekly.map(({id}) => id),
				}),
				expect.objectContaining({cadence: 'WEEKLY', monthlyEquivalent: 2600n, nextExpectedDate: '2026-10-24'}),
				expect.objectContaining({
					cadence: 'QUARTERLY',
					monthlyEquivalent: 3000n,
					nextExpectedDate: '2027-01-15',
				}),
			]),
		);
	});

	it('suggests a yearly series from two payments', () => {
		const rows = [payment('2025-03-10', '120.00'), payment('2026-03-12', '120.00')];

		expect(detectRecurringSeries(rows, TODAY)).toEqual([
			expect.objectContaining({cadence: 'YEARLY', monthlyEquivalent: 1000n, nextExpectedDate: '2027-03-11'}),
		]);
	});

	it.each([
		['insurance', ['INSURANCE', 'INSURANCE']],
		['uncategorized', [null, null]],
		['mixed', ['HEALTH', 'INSURANCE']],
		['retail and a service', ['GROCERIES', 'SERVICES']],
	] as const)('suggests a yearly series from two payments of one amount for %s', (_label, categories) => {
		const rows = ['2025-03-10', '2026-03-12'].map((date, index) =>
			payment(date, '120.00', {category: categories[index]}),
		);

		expect(detectRecurringSeries(rows, TODAY)).toEqual([
			expect.objectContaining({cadence: 'YEARLY', amountKind: 'FIXED', transactionIds: rows.map(({id}) => id)}),
		]);
	});

	it.each([
		['a quiet payee', 0, true],
		['a busy payee', 4, false],
	])(
		'suggests a yearly series from two payments of one amount beside a closer payment at another price only for %s',
		(_label, extraPayments, suggested) => {
			const pair = [
				payment('2025-06-01', '100.00', {category: 'INSURANCE'}),
				payment('2026-06-08', '100.00', {category: 'INSURANCE'}),
			];
			const others = [
				payment('2026-06-01', '110.00', {category: 'INSURANCE'}),
				...['2025-08-01', '2025-10-01', '2025-12-01', '2026-02-01']
					.slice(0, extraPayments)
					.map((date) => payment(date, '35.00')),
			];

			const series = expect.objectContaining({
				cadence: 'YEARLY',
				amountKind: 'FIXED',
				transactionIds: pair.map(({id}) => id),
			});
			expect(detectRecurringSeries([...pair, ...others], TODAY)).toEqual(suggested ? [series] : []);
		},
	);

	it.each([
		['groceries', ['GROCERIES', 'GROCERIES'], ['120.00', '120.00']],
		['eating out', ['EATING_OUT', 'EATING_OUT'], ['120.00', '120.00']],
		['shopping', ['SHOPPING', 'SHOPPING'], ['120.00', '120.00']],
		['mixed retail', ['GROCERIES', 'SHOPPING'], ['120.00', '120.00']],
		['two amounts', ['INSURANCE', 'INSURANCE'], ['120.00', '240.00']],
		['a price change', ['INSURANCE', 'INSURANCE'], ['120.00', '125.00']],
	] as const)('needs a third annual payment for %s', (_label, categories, amounts) => {
		const rows = ['2025-03-10', '2026-03-12'].map((date, index) =>
			payment(date, amounts[index], {category: categories[index]}),
		);

		expect(detectRecurringSeries(rows, TODAY)).toEqual([]);
	});

	it.each([
		[['120.00', '120.00', '120.00'], 'INSURANCE', 'FIXED', '120.00', 1000n],
		[['120.00', '240.00', '180.00'], 'INSURANCE', 'VARIABLE', '180.00', 1500n],
		[['120.00', '120.00', '120.00'], 'GROCERIES', 'FIXED', '120.00', 1000n],
	] as const)('accepts eligible annual amounts %j in %s', (amounts, category, amountKind, typicalAmount, cost) => {
		const rows = ['2024-03-10', '2025-03-11', '2026-03-12'].map((date, index) =>
			payment(date, amounts[index], {category}),
		);

		expect(detectRecurringSeries(rows, TODAY)).toEqual([
			expect.objectContaining({
				cadence: 'YEARLY',
				amountKind,
				typicalAmount,
				monthlyEquivalent: cost,
				transactionIds: rows.map(({id}) => id),
			}),
		]);
	});

	it.each([
		['WEEKLY', ['2026-09-25', '2026-10-02', '2026-10-09', '2026-10-16'], 43333n, 520000n],
		['FOUR_WEEKLY', ['2026-07-24', '2026-08-21', '2026-09-18', '2026-10-16'], 10833n, 130000n],
		['MONTHLY', ['2026-07-10', '2026-08-10', '2026-09-10', '2026-10-10'], 10000n, 120000n],
		['QUARTERLY', ['2026-01-10', '2026-04-10', '2026-07-10', '2026-10-10'], 3333n, 40000n],
		['YEARLY', ['2023-10-10', '2024-10-10', '2025-10-10', '2026-10-10'], 833n, 10000n],
	] as const)('gives a %s bill of 100.00 its exact cost per year', (cadence, dates, month, year) => {
		const rows = dates.map((date) => payment(date, '100.00', {category: 'INSURANCE'}));

		expect(detectRecurringSeries(rows, TODAY)).toEqual([
			expect.objectContaining({cadence, monthlyEquivalent: month, yearlyEquivalent: year}),
		]);
	});

	it.each([2, 3])('excludes people and busy payees from annual detection with %i occurrences', (count) => {
		const dates = ['2024-03-10', '2025-03-11', '2026-03-12'].slice(-count);
		const people = dates.map((date) =>
			payment(date, '120.00', {merchantKey: 'EXPENSE:alex example', personTransfer: true}),
		);
		const categorized = dates.map((date) => payment(date, '120.00', {category: 'TRANSFER_OUT'}));
		const busy = [
			...dates.map((date) => payment(date, '120.00')),
			...['2025-05-02', '2025-07-19', '2025-09-08', '2026-01-23'].map((date) => payment(date, '18.40')),
		];

		for (const rows of [people, categorized, busy]) expect(detectRecurringSeries(rows, TODAY)).toEqual([]);
	});

	it('does not suggest a yearly series at a payee paid often in between', () => {
		const rows = [
			payment('2025-03-10', '120.00'),
			...['2025-05-02', '2025-07-19', '2025-09-08', '2026-01-23'].map((date) => payment(date, '18.40')),
			payment('2026-03-12', '120.00'),
		];

		expect(detectRecurringSeries(rows, TODAY)).toEqual([]);
	});

	it('does not suggest a yearly pair when its amount is paid again between its payments', () => {
		const coincidence = ['2025-03-10', '2025-11-02', '2026-03-12'].map((date) =>
			payment(date, '20.00', {merchantKey: 'EXPENSE:example station', category: 'TRANSPORTATION'}),
		);
		const established = [
			...['2024-03-10', '2025-03-11', '2026-03-12'].map((date) =>
				payment(date, '15.00', {merchantKey: 'EXPENSE:example registrar'}),
			),
			payment('2025-07-01', '15.00', {merchantKey: 'EXPENSE:example registrar'}),
		];
		const [spring, autumn] = [
			['2025-03-10', '2026-03-12', '240.00'],
			['2025-09-10', '2026-09-11', '240.00'],
		].map(([from, to, amount]) =>
			[from, to].map((date) => payment(date, amount, {merchantKey: 'EXPENSE:example insurer'})),
		);

		expect(detectRecurringSeries([...coincidence, ...established, ...spring, ...autumn], TODAY)).toEqual(
			expect.arrayContaining([
				expect.objectContaining({cadence: 'YEARLY', transactionIds: established.slice(0, 3).map(({id}) => id)}),
				expect.objectContaining({cadence: 'YEARLY', transactionIds: spring.map(({id}) => id)}),
				expect.objectContaining({cadence: 'YEARLY', transactionIds: autumn.map(({id}) => id)}),
			]),
		);
		expect(detectRecurringSeries(coincidence, TODAY)).toEqual([]);
	});

	it.each([
		[
			['2030-01-31', '2030-05-01', '2030-07-31', '2030-11-01'],
			'2031-02-07',
			{cadence: 'QUARTERLY', status: 'ENDED'},
			['2031-01-31', '2031-02-01'],
		],
		[
			['2028-12-31', '2030-01-01'],
			'2030-02-01',
			{cadence: 'YEARLY', status: 'ACTIVE'},
			['2030-12-31', '2031-01-01'],
		],
	] as const)('anchors %s near month-end rather than mid-month', (dates, asOf, series, nextDates) => {
		const rows = dates.map((date) => payment(date, '84.00'));
		const result = detectRecurringSeries(rows, asOf);
		expect(result).toEqual([expect.objectContaining({...series, restartTransactionIds: []})]);
		expect(nextDates).toContain(result[0].nextExpectedDate);
	});

	it('ignores irregular payments to the same shop', () => {
		const rows = ['2026-06-02', '2026-06-20', '2026-07-30', '2026-08-04', '2026-09-27', '2026-10-01'].map((date) =>
			payment(date, '15.00'),
		);

		expect(detectRecurringSeries(rows, TODAY)).toEqual([]);
	});

	it('finds a yearly bill from two payments but never a yearly transfer to a person', () => {
		const insurer = [payment('2025-09-12', '120.00'), payment('2026-09-14', '120.00')].map((row) => ({
			...row,
			merchantKey: 'EXPENSE:example insurer',
		}));
		const friend = [payment('2025-08-05', '47.00'), payment('2026-08-04', '47.00')].map((row) => ({
			...row,
			merchantKey: 'EXPENSE:alex-sam example',
			personTransfer: true,
		}));
		const counterpartyFriend = [payment('2025-07-02', '30.00'), payment('2026-07-01', '30.00')].map((row) => ({
			...row,
			merchantKey: 'EXPENSE:sam other',
			category: 'TRANSFER_OUT' as const,
		}));

		const knownPerson = [payment('2025-06-03', '25.00'), payment('2026-06-02', '25.00')].map((row) => ({
			...row,
			merchantKey: 'EXPENSE:jo sample',
		}));
		const knownPersonTransfer = {
			...payment('2026-01-15', '5.00'),
			merchantKey: 'EXPENSE:jo sample',
			personTransfer: true,
		};
		const mixed = [
			{...payment('2025-05-10', '40.00'), category: 'TRANSFER_OUT' as const},
			{...payment('2026-01-20', '12.00'), category: null},
			{...payment('2026-05-09', '40.00'), category: 'TRANSFER_OUT' as const},
		].map((row) => ({...row, merchantKey: 'EXPENSE:pat mixed'}));

		const rows = [...insurer, ...friend, ...counterpartyFriend, ...knownPerson, knownPersonTransfer, ...mixed];
		expect(detectRecurringSeries(rows, TODAY)).toEqual([
			expect.objectContaining({cadence: 'YEARLY', transactionIds: insurer.map(({id}) => id)}),
		]);
	});

	it('finds a monthly transfer to a person', () => {
		const rows = monthly(28, MAY_TO_OCT.slice(0, 5), '650.00', {
			merchantKey: 'EXPENSE:alex-sam example',
			personTransfer: true,
			category: 'TRANSFER_OUT',
		});

		expect(detectRecurringSeries(rows, TODAY)).toEqual([expect.objectContaining({cadence: 'MONTHLY'})]);
	});

	it('clamps a month-end payment day to shorter months', () => {
		const rows = [payment('2026-07-31', '5.00'), payment('2026-08-31', '5.00'), payment('2026-09-30', '5.00')];

		expect(detectRecurringSeries(rows, TODAY)[0].nextExpectedDate).toBe('2026-10-31');
		expect(detectRecurringSeries(rows.slice(0, 2), TODAY)).toEqual([]);
	});

	it('never mixes currencies and leaves the monthly cost empty until every row is converted', () => {
		const rows = [
			...monthly(2, MAY_TO_OCT, '10.00'),
			...monthly(2, MAY_TO_OCT, '10.00', {currency: 'GBP', baseAmountCents: 1150n}),
		];
		rows[rows.length - 1].baseAmountCents = null;

		const series = detectRecurringSeries(rows, TODAY);

		expect(
			series.map(({currency, monthlyEquivalent, yearlyEquivalent}) => ({
				currency,
				monthlyEquivalent,
				yearlyEquivalent,
			})),
		).toEqual(
			expect.arrayContaining([
				{currency: 'EUR', monthlyEquivalent: 1000n, yearlyEquivalent: 12000n},
				{currency: 'GBP', monthlyEquivalent: null, yearlyEquivalent: null},
			]),
		);
	});

	it('reports recurring income with its direction', () => {
		const rows = [
			...monthly(25, MAY_TO_OCT.slice(0, 5), '2500.00', {merchantKey: 'INCOME:example employer'}),
			payment('2026-10-25', '2700.00', {merchantKey: 'INCOME:example employer'}),
		];

		expect(detectRecurringSeries(rows, '2026-10-26')[0]).toMatchObject({
			direction: 'INCOME',
			cadence: 'MONTHLY',
			flags: [],
		});
	});

	it('keeps the series key when a new payment arrives', () => {
		const rows = monthly(3, MAY_TO_OCT.slice(0, 5), '29.99');
		const [before] = detectRecurringSeries(rows, '2026-09-20');
		const [after] = detectRecurringSeries([...rows, payment('2026-10-03', '29.99')], TODAY);

		expect(after.key).toBe(before.key);
		expect(after.transactionIds).toHaveLength(6);
	});

	it.each(['alex-sam example', 'alex example', 'alex-jo example'])('keeps the full payee identity %s', (laterKey) => {
		const older = monthly(28, ['2026-05', '2026-06', '2026-07'], '650.00', {
			merchantKey: 'EXPENSE:alex-sam example',
			personTransfer: true,
			name: 'Transfer to ALEX-SAM EXAMPLE',
		});
		const newer = monthly(28, ['2026-08', '2026-09', '2026-10'], '650.00', {
			merchantKey: `EXPENSE:${laterKey}`,
			name: laterKey,
		});

		const expected = laterKey === 'alex-sam example' ? [[...older, ...newer]] : [older, newer];
		expect(detectRecurringSeries([...older, ...newer], TODAY).map(({transactionIds}) => transactionIds)).toEqual(
			expected.map((rows) => rows.map(({id}) => id)),
		);
	});

	it('groups transfers from a person the same way', () => {
		const older = monthly(1, ['2026-05', '2026-06', '2026-07'], '40.00', {
			merchantKey: 'INCOME:alex-sam example',
			personTransfer: true,
			name: 'Transfer from ALEX-SAM EXAMPLE',
		});
		const newer = monthly(1, ['2026-08', '2026-09', '2026-10'], '40.00', {
			merchantKey: 'INCOME:alex-sam example',
			name: 'Alex-Sam Example',
		});

		expect(detectRecurringSeries([...older, ...newer], TODAY)).toEqual([
			expect.objectContaining({direction: 'INCOME', transactionIds: [...older, ...newer].map(({id}) => id)}),
		]);
	});

	it('does not treat a one-word transfer name as a person', () => {
		const transfers = monthly(28, MAY_TO_OCT, '50.00', {merchantKey: 'EXPENSE:transfer to example'});
		const shop = monthly(12, MAY_TO_OCT, '50.00', {merchantKey: 'EXPENSE:example'});

		expect(
			detectRecurringSeries([...transfers, ...shop], TODAY).map(({transactionIds}) => transactionIds.length),
		).toEqual([6, 6]);
	});

	it('keeps a bill’s monthly rhythm when another account pays the same payee small irregular amounts', () => {
		const bill = monthly(23, MAY_TO_OCT, '12.00', {merchantKey: 'EXPENSE:example mobile'});
		const topUps = ['2026-05-01', '2026-05-09', '2026-06-14', '2026-08-02', '2026-08-05'].map((date) =>
			payment(date, '2.50', {merchantKey: 'EXPENSE:example mobile', bankAccountId: 'account-2'}),
		);

		expect(detectRecurringSeries([...bill, ...topUps], TODAY)).toEqual([
			expect.objectContaining({cadence: 'MONTHLY', transactionIds: bill.map(({id}) => id)}),
		]);
	});

	it('keeps a person’s payments and money received apart, and merchants with similar names apart', () => {
		const rows = [
			...monthly(28, MAY_TO_OCT, '650.00', {merchantKey: 'EXPENSE:alex-sam example', personTransfer: true}),
			...monthly(2, MAY_TO_OCT, '20.00', {merchantKey: 'INCOME:alex example'}),
			...monthly(5, MAY_TO_OCT, '9.99', {merchantKey: 'EXPENSE:example cloud storage'}),
			...monthly(6, MAY_TO_OCT, '4.99', {merchantKey: 'EXPENSE:example storage'}),
		];

		expect(detectRecurringSeries(rows, TODAY).map(({transactionIds}) => transactionIds.length)).toEqual([
			6, 6, 6, 6,
		]);
	});
});
