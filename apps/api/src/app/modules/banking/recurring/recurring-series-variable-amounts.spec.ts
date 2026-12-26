import {
	MAY_TO_OCT,
	isoMonth,
	monthly,
	payment,
	soonAfter,
} from '../../../../../test/fixtures/recurring-candidate.fixture';
import {atDate, detectRecurringSeries, detectUndatedRecurringSeries} from './recurring-series-detection';

const TODAY = '2026-10-17';

describe('detectRecurringSeries', () => {
	it('recognizes a variable monthly stream with a short fixed-price period and extra purchases', () => {
		const dates = ['2033-01-18', '2033-02-15', '2033-03-15', '2033-04-12', '2033-05-17', '2033-06-14'];
		const amounts = ['12.00', '12.00', '12.00', '12.00', '24.00', '5.00'];
		const recurring = dates.map((date, index) => payment(date, amounts[index]));
		const extras = ['2033-01-21', '2033-03-18', '2033-05-20'].map((date) => payment(date, '39.00'));
		expect(detectRecurringSeries([...recurring, ...extras], dates.at(-1)!)).toEqual([
			expect.objectContaining({cadence: 'MONTHLY', transactionIds: recurring.map(({id}) => id)}),
		]);
	});

	it('keeps tracking a variable bill after an early run of a stable amount ends', () => {
		const rows = [
			...monthly(3, MAY_TO_OCT.slice(0, 3), '100.00', {merchantKey: 'EXPENSE:example energy'}),
			payment('2026-08-03', '200.00', {merchantKey: 'EXPENSE:example energy'}),
			payment('2026-09-03', '50.00', {merchantKey: 'EXPENSE:example energy'}),
			payment('2026-10-03', '300.00', {merchantKey: 'EXPENSE:example energy'}),
		];

		const result = detectRecurringSeries(rows, '2026-10-20');
		expect(result).toHaveLength(1);
		expect(result[0]).toMatchObject({amountKind: 'VARIABLE', status: 'ACTIVE'});
		expect(result[0].transactionIds).toHaveLength(6);
	});

	it('does not let one isolated payment hide a later run of genuinely variable bills', () => {
		const rows = [
			...monthly(9, ['2032-01', '2032-02', '2032-03'], '16.00'),
			...monthly(9, ['2032-04', '2032-05', '2032-06'], '38.00'),
			payment('2032-07-09', '72.00'),
			payment('2032-08-09', '105.00'),
			payment('2032-09-09', '150.00'),
		];
		expect(detectRecurringSeries(rows, '2032-09-12')).toEqual([
			expect.objectContaining({amountKind: 'VARIABLE', transactionIds: rows.map(({id}) => id)}),
		]);
	});

	it('assigns an isolated payment to the series with an empty cycle, not to a sibling with the same amount', () => {
		const older = monthly(11, ['2039-01', '2039-02', '2039-03'], '34.00');
		const newer = monthly(11, ['2039-04', '2039-05', '2039-06', '2039-07'], '81.00');
		const concurrent = monthly(
			24,
			['2039-01', '2039-02', '2039-03', '2039-04', '2039-05', '2039-06', '2039-07', '2039-08'],
			'320.00',
		);
		const isolated = payment('2039-08-11', '320.00');
		expect(detectRecurringSeries([...older, ...newer, ...concurrent, isolated], '2039-08-25')).toEqual([
			expect.objectContaining({
				latestAmount: '320.00',
				transactionIds: [...older, ...newer, isolated].map(({id}) => id),
			}),
			expect.objectContaining({transactionIds: concurrent.map(({id}) => id)}),
		]);
	});

	it.each([1, 5, 11, 16, 20, 24, 28])('does not merge staggered variable plans billed on day %i', (day) => {
		const ongoing = Array.from({length: 29}, (_, index) => {
			const month = new Date(Date.UTC(2042, index, 11)).toISOString().slice(0, 10);
			return payment(month, index % 2 ? '36.00' : '15.00');
		});
		const other = Array.from({length: 4}, (_, index) =>
			payment(
				`2042-${String(index + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
				index % 2 ? '600.00' : '300.00',
			),
		);
		const ongoingIds = new Set(ongoing.map(({id}) => id));
		const otherIds = new Set(other.map(({id}) => id));
		const result = detectRecurringSeries([...ongoing, ...other], '2044-05-12');
		expect(
			result.every(
				({transactionIds}) =>
					!(transactionIds.some((id) => ongoingIds.has(id)) && transactionIds.some((id) => otherIds.has(id))),
			),
		).toBe(true);
	});

	it.each([1, 2])('does not combine variable streams when the shorter stream skips %i cycles', (skipped) => {
		const ongoing = Array.from({length: 29}, (_, index) =>
			payment(new Date(Date.UTC(2042, index, 11)).toISOString().slice(0, 10), index % 2 ? '36.00' : '15.00'),
		);
		const other = [0, 1, 2 + skipped, 3 + skipped].map((month, index) =>
			payment(new Date(Date.UTC(2042, month, 24)).toISOString().slice(0, 10), index % 2 ? '600.00' : '300.00'),
		);
		const ongoingIds = new Set(ongoing.map(({id}) => id));
		const otherIds = new Set(other.map(({id}) => id));
		const result = detectRecurringSeries([...ongoing, ...other], '2044-05-12');
		expect(
			result.every(
				({transactionIds}) =>
					!(transactionIds.some((id) => ongoingIds.has(id)) && transactionIds.some((id) => otherIds.has(id))),
			),
		).toBe(true);
	});

	it('keeps occasional extra charges in a variable monthly bill without inventing another stream', () => {
		const amounts = ['55.00', '135.00', '85.00', '175.00', '235.00', '115.00'];
		const rows = MAY_TO_OCT.map((month, index) => payment(`${month}-20`, amounts[index]));
		const extra = payment('2026-07-20', '7.00');
		const expected = [...rows.slice(0, 3), extra, ...rows.slice(3)].map(({id}) => id);
		expect(detectRecurringSeries([...rows, extra], TODAY)).toEqual([
			expect.objectContaining({amountKind: 'VARIABLE', transactionIds: expected}),
		]);
	});

	it('does not combine overlapping variable plans into one obligation', () => {
		const dates = Array.from(
			{length: 13},
			(_, index) => `${index < 12 ? 2039 : 2040}-${String((index % 12) + 1).padStart(2, '0')}-11`,
		);
		const ongoing = dates.map((date, index) => payment(date, index % 2 ? '36.00' : '15.00'));
		const other = dates.slice(0, 4).map((date, index) => payment(date, index % 2 ? '600.00' : '300.00'));
		const result = detectRecurringSeries([...ongoing, ...other], '2040-01-12');
		expect(
			result.every(
				({transactionIds}) =>
					!(
						transactionIds.some((id) => ongoing.some((row) => row.id === id)) &&
						transactionIds.some((id) => other.some((row) => row.id === id))
					),
			),
		).toBe(true);
	});

	it('keeps one payer’s monthly payments as one stream through amount changes and one-off extras', () => {
		const income = {merchantKey: 'INCOME:example grants office', category: 'INCOME'} as const;
		const levels = ['300.00', '300.00', '300.00', '640.00', '640.00', '640.00', '640.00', '500.00', '500.00'];
		const levels2 = ['500.00', '220.00', '220.00', '320.00', '320.00', '320.00', '230.00', '230.00', '230.00'];
		const monthlyRows = [...levels, ...levels2].map((amount, index) =>
			payment(isoMonth(2024, 10 + index, 24), amount, income),
		);
		const extras = [
			payment('2024-12-29', '950.00', income),
			payment('2024-12-29', '310.00', income),
			payment('2025-03-22', '180.00', income),
			payment('2025-10-17', '1200.00', income),
		];
		const [series, ...rest] = detectRecurringSeries([...monthlyRows, ...extras], '2026-03-27');

		expect(rest).toEqual([]);
		expect(series).toMatchObject({
			cadence: 'MONTHLY',
			status: 'ACTIVE',
			typicalAmount: '230.00',
			transactionIds: monthlyRows.map(({id}) => id),
		});
	});

	it('keeps a salary one stream from a small start through months that vary', () => {
		const income = {merchantKey: 'INCOME:example employer', category: 'INCOME'} as const;
		const amounts = ['250.00', '250.00', '250.00', '250.00', '250.00', null, '1150.00', '1170.00', '1260.00'];
		const later = ['1330.00', '1240.00', '1500.00', '1120.00', '1220.00', '1160.00', '1210.00', '940.00', '215.00'];
		const rows = [...amounts, ...later].flatMap((amount, index) =>
			amount ? [payment(isoMonth(2024, 9 + index, 27), amount, income)] : [],
		);
		const [series, ...rest] = detectRecurringSeries(rows, '2026-03-01');

		expect(rest).toEqual([]);
		expect(series).toMatchObject({status: 'ACTIVE', transactionIds: rows.map(({id}) => id)});
	});

	it('keeps a rising variable bill when a second plan from the payer starts', () => {
		const bill = ['100.00', '140.00', '180.00', '220.00', '260.00', '300.00'].map((amount, index) =>
			payment(isoMonth(2026, 1 + index, 3), amount),
		);
		const plan = monthly(18, ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'], '20.00');

		expect(detectRecurringSeries([...bill, ...plan], '2026-06-20')).toEqual(
			expect.arrayContaining([
				expect.objectContaining({transactionIds: bill.map(({id}) => id), typicalAmount: '200.00'}),
				expect.objectContaining({transactionIds: plan.map(({id}) => id)}),
			]),
		);
	});

	it('keeps one stream when the payer also pays once from another account', () => {
		const income = {
			merchantKey: 'INCOME:example grants office',
			category: 'INCOME',
			name: 'Example Grants Office',
		} as const;
		const stream = ['100.00', '140.00', '180.00', '220.00', '260.00', '300.00'].map((amount, index) =>
			payment(isoMonth(2026, 1 + index, 24), amount, income),
		);
		const offRhythm = payment('2026-03-10', '180.00', income);
		const other = payment('2026-02-16', '15.00', {
			...income,
			bankAccountId: 'account-2',
			recurringPayeeKey: 'INCOME:example grants office',
		});
		const linked = [...stream, offRhythm].map((row) => ({
			...row,
			recurringPayeeKey: 'INCOME:example grants office',
		}));

		expect(detectRecurringSeries([...linked, other], '2026-06-26')).toEqual([
			expect.objectContaining({transactionIds: stream.map(({id}) => id), status: 'ACTIVE'}),
		]);
	});

	it('finds no bill in varying purchases with different purposes at one shop', () => {
		const shop = {merchantKey: 'EXPENSE:example marketplace'};
		const rows = [
			payment('2026-04-29', '86.52', {...shop, category: 'SHOPPING'}),
			payment('2026-06-01', '4.99', {...shop, category: 'SERVICES'}),
			payment('2026-09-01', '86.52', {...shop, category: 'SHOPPING'}),
			payment('2026-09-28', '121.12', {...shop, category: 'SHOPPING'}),
			payment('2026-09-29', '0.49', {...shop, category: 'SHOPPING'}),
			payment('2026-10-16', '79.99', {...shop, category: 'SHOPPING'}),
		];
		expect(detectRecurringSeries(rows, '2026-10-18')).toEqual([]);
	});

	it.each(['EXPENSE', 'INCOME'] as const)(
		'classifies a small quarterly subset of irregular %s payments',
		(direction) => {
			const venue = {
				merchantKey: `${direction}:example venue`,
				name: 'Example Venue',
				category: 'ENTERTAINMENT',
			} as const;
			const quarterly = ['2034-01-12', '2034-04-12', '2034-07-12', '2034-10-12'].map((date, index) =>
				payment(date, ['17.00', '41.00', '23.00', '59.00'][index], venue),
			);
			const purchases = [
				payment('2034-02-03', '11.00', venue),
				payment('2034-02-05', '79.00', venue),
				payment('2034-05-20', '37.00', venue),
				payment('2034-08-25', '97.00', venue),
				payment('2034-09-02', '53.00', venue),
				payment('2034-10-28', '101.00', venue),
			];
			const expected = expect.objectContaining({
				direction,
				cadence: 'QUARTERLY',
				amountKind: 'VARIABLE',
				transactionIds: quarterly.map(({id}) => id),
			});
			expect(detectRecurringSeries(quarterly, '2034-10-29')).toEqual([expected]);
			expect(detectRecurringSeries([...quarterly, purchases[0]], '2034-10-29')).toEqual([expected]);
			expect(
				detectRecurringSeries(
					[...quarterly, ...purchases.map((row) => ({...row, date: '2030-01-01'}))],
					'2034-10-29',
				),
			).toEqual([expected]);
			for (const rows of [[...quarterly, ...purchases], [...quarterly, ...purchases].reverse()]) {
				expect(detectRecurringSeries(rows, '2034-10-29')).toEqual(direction === 'EXPENSE' ? [] : [expected]);
			}
		},
	);

	it('finds no varying monthly bill among frequent one-off payments', () => {
		const monthlyRows = ['2034-01', '2034-02', '2034-03', '2034-04'].map((month, index) =>
			payment(`${month}-12`, ['17.00', '41.00', '23.00', '59.00'][index]),
		);
		const extras = ['11.00', '79.00', '37.00', '97.00', '53.00'].map((amount) => payment('2034-02-01', amount));
		expect(detectRecurringSeries([...monthlyRows, ...extras], '2034-04-18')).toEqual([]);
	});

	it('keeps a varying bill whose category changes partway', () => {
		const energy = {merchantKey: 'EXPENSE:example energy'};
		const rows = ['61.20', '95.40', '48.10', '120.00', '77.70', '88.30'].map((amount, index) =>
			payment(isoMonth(2026, 3 + index, 20), amount, {
				...energy,
				category: index < 3 ? 'HOUSING_AND_UTILITIES' : 'SERVICES',
			}),
		);
		expect(detectRecurringSeries(rows, '2026-08-22')).toEqual([
			expect.objectContaining({amountKind: 'VARIABLE', transactionIds: rows.map(({id}) => id)}),
		]);
	});

	it('shows an amount paid shortly before again at once, without waiting for it to repeat', () => {
		const rows = ['10.00', '10.00', '100.00', '100.00', '10.00'].map((amount, index) =>
			payment(isoMonth(2026, 1 + index, 9), amount),
		);
		expect(detectRecurringSeries(rows, '2026-05-12')).toEqual([expect.objectContaining({typicalAmount: '10.00'})]);
	});

	it('finds no recurring income in varying transfers from a person that happen to fall a month apart', () => {
		const friend = {
			merchantKey: 'INCOME:transfer from example friend',
			name: 'Transfer from EXAMPLE FRIEND',
			category: 'TRANSFER_IN',
		} as const;
		const rows = [
			payment('2024-01-26', '55.00', friend),
			payment('2024-02-25', '22.66', friend),
			payment('2024-03-31', '3.00', friend),
			payment('2024-05-03', '10.00', friend),
			payment('2024-05-31', '5.00', friend),
		];
		expect(detectRecurringSeries(rows, '2024-06-02')).toEqual([]);
	});

	it('keeps a fixed monthly transfer to a person, such as rent', () => {
		const landlord = {
			merchantKey: 'EXPENSE:example landlord',
			personTransfer: true,
			name: 'Transfer to EXAMPLE LANDLORD',
			category: 'TRANSFER_OUT',
		} as const;
		const rows = monthly(1, MAY_TO_OCT, '650.00', landlord);
		expect(detectRecurringSeries(rows, '2026-10-03')).toEqual([
			expect.objectContaining({amountKind: 'FIXED', transactionIds: rows.map(({id}) => id)}),
		]);
	});

	it('keeps weekly pay that varies with hours worked as one income stream', () => {
		const employer = {
			merchantKey: 'INCOME:example staffing payroll',
			name: 'EXAMPLE STAFFING',
			category: 'INCOME',
		} as const;
		const amounts = [
			'140.10',
			'151.80',
			'96.40',
			'182.25',
			'120.00',
			'77.80',
			'84.15',
			'133.90',
			'160.20',
			'88.60',
		];
		const rows = amounts.map((amount, index) => payment(isoMonth(2024, 1, 3 + 7 * index), amount, employer));
		const series = detectRecurringSeries(rows, '2024-03-10');
		expect(series).toEqual([
			expect.objectContaining({
				cadence: 'WEEKLY',
				amountKind: 'VARIABLE',
				direction: 'INCOME',
				transactionIds: rows.map(({id}) => id),
			}),
		]);
	});

	it('finds no weekly bill in varying weekly shopping', () => {
		const shop = {
			merchantKey: 'EXPENSE:example corner shop',
			name: 'Example Corner Shop',
			category: 'SERVICES',
		} as const;
		const amounts = ['14.10', '31.80', '9.40', '22.25', '18.00', '27.80', '8.15', '33.90'];
		const rows = amounts.map((amount, index) => payment(isoMonth(2024, 1, 3 + 7 * index), amount, shop));
		expect(detectRecurringSeries(rows, '2024-03-01')).toEqual([]);
	});

	it('does not promote two different spikes in a row', () => {
		const rows = ['10.00', '10.00', '10.00', '100.00', '300.00'].map((amount, index) =>
			payment(isoMonth(2026, 1 + index, 9), amount),
		);
		expect(detectRecurringSeries(rows, '2026-05-12')).toEqual([expect.objectContaining({typicalAmount: '10.00'})]);
	});

	it('keeps a second plan from one payer apart once it has its own monthly rhythm', () => {
		const first = monthly(
			3,
			['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'],
			'20.00',
		);
		const second = monthly(18, ['2026-08', '2026-09', '2026-10'], '9.00');

		expect(detectRecurringSeries([...first, ...second], '2026-10-19')).toEqual([
			expect.objectContaining({transactionIds: first.map(({id}) => id)}),
			expect.objectContaining({transactionIds: second.map(({id}) => id)}),
		]);
	});

	it('shows the median of a variable bill, which a one-off spike barely moves', () => {
		const amounts = ['8.00', '11.00', '8.00', '25.00', '11.00', '4.75', '4.75', '5.25', '4.75', '36.00'];
		const rows = amounts.map((amount, index) =>
			payment(isoMonth(2025, 12 + index, 23), amount, {merchantKey: 'EXPENSE:example phone'}),
		);
		const shown = (count: number, next: string[] = []) => {
			const extra = next.map((amount, index) =>
				payment(isoMonth(2025, 12 + count + index, 23), amount, {merchantKey: 'EXPENSE:example phone'}),
			);
			const history = [...rows.slice(0, count), ...extra];
			return detectRecurringSeries(history, soonAfter(history[history.length - 1].date));
		};

		expect(shown(10)).toEqual([
			expect.objectContaining({
				amountKind: 'VARIABLE',
				typicalAmount: '5.00',
				latestAmount: '36.00',
				monthlyEquivalent: 3600n,
				flags: ['HIGHER_THAN_USUAL'],
			}),
		]);
		expect(shown(10, ['35.80'])).toEqual([
			expect.objectContaining({typicalAmount: '5.00', monthlyEquivalent: 3580n, flags: []}),
		]);
		const small = ['2.00', '2.40', '2.00', '2.20', '4.50'].map((amount, index) =>
			payment(isoMonth(2026, 3 + index, 9), amount, {merchantKey: 'EXPENSE:example small bill'}),
		);
		expect(detectRecurringSeries(small, '2026-07-12')).toEqual([
			expect.objectContaining({amountKind: 'FIXED', typicalAmount: '4.50', flags: []}),
		]);
		expect(shown(10, ['6.50'])).toEqual([
			expect.objectContaining({typicalAmount: '5.00', monthlyEquivalent: 650n, flags: []}),
		]);
	});

	it('detects a monthly bill whose amount varies as one variable series', () => {
		const amounts = ['61.20', '95.40', '48.10', '120.00', '77.70', '88.30'];
		const rows = MAY_TO_OCT.map((month, index) => payment(`${month}-20`, amounts[index]));

		expect(detectRecurringSeries(rows, TODAY)).toEqual([
			expect.objectContaining({
				cadence: 'MONTHLY',
				amountKind: 'VARIABLE',
				typicalAmount: '83.00',
				monthlyEquivalent: 8830n,
				flags: [],
			}),
		]);
	});

	it('does not treat weekly variable spending as a bill', () => {
		const amounts = ['31.20', '55.10', '12.40', '80.00', '44.40'];
		const rows = ['2026-09-19', '2026-09-26', '2026-10-03', '2026-10-10', '2026-10-17'].map((date, index) =>
			payment(date, amounts[index]),
		);

		expect(detectRecurringSeries(rows, TODAY)).toEqual([]);
	});

	describe('a varying amount', () => {
		const bill = (amounts: string[]) =>
			amounts.map((amount, index) =>
				payment(isoMonth(2026, 1 + index, 5), amount, {category: 'HOUSING_AND_UTILITIES'}),
			);

		it('shows the median of the last six payments with their range and history, and costs the median a month', () => {
			const rows = bill(['300.00', '61.00', '95.00', '48.00', '120.00', '77.00', '82.00']);
			const [series] = detectRecurringSeries(rows, '2026-08-01');

			expect(series).toMatchObject({
				amountKind: 'VARIABLE',
				typicalAmount: '79.50',
				latestAmount: '82.00',
				amountRange: {low: '48.00', high: '120.00'},
				monthlyEquivalent: 7950n,
				flags: [],
			});
			expect(series.recentPayments).toEqual(
				rows.slice(1).map(({date, amountCents}) => ({date, amount: (Number(amountCents) / 100).toFixed(2)})),
			);
		});

		it('flags a bill whose latest payment is clearly above every recent one', () => {
			const rows = bill(['61.00', '95.00', '48.00', '80.00', '77.00', '160.00']);

			expect(detectRecurringSeries(rows, '2026-06-10')).toEqual([
				expect.objectContaining({typicalAmount: '78.50', flags: ['HIGHER_THAN_USUAL']}),
			]);
			const [undated] = detectUndatedRecurringSeries(rows);
			expect(atDate(undated, '2026-06-10', true)).toMatchObject({status: 'ENDED', flags: ['HIGHER_THAN_USUAL']});
			expect(atDate(undated, '2026-12-10', true)).toMatchObject({status: 'ENDED', flags: []});
			expect(
				detectRecurringSeries(bill(['61.00', '95.00', '48.00', '80.00', '77.00', '99.00']), '2026-06-10'),
			).toEqual([expect.objectContaining({flags: []})]);
			const income = rows.map((row) => ({
				...row,
				merchantKey: 'INCOME:example employer',
				category: 'INCOME' as const,
			}));
			expect(detectRecurringSeries(income, '2026-06-10')).toEqual([expect.objectContaining({flags: []})]);
			expect(detectRecurringSeries(rows, '2026-09-01')).toEqual([
				expect.objectContaining({status: 'ENDED', flags: []}),
			]);
		});

		it('keeps a fixed price exact, without a range or history', () => {
			const [series] = detectRecurringSeries(monthly(8, MAY_TO_OCT, '12.99'), TODAY);

			expect(series).toMatchObject({
				amountKind: 'FIXED',
				typicalAmount: '12.99',
				amountRange: null,
				recentPayments: [],
			});
		});

		it('counts this month at what was paid once its payment is in', () => {
			const rows = bill(['61.00', '95.00', '48.00', '120.00', '77.00', '140.00']);

			expect(detectRecurringSeries(rows, '2026-06-20')).toEqual([
				expect.objectContaining({typicalAmount: '86.00', monthlyEquivalent: 14000n}),
			]);
			expect(detectRecurringSeries(rows, '2026-07-02')).toEqual([
				expect.objectContaining({typicalAmount: '86.00', monthlyEquivalent: 8600n}),
			]);
		});
	});
});
