import type {RecurringExpectedPayments} from '@wisp/contracts';

import {addDays} from '@core/time/days';

import {haveRates} from '../../utils/fx-rates';
import {createOwner} from '../../utils/owner';
import {AS_OF, MONTHS, bill, bills, byName, createRecurringOwner, monthly} from '../../utils/recurring-utils';

const firstOf = (month: string) => `${month}-01`;

const weekly = (start: string, count: number) => Array.from({length: count}, (_, week) => addDays(start, week * 7));

describe('Recurring series amounts and expected payments', () => {
	jest.setTimeout(30_000);

	it('compares a varying bill with its usual amount, and counts what was paid this month', async () => {
		const amounts = ['61.00', '95.00', '48.00', '80.00', '77.00', '160.00'];
		const owner = await createRecurringOwner(
			MONTHS.map((month, index) => bill(`${month}-05`, `-${amounts[index]}`, 'Example Energy')),
		);

		const paid = await owner.expenses();

		expect(paid.series).toEqual([
			expect.objectContaining({
				name: 'Example Energy',
				amountKind: 'VARIABLE',
				typicalAmount: '78.50',
				latestAmount: '160.00',
				amountRange: {low: '48.00', high: '160.00'},
				recentPayments: MONTHS.map((month, index) => ({date: `${month}-05`, amount: amounts[index]})),
				priceHistory: null,
				monthlyEquivalent: '160.00',
				yearlyEquivalent: '942.00',
				flags: ['HIGHER_THAN_USUAL'],
			}),
		]);
		expect(paid).toMatchObject({monthlyTotal: '160.00', yearlyTotal: '942.00'});
		expect(paid.thisMonth).toEqual({month: '2026-10', paid: '160.00', remaining: '0.00'});
		expect(await owner.summary()).toMatchObject({
			expenseMonthlyTotal: '160.00',
			upcoming: [expect.objectContaining({typicalAmount: '78.50', amountKind: 'VARIABLE'})],
			flagged: [expect.objectContaining({name: 'Example Energy', flags: ['HIGHER_THAN_USUAL']})],
		});
		await owner.hide(paid.series[0].key).expect(204);
		expect(await owner.summary()).toMatchObject({upcoming: [], flagged: []});
	});

	it('expects a varying bill’s usual amount in a month it has not been paid, and marks it late after its day', async () => {
		const amounts = ['61.00', '95.00', '48.00', '80.00', '77.00', '160.00'];
		const owner = await createRecurringOwner({
			transactionsFetchedThrough: '2026-11-08',
			transactions: MONTHS.map((month, index) => bill(`${month}-05`, `-${amounts[index]}`, 'Example Energy')),
		});
		const thisMonth = {month: '2026-11', paid: '0.00', remaining: '78.50'};

		const early = await owner.expenses('2026-11-02');
		expect(early).toMatchObject({monthlyTotal: '78.50', thisMonth});
		expect(early.series).toEqual([expect.objectContaining({monthlyEquivalent: '78.50'})]);

		const late = await owner.expenses('2026-11-08');
		expect(late.thisMonth).toEqual(thisMonth);
		expect(late.series).toEqual([expect.objectContaining({flags: expect.arrayContaining(['LATE'])})]);
	});

	it('gives a fixed price its price history from every payment, one run per price, oldest first', async () => {
		const prices = [
			...Array<string>(4).fill('4.99'),
			'9.98',
			...Array<string>(5).fill('4.99'),
			...Array<string>(3).fill('5.99'),
			'6.04',
			...Array<string>(4).fill('5.99'),
			...Array<string>(6).fill('6.59'),
		];
		const dates = weekly('2026-05-01', prices.length);
		const owner = await createRecurringOwner(
			prices.map((price, week) => bill(dates[week], `-${price}`, 'Example Delivery')),
		);

		const {series} = await owner.expenses();

		expect(series).toEqual([
			expect.objectContaining({
				name: 'Example Delivery',
				cadence: 'WEEKLY',
				amountKind: 'FIXED',
				typicalAmount: '6.59',
				priceHistory: [
					{amount: '4.99', from: '2026-05-01', to: '2026-07-03', count: 10},
					{amount: '5.99', from: '2026-07-10', to: '2026-08-28', count: 8},
					{amount: '6.59', from: '2026-09-04', to: '2026-10-09', count: 6},
				],
			}),
		]);
	});

	it('gives each counted series this month’s payments, what is due and next month’s payments, and totals them', async () => {
		const clubDates = [...MONTHS.slice(1), '2026-11'].map(firstOf);
		await haveRates('SEK', Object.fromEntries(clubDates.slice(1).map((date) => [date, '10'])));
		const owner = await createRecurringOwner({
			transactionsFetchedThrough: '2026-11-01',
			transactions: [
				...monthly('28', '-30.00', 'Example Water').slice(0, 5),
				...bills(clubDates, '-200.00', 'Example Club', {currency: 'SEK'}),
				...monthly('20', '-40.00', 'Example Internet').slice(1),
				...bills([...MONTHS.slice(1).map(firstOf), '2026-10-29'], '-50.00', 'Example Rentals'),
			],
		});

		const expenses = await owner.expenses('2026-11-01');

		const only = (name: string) => byName(expenses.series, name)[0];
		expect(only('Example Water')).toMatchObject({
			status: 'ACTIVE',
			flags: ['LATE'],
			nextExpectedDate: '2026-10-28',
			thisMonth: {
				paid: [],
				due: [
					{date: '2026-10-28', amount: '30.00', late: true},
					{date: '2026-11-28', amount: '30.00', late: false},
				],
			},
			nextMonth: {paid: [], due: [{date: '2026-12-28', amount: '30.00', late: false}]},
		});
		expect(only('Example Club')).toMatchObject({
			status: 'ACTIVE',
			monthlyEquivalent: null,
			yearlyEquivalent: null,
			thisMonth: {paid: [{date: '2026-11-01', amount: '20.00'}], due: []},
			nextMonth: {paid: [], due: [{date: '2026-12-01', amount: null, late: false}]},
		});
		expect(only('Example Internet')).toMatchObject({
			thisMonth: {paid: [], due: [{date: '2026-11-20', amount: '40.00', late: false}]},
			nextMonth: {paid: [], due: [{date: '2026-12-20', amount: '40.00', late: false}]},
		});
		expect(only('Example Rentals')).toMatchObject({
			thisMonth: {paid: [{date: '2026-10-29', amount: '50.00'}], due: []},
			nextMonth: {paid: [], due: [{date: '2026-12-01', amount: '50.00', late: false}]},
		});
		expect(await owner.named('Example Rentals', '2026-10-31')).toEqual([
			expect.objectContaining({
				thisMonth: {paid: [{date: '2026-10-01', amount: '50.00'}], due: []},
				nextMonth: {paid: [{date: '2026-10-29', amount: '50.00'}], due: []},
			}),
		]);
		expect(expenses.thisMonth).toEqual({month: '2026-11', paid: '70.00', remaining: '100.00'});
		expect(expenses.nextMonth).toEqual({month: '2026-12', remaining: '120.00'});

		await owner.hide(only('Example Internet').key).expect(204);
		const afterHide = await owner.expenses('2026-11-01');
		expect(byName(afterHide.series, 'Example Internet')).toEqual([
			expect.objectContaining({hidden: true, thisMonth: null, nextMonth: null}),
		]);
		expect(afterHide.thisMonth).toEqual({month: '2026-11', paid: '70.00', remaining: '60.00'});
		expect(afterHide.nextMonth).toEqual({month: '2026-12', remaining: '80.00'});
	});

	it('expects weekly, monthly and quarterly payments of next month across the end of a year', async () => {
		const owner = await createRecurringOwner([
			...bills(weekly('2026-10-01', 12), '-10.00', 'Example Lessons'),
			...bills(
				['2026-07-15', '2026-08-15', '2026-09-15', '2026-10-15', '2026-11-15', '2026-12-15'],
				'-25.00',
				'Example Phone',
			),
			...bills(['2026-04-10', '2026-07-10', '2026-10-10'], '-90.00', 'Example Insurer'),
			...bills(['2026-05-03', '2026-08-03', '2026-11-03'], '-60.00', 'Example Garden'),
		]);

		const december = await owner.expenses('2026-12-20');

		const only = (name: string) => byName(december.series, name)[0];
		expect(only('Example Lessons')).toMatchObject({
			cadence: 'WEEKLY',
			thisMonth: {
				paid: ['2026-12-03', '2026-12-10', '2026-12-17'].map((date) => ({date, amount: '10.00'})),
				due: ['2026-12-24', '2026-12-31'].map((date) => ({date, amount: '10.00', late: false})),
			},
			nextMonth: {
				paid: [],
				due: ['2027-01-07', '2027-01-14', '2027-01-21', '2027-01-28'].map((date) => ({
					date,
					amount: '10.00',
					late: false,
				})),
			},
		});
		expect(only('Example Phone')).toMatchObject({
			cadence: 'MONTHLY',
			nextMonth: {paid: [], due: [{date: '2027-01-15', amount: '25.00', late: false}]},
		});
		expect(only('Example Insurer')).toMatchObject({
			cadence: 'QUARTERLY',
			nextMonth: {paid: [], due: [{date: '2027-01-10', amount: '90.00', late: false}]},
		});
		expect(only('Example Garden')).toMatchObject({cadence: 'QUARTERLY', nextMonth: {paid: [], due: []}});
		expect(december.nextMonth).toEqual({month: '2027-01', remaining: '155.00'});
	});

	it('gives what is due after next month only while the 30 days reach it', async () => {
		const months = ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01'];
		const range = {asOf: '2027-01-31', from: '2027-03-01', to: '2027-03-01'};
		const owner = await createRecurringOwner({
			transactionsFetchedThrough: range.asOf,
			transactions: [
				...bills(months.map(firstOf), '-650.00', 'Example Rentals'),
				...bills(
					months.map((month) => `${month}-02`),
					'-20.00',
					'Example Internet',
				),
			],
		});
		const dueLater = async (asOf: string) =>
			(await owner.expenses(asOf)).series.map(({name, dueAfterNextMonth}) => [name, dueAfterNextMonth]);
		const firstOfMarch = {date: '2027-03-01', amount: '650.00', late: false};

		expect(await dueLater('2027-01-30')).toEqual([
			['Example Rentals', []],
			['Example Internet', []],
		]);
		expect(await dueLater(range.asOf)).toEqual([
			['Example Rentals', [firstOfMarch]],
			['Example Internet', []],
		]);
		const {payments} = await owner.expected(range);
		expect(payments.map(({date, amount}) => ({date, amount, late: false}))).toEqual([firstOfMarch]);
		const {series, nextMonth} = await owner.expenses(range.asOf);
		expect(nextMonth).toEqual({month: '2027-02', remaining: '670.00'});

		await owner.cancel(series[0].key, range.asOf).expect(204);
		expect(await dueLater(range.asOf)).toEqual(expect.arrayContaining([['Example Rentals', []]]));
		await owner.cancel(series[0].key, null).expect(204);
		await owner.hide(series[0].key).expect(204);
		expect(await dueLater(range.asOf)).toEqual(expect.arrayContaining([['Example Rentals', []]]));
	});

	describe('at the day the data counts through', () => {
		const asOf = '2026-11-19';
		const streamingPaid = {paid: [{date: '2026-11-06', amount: '50.00'}], due: []};

		it.each([
			{
				outcome: 'waits for a payment due after that day',
				fetchedThrough: '2026-10-28',
				housing: {
					status: 'ACTIVE',
					flags: [],
					nextExpectedDate: '2026-11-01',
					thisMonth: {paid: [], due: [{date: '2026-11-01', amount: '1200.00', late: false}]},
				},
				streaming: {paid: [], due: [{date: '2026-11-05', amount: '50.00', late: false}]},
				thisMonth: {month: '2026-11', paid: '0.00', remaining: '1250.00'},
				expected: ['2026-11-01 Example Housing', '2026-11-05 Example Streaming'],
				streamingDetail: ['2026-10-05', '2026-09-05', '2026-08-05'],
				listThrough: null,
				expectedThrough: '2026-10-28',
			},
			{
				outcome: 'counts a payment made on that day as paid and one due before it as late',
				fetchedThrough: '2026-11-05',
				housing: {
					status: 'ACTIVE',
					flags: ['LATE'],
					nextExpectedDate: '2026-11-01',
					thisMonth: {paid: [], due: [{date: '2026-11-01', amount: '1200.00', late: true}]},
				},
				streaming: streamingPaid,
				thisMonth: {month: '2026-11', paid: '50.00', remaining: '1200.00'},
				expected: ['2026-11-01 Example Housing'],
				streamingDetail: ['2026-11-06', '2026-10-05', '2026-09-05'],
				listThrough: '2026-11-05',
				expectedThrough: '2026-11-05',
			},
			{
				outcome: 'ends a bill whose data is out of date',
				fetchedThrough: '2026-10-01',
				housing: {status: 'ENDED', flags: [], nextExpectedDate: '2026-11-01', thisMonth: null},
				streaming: streamingPaid,
				thisMonth: {month: '2026-11', paid: '50.00', remaining: '0.00'},
				expected: [],
				streamingDetail: ['2026-11-06', '2026-10-05', '2026-09-05'],
				listThrough: asOf,
				expectedThrough: asOf,
			},
		])('$outcome, in the list, expected payments and on its transaction', async (answer) => {
			const owner = await createRecurringOwner(
				{
					transactionsFetchedThrough: answer.fetchedThrough,
					transactions: monthly('01', '-1200.00', 'Example Housing'),
				},
				{
					transactionsFetchedThrough: asOf,
					transactions: [
						...monthly('05', '-50.00', 'Example Streaming'),
						bill('2026-11-06', '-50.00', 'Example Streaming', {transactionDate: '2026-11-05'}),
					],
				},
			);
			const [housingIds, streamingIds] = owner.bankAccounts.map(({transactionIds}) => transactionIds);

			const {expenses, scope} = await owner.lists(asOf);

			expect(byName(expenses.series, 'Example Housing')).toEqual([expect.objectContaining(answer.housing)]);
			expect(byName(expenses.series, 'Example Streaming').map(({thisMonth}) => thisMonth)).toEqual([
				answer.streaming,
			]);
			expect(expenses.thisMonth).toEqual(answer.thisMonth);
			expect(scope).toMatchObject({from: '2026-11-01', through: answer.listThrough});
			expect(scope.bankAccountIds).toHaveLength(2);
			const expected = await owner.expected({asOf, from: '2026-11-01', to: '2026-11-30'});
			expect(expected.payments.map(({date, series}) => `${date} ${series.name}`)).toEqual(answer.expected);
			expect(expected).toMatchObject({scope: {through: answer.expectedThrough}});
			expect(await owner.detail(housingIds.at(-1)!, asOf)).toMatchObject({
				status: answer.housing.status,
				nextExpectedDate: answer.housing.nextExpectedDate,
			});
			expect(
				(await owner.detail(streamingIds.at(-1)!, asOf))?.payments.map(({bookingDate}) => bookingDate),
			).toEqual(answer.streamingDetail);
		});
	});

	it('expects each counted series’ payments between two dates once, across three calendar months', async () => {
		const months = ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01'];
		const range = {asOf: '2027-02-01', from: '2027-02-01', to: '2027-04-01'};
		const on = (day: string, count = months.length) => months.slice(0, count).map((month) => `${month}-${day}`);
		const owner = await createRecurringOwner({
			transactionsFetchedThrough: range.asOf,
			transactions: [
				...bills(
					['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31'],
					'-40.00',
					'Example Power',
				),
				...bills(weekly('2026-11-26', 10), '-10.00', 'Example Lessons'),
				...bills([...on('01'), '2027-01-29'], '-500.00', 'Example Rentals'),
				...bills(on('28', 5), '-30.00', 'Example Water'),
				...bills(on('15'), '-20.00', 'Example Internet'),
				...bills(on('10', 4), '-15.00', 'Example Magazine'),
				...bills(on('25'), '2500.00', 'Example Employer', {category: 'INCOME'}),
			],
		});
		const expenses = await owner.expenses(range.asOf);
		expect(byName(expenses.series, 'Example Power')[0]).toMatchObject({
			thisMonth: {paid: [], due: [{date: '2027-02-28', amount: '40.00', late: false}]},
			nextMonth: {paid: [], due: [{date: '2027-03-31', amount: '40.00', late: false}]},
		});
		await owner.hide(byName(expenses.series, 'Example Internet')[0].key).expect(204);

		const answer = await owner.expected(range);

		const dates = answer.payments.map(({date}) => date);
		expect(dates).toEqual([...dates].sort());
		expect(answer.payments.map(({date, amount, series}) => [date, series.name, amount]).sort()).toEqual(
			[
				['2027-02-28', 'Example Power', '40.00'],
				['2027-03-31', 'Example Power', '40.00'],
				...['02-04', '02-11', '02-18', '02-25', '03-04', '03-11', '03-18', '03-25', '04-01'].map((day) => [
					`2027-${day}`,
					'Example Lessons',
					'10.00',
				]),
				['2027-03-01', 'Example Rentals', '500.00'],
				['2027-04-01', 'Example Rentals', '500.00'],
				['2027-02-28', 'Example Water', '30.00'],
				['2027-03-28', 'Example Water', '30.00'],
				['2027-02-25', 'Example Employer', '2500.00'],
				['2027-03-25', 'Example Employer', '2500.00'],
			].sort(),
		);
		expect(answer).toMatchObject({
			from: range.from,
			to: range.to,
			expenseTotal: '1230.00',
			incomeTotal: '5000.00',
			baseCurrency: 'EUR',
		});
		const seriesOf = (name: string) => answer.payments.find(({series}) => series.name === name)?.series;
		expect(seriesOf('Example Water')).toMatchObject({
			direction: 'EXPENSE',
			nextExpectedDate: '2027-01-28',
			flags: ['LATE'],
		});
		expect(seriesOf('Example Employer')).toMatchObject({direction: 'INCOME'});
		const year = await owner.expected({...range, to: '2028-02-01'});
		expect(datedNames(year)).toContainEqual(['2028-01-31', 'Example Power']);
	});

	it('expects a payment due after asOf even when it is already booked', async () => {
		const owner = await createRecurringOwner(
			bills(['2026-10-15', '2026-11-15', '2026-12-15', '2027-01-15'], '-40.00', 'Example Power'),
		);

		const expected = await owner.expected({asOf: '2027-01-10', from: '2027-01-10', to: '2027-02-20'});

		expect(datedNames(expected)).toEqual([
			['2027-01-15', 'Example Power'],
			['2027-02-15', 'Example Power'],
		]);
	});

	it.each([
		{
			range: 'an end before the start',
			from: '2027-02-01',
			to: '2027-01-31',
			rule: "The end date can't be before the start date.",
		},
		{
			range: 'more than 366 days',
			from: '2027-02-01',
			to: '2028-02-02',
			rule: 'The range can cover at most 366 days.',
		},
	])('refuses expected payments for a range with $range', async ({from, to, rule}) => {
		const {agent} = await createOwner();
		const {body} = await agent.get('/recurring-series/expected').query({asOf: '2027-02-01', from, to}).expect(400);
		expect(body).toMatchObject({code: 'invalid_request', fields: [{field: 'to', rule}]});
	});

	it('names the account each recurring payment is paid from in the list, summary and expected payments, a moved one’s from its first counted payment there', async () => {
		const stream = monthly('08', '-12.00', 'Example Stream');
		const owner = await createRecurringOwner(
			[
				...stream.slice(0, 3),
				...monthly('03', '-29.99', 'Example Gym'),
				...bills(['2026-04-02', '2026-05-02', '2026-06-02'], '-15.00', 'Example Magazine'),
				...monthly('25', '2500.00', 'Example Employer', {category: 'INCOME'}).slice(0, 5),
			],
			[...stream.slice(3), ...monthly('14', '-45.00', 'Example Phone').slice(0, 5)],
		);
		const [first, second] = owner.bankAccounts.map(({id}) => id);
		const [gym] = await owner.named('Example Gym');
		await owner.hide(gym.key).expect(204);
		const paidFrom = (series: readonly {name: string; bankAccountId: string}[]) =>
			Object.fromEntries(series.map(({name, bankAccountId}) => [name, bankAccountId]));

		const {expenses, income} = await owner.lists();

		expect(paidFrom([...expenses.series, ...income.series])).toEqual({
			'Example Stream': second,
			'Example Phone': second,
			'Example Gym': first,
			'Example Magazine': first,
			'Example Employer': first,
		});
		expect(byName(expenses.series, 'Example Gym')).toEqual([expect.objectContaining({hidden: true})]);
		expect(byName(expenses.series, 'Example Magazine')).toEqual([expect.objectContaining({status: 'ENDED'})]);
		const summary = await owner.summary();
		const active = {'Example Stream': second, 'Example Phone': second, 'Example Employer': first};
		expect(paidFrom(summary.upcoming)).toEqual(active);
		expect(paidFrom(summary.flagged)).toEqual({'Example Phone': second});
		const range = {from: AS_OF, to: '2026-11-30'};
		const expected = await owner.expected({asOf: AS_OF, ...range});
		expect(paidFrom(expected.payments.map(({series}) => series))).toEqual(active);

		for (const [asOf, bankAccountId] of [
			['2026-08-07', first],
			['2026-08-08', second],
		]) {
			expect(await owner.named('Example Stream', asOf)).toEqual([expect.objectContaining({bankAccountId})]);
			expect(paidFrom((await owner.summary(asOf)).upcoming)).toMatchObject({'Example Stream': bankAccountId});
			const {payments} = await owner.expected({asOf, ...range});
			expect(paidFrom(payments.map(({series}) => series))).toMatchObject({'Example Stream': bankAccountId});
		}
	});

	it('summarizes counted bills and income with the next payments due', async () => {
		const owner = await createRecurringOwner({
			transactionsFetchedThrough: AS_OF,
			transactions: [
				...monthly('03', '-29.99', 'Example Gym'),
				...monthly('14', '-45.00', 'Example Phone').slice(0, 5),
				...bills(['2026-04-02', '2026-05-02', '2026-06-02'], '-15.00', 'Example Magazine'),
				...monthly('27', '-650.00', 'Example Housing').slice(0, 5),
				...monthly('25', '2500.00', 'Example Employer', {category: 'INCOME'}).slice(0, 5),
				...monthly('19', '900.00', 'Example Foreign Payroll', {category: 'INCOME', currency: 'NOK'}).slice(
					0,
					5,
				),
			],
		});
		const {expenses, income, scope} = await owner.lists();
		expect(scope).toMatchObject({from: '2026-10-01', through: AS_OF, bankAccountIds: [owner.bankAccounts[0].id]});
		const [phone] = byName(expenses.series, 'Example Phone');

		const summary = await owner.summary();

		expect(summary).toMatchObject({
			scope,
			expenseMonthlyTotal: '724.99',
			incomeMonthlyTotal: '2500.00',
			expenseThisMonth: expenses.thisMonth,
			incomeThisMonth: income.thisMonth,
			expenseUnconvertedCount: 0,
			incomeUnconvertedCount: 1,
			baseCurrency: 'EUR',
		});
		expect(summary.upcoming.map(({name}) => name)).toEqual([
			'Example Phone',
			'Example Foreign Payroll',
			'Example Employer',
		]);
		expect(summary.upcoming[0]).toEqual({
			key: phone.key,
			name: 'Example Phone',
			direction: 'EXPENSE',
			nextExpectedDate: '2026-10-14',
			typicalAmount: '45.00',
			amountKind: 'FIXED',
			currency: 'EUR',
			category: 'SERVICES',
			bankAccountId: owner.bankAccounts[0].id,
			merchantLogoUrl: null,
			flags: ['LATE'],
		});
		expect(summary.flagged.map(({name}) => name)).toEqual(['Example Phone']);

		await owner.hide(phone.key).expect(204);
		const hidden = await owner.summary();
		expect(hidden.upcoming.map(({name}) => name)).toEqual([
			'Example Foreign Payroll',
			'Example Employer',
			'Example Housing',
		]);
		expect(hidden).toMatchObject({expenseMonthlyTotal: '679.99', flagged: []});
		await owner.agent.get('/recurring-series/summary').expect(400);
	});
});

function datedNames({payments}: RecurringExpectedPayments): string[][] {
	return payments.map(({date, series}) => [date, series.name]);
}
