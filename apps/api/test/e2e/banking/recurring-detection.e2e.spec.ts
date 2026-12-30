import {randomUUID} from 'node:crypto';
import {DataSource} from 'typeorm';

import {seriesKey} from '@modules/banking/recurring/recurring-series-detection';
import {RecurringSeriesHide} from '@modules/banking/recurring/recurring-series-hide.entity';

import {getApp} from '../../setup/e2e.setup';
import {bankRow} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {haveRates} from '../../utils/fx-rates';
import {createOwner} from '../../utils/owner';
import {
	AS_OF,
	MONTHS,
	bill,
	bills,
	byName,
	createRecurringOwner,
	monthly,
	paymentsOf,
	storedRows,
} from '../../utils/recurring-utils';
import {refusal} from '../../utils/refusal';

const SAVINGS_IBAN = 'DE89370400440532013000';

describe('Recurring series detection', () => {
	jest.setTimeout(30_000);

	it('recognizes one payee across the bank’s name formats and accounts, and counts parallel plans apart', async () => {
		const stream = (day: string, amount: string) =>
			monthly(day, amount, 'Example Stream', {description: undefined});
		const academyRows = MONTHS.map((month, index) =>
			bankRow(`${month}-05`, '-80.00', {
				category: 'EDUCATION',
				transactionType: 'TRANSFER',
				...(index < 3 ? {description: 'To Example Academy'} : {counterpartyName: 'Example Academy'}),
			}),
		);
		const owner = await createRecurringOwner(
			[...academyRows, ...stream('16', '-30.00'), ...stream('08', '-12.00').slice(0, 3)],
			stream('08', '-12.00').slice(3),
		);
		const [mainIds, newBankIds] = owner.bankAccounts.map(({transactionIds}) => transactionIds);
		const academy = mainIds.slice(0, 6);
		const parallel = mainIds.slice(6, 12);
		const moved = [...mainIds.slice(12), ...newBankIds];
		const before = await storedRows(owner.ids);

		const {series, monthlyTotal} = await owner.expenses();

		expect(monthlyTotal).toBe('122.00');
		expect(byName(series, 'Example Academy')).toEqual([
			expect.objectContaining({
				transactionCount: 6,
				monthlyEquivalent: '80.00',
				nextExpectedDate: '2026-11-05',
				anchorDay: 5,
				status: 'ACTIVE',
				hidden: false,
			}),
		]);
		const streams = byName(series, 'Example Stream');
		expect(streams).toEqual([
			expect.objectContaining({
				transactionCount: 6,
				monthlyEquivalent: '30.00',
				nextExpectedDate: '2026-11-16',
				anchorDay: 16,
			}),
			expect.objectContaining({
				transactionCount: 6,
				monthlyEquivalent: '12.00',
				nextExpectedDate: '2026-11-08',
				anchorDay: 8,
			}),
		]);
		for (const [index, part] of [parallel, moved].entries()) {
			const {key, cadence, status, nextExpectedDate} = streams[index];
			expect(await owner.drill(key)).toEqual([...part].sort());
			expect(await owner.detail(part[0])).toEqual({
				key,
				cadence,
				status,
				nextExpectedDate,
				payments: await paymentsOf(part.slice(-3).reverse()),
			});
		}
		expect(await storedRows(owner.ids)).toEqual(before);
		const [{key}] = byName(series, 'Example Academy');
		expect(await owner.drill(key)).toEqual([...academy].sort());
		const totals = async (filter: object) =>
			(await owner.agent.get('/bank-transactions/totals').query({filter}).expect(200)).body;
		expect(await totals({recurringSeriesKey: key})).toMatchObject({
			count: 6,
			spending: '480.00',
			income: '0.00',
			net: '-480.00',
		});
		expect(await totals({recurringSeriesKey: key, date: {from: '2026-08-01'}})).toMatchObject({
			count: 3,
			spending: '240.00',
			income: '0.00',
			net: '-240.00',
		});
		const other = await createOwner();
		await other.agent
			.get('/bank-transactions/totals')
			.query({filter: {recurringSeriesKey: key}})
			.expect(404);
	});

	it('leaves out ordinary retail and irregular visits, and lists weekly bills and income', async () => {
		const weeklyDates = ['2026-09-19', '2026-09-26', '2026-10-03'];
		const groceries = bills(weeklyDates, '-8.00', 'Example Ordinary Grocery', {category: 'GROCERIES'});
		const venueVisits = [
			['2034-01-12', '-17.00'],
			['2034-04-12', '-41.00'],
			['2034-07-12', '-23.00'],
			['2034-10-12', '-59.00'],
			['2034-02-03', '-11.00'],
			['2034-02-05', '-79.00'],
			['2034-05-20', '-37.00'],
			['2034-08-25', '-97.00'],
			['2034-09-02', '-53.00'],
			['2034-10-28', '-101.00'],
		].map(([date, amount]) =>
			bill(date, amount, 'Example Leisure Venue', {category: 'ENTERTAINMENT', transactionType: 'CARD_PAYMENT'}),
		);
		const owner = await createRecurringOwner([
			...groceries,
			...venueVisits,
			...monthly('09', '-16.00', 'Example Ordinary Shop', {category: 'SHOPPING'}),
			...bills(weeklyDates, '-8.00', 'Example Weekly Lessons', {category: 'EDUCATION'}),
			...bills(weeklyDates, '36.00', 'Example Weekly Employer', {category: 'INCOME'}),
			...bills(
				['2026-07-19', '2026-08-16', '2026-09-13', '2026-10-11'],
				'-24.00',
				'Example Four-Week Membership',
				{category: 'HEALTH'},
			),
			bill('2026-04-05', '-90.00', 'Example Quarterly Bill'),
			bill('2026-07-05', '-150.00', 'Example Quarterly Bill'),
			bill('2026-10-05', '-120.00', 'Example Quarterly Bill'),
			...monthly('07', '-20.00', 'Example Mixed Purpose').map((row, index) =>
				index === 0 ? {...row, category: 'SHOPPING' as const} : row,
			),
		]);
		const before = await storedRows(owner.ids);

		const {expenses, income} = await owner.lists();

		expect(expenses.series.map(({name}) => name).sort()).toEqual([
			'Example Four-Week Membership',
			'Example Mixed Purpose',
			'Example Quarterly Bill',
			'Example Weekly Lessons',
		]);
		expect(expenses).toMatchObject({monthlyTotal: '86.00', yearlyTotal: '1032.00'});
		expect(byName(expenses.series, 'Example Four-Week Membership')).toEqual([
			expect.objectContaining({
				cadence: 'FOUR_WEEKLY',
				amountKind: 'FIXED',
				typicalAmount: '24.00',
				monthlyEquivalent: '26.00',
				transactionCount: 4,
				nextExpectedDate: '2026-11-08',
				status: 'ACTIVE',
			}),
		]);
		expect(byName(expenses.series, 'Example Quarterly Bill')).toEqual([
			expect.objectContaining({cadence: 'QUARTERLY', amountKind: 'VARIABLE', monthlyEquivalent: '40.00'}),
		]);
		expect(income.series).toEqual([expect.objectContaining({name: 'Example Weekly Employer', cadence: 'WEEKLY'})]);
		for (const firstId of [owner.ids[0], owner.ids[groceries.length]]) {
			const key = seriesKey(before.find(({id}) => id === firstId)!.merchantKey!, 'EUR', firstId);
			await owner.hide(key).expect(404, refusal(404, 'recurring_not_found'));
			await owner.agent
				.get('/bank-transactions')
				.query({filter: {recurringSeriesKey: key}})
				.expect(404);
		}
		expect(await storedRows(owner.ids)).toEqual(before);
	});

	it('lists recurring payments with cadence, amounts and flags, each opening exactly its own payments', async () => {
		await haveRates('GBP', Object.fromEntries(MONTHS.map((month) => [`${month}-03`, '0.869275'])));
		const gym = monthly('03', '-29.99', 'Example Gym', {category: 'HEALTH'});
		const owner = await createRecurringOwner(
			[
				...gym,
				...monthly('08', '-10.00', 'Example Streaming').slice(0, 5),
				bill('2026-10-08', '-11.50', 'Example Streaming'),
				...monthly('14', '-45.00', 'Example Phone').slice(0, 5),
				...bills(['2026-04-02', '2026-05-02', '2026-06-02'], '-15.00', 'Example Magazine'),
				...bills(['2024-09-12', '2025-09-12', '2026-09-14'], '-120.00', 'Example Insurer', {
					category: 'INSURANCE',
				}),
			],
			{currency: 'GBP', transactions: gym},
		);

		const {series, baseCurrency} = await owner.expenses();

		expect(baseCurrency).toBe('EUR');
		const gyms = byName(series, 'Example Gym');
		expect(gyms).toHaveLength(2);
		expect(gyms).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					cadence: 'MONTHLY',
					amountKind: 'FIXED',
					currency: 'EUR',
					typicalAmount: '29.99',
					monthlyEquivalent: '29.99',
					transactionCount: 6,
					nextExpectedDate: '2026-11-03',
					status: 'ACTIVE',
					flags: [],
					priceChange: null,
					hidden: false,
					category: 'HEALTH',
					merchantLogoUrl: null,
				}),
				expect.objectContaining({currency: 'GBP', typicalAmount: '29.99', monthlyEquivalent: '34.50'}),
			]),
		);
		expect(byName(series, 'Example Streaming')).toEqual([
			expect.objectContaining({
				typicalAmount: '11.50',
				monthlyEquivalent: '11.50',
				flags: [],
				priceChange: {amount: '1.50', since: '2026-10-08'},
			}),
		]);
		expect(byName(series, 'Example Phone')).toEqual([
			expect.objectContaining({status: 'ACTIVE', flags: ['LATE'], nextExpectedDate: '2026-10-14'}),
		]);
		expect(byName(series, 'Example Magazine')).toEqual([expect.objectContaining({status: 'ENDED'})]);
		expect(byName(series, 'Example Insurer')).toEqual([
			expect.objectContaining({
				cadence: 'YEARLY',
				monthlyEquivalent: '10.00',
				hidden: false,
				category: 'INSURANCE',
			}),
		]);
		const [euroAccount, poundAccount] = owner.bankAccounts;
		const keyIn = (currency: string) => gyms.find((entry) => entry.currency === currency)!.key;
		expect(await owner.drill(keyIn('EUR'))).toEqual(euroAccount.transactionIds.slice(0, 6).sort());
		expect(await owner.drill(keyIn('GBP'))).toEqual([...poundAccount.transactionIds].sort());
	});

	it('suggests an annual series from two payments of one amount, except for ordinary purchases', async () => {
		const annual = (
			name: string,
			category: 'GROCERIES' | 'EATING_OUT' | 'HEALTH' | 'INSURANCE' | null,
			count = 2,
		) => bills(['2024-02-18', '2025-02-18', '2026-02-18'].slice(0, count), '-84.00', name, {category});
		const owner = await createRecurringOwner([
			...annual('Example Annual Grocery', 'GROCERIES'),
			...annual('Example Annual Dinner', 'EATING_OUT'),
			...annual('Example Annual Unknown', null),
			...annual('Example Annual Membership', 'HEALTH'),
			...annual('Example Annual Cover', 'INSURANCE', 3),
		]);

		const {series} = await owner.expenses();

		expect(
			series
				.map(({name, cadence, transactionCount}) => ({name, cadence, transactionCount}))
				.sort((a, b) => a.name.localeCompare(b.name)),
		).toEqual([
			{name: 'Example Annual Cover', cadence: 'YEARLY', transactionCount: 3},
			{name: 'Example Annual Membership', cadence: 'YEARLY', transactionCount: 2},
			{name: 'Example Annual Unknown', cadence: 'YEARLY', transactionCount: 2},
		]);
	});

	it('finds rent across a settled status and a change in how the bank names the payee, once the migration refreshes merchant keys', async () => {
		const rent = (month: string, overrides: object) =>
			bankRow(`${month}-27`, '-650.00', {category: 'HOUSING_AND_UTILITIES', ...overrides});
		const owner = await createRecurringOwner([
			...MONTHS.slice(0, 4).map((month) => rent(month, {description: 'Transfer to ALEX-SAM EXAMPLE'})),
			rent('2026-09', {counterpartyName: 'Alex-Sam Exämple', description: 'rent'}),
		]);
		const {transactionRows} = bankingRepositories();
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": these are rows from before the migration, with merchant keys no writer stores now.
		await transactionRows.update(owner.ids, {merchantKey: 'EXPENSE:transfer to alex-sam example'});
		await transactionRows.update(owner.ids.slice(0, 4), {transactionStatus: 'COMPLETED'});
		await transactionRows.update(owner.ids[0], {transactionStatus: null});
		await transactionRows.update(owner.ids[4], {merchantKey: 'EXPENSE:alex-sam exämple'});
		const dataSource = getApp().get(DataSource);
		const hides = dataSource.getRepository(RecurringSeriesHide);
		const withoutKey = async () => (await storedRows(owner.ids)).map(({merchantKey: _, ...row}) => row);
		const before = await owner.expenses();
		expect(before).toMatchObject({
			monthlyTotal: '0.00',
			series: [expect.objectContaining({typicalAmount: '650.00', transactionCount: 4})],
		});
		const [legacy] = before.series;
		await owner.hide(legacy.key).expect(204);
		const saved = await hides.findBy({accountId: owner.id});
		const source = await withoutKey();

		const runner = dataSource.createQueryRunner();
		try {
			await dataSource.migrations
				.find(({name}) => name === 'RefreshBankTransactionMerchantKeysForTransferPayees20261023230000')!
				.up(runner);
		} finally {
			await runner.release();
		}

		const {series, monthlyTotal} = await owner.expenses();
		expect(series).toEqual([
			expect.objectContaining({
				cadence: 'MONTHLY',
				transactionCount: 5,
				nextExpectedDate: '2026-10-27',
				status: 'ACTIVE',
				hidden: true,
			}),
		]);
		expect(series[0].key).not.toBe(legacy.key);
		expect(monthlyTotal).toBe('0.00');
		expect(await hides.findBy({accountId: owner.id})).toEqual(saved);
		expect(await withoutKey()).toEqual(source);
		expect(await owner.drill(series[0].key)).toEqual([...owner.ids].sort());
		await owner.hide(series[0].key, false).expect(204);
		expect((await owner.expenses()).monthlyTotal).toBe('650.00');
	});

	it('leaves out irregular, internal, refunded and pending payments, income and other owners', async () => {
		const owner = await createRecurringOwner(
			[
				...bills(
					['2026-06-02', '2026-06-20', '2026-07-30', '2026-08-04', '2026-09-27', '2026-10-01'],
					'-15.00',
					'Example Shop',
				),
				...monthly('10', '-200.00', 'Example Savings', {category: null, counterpartyIban: SAVINGS_IBAN}),
				...monthly('11', '-50.00', 'Example Exchange', {
					category: null,
					bankTransactionDescription: 'Exchange',
				}),
				...monthly('12', '5.00', 'Example Refunder', {category: 'REFUND'}),
				...monthly('13', '-7.00', 'Example Pending').map((row) => ({
					...row,
					pending: true,
					transactionDate: row.bookingDate!,
				})),
				...monthly('25', '2500.00', 'Example Employer', {category: 'INCOME'}),
			],
			{iban: SAVINGS_IBAN},
			{
				currency: 'GBP',
				transactions: monthly('11', '43.00', 'Example Exchange', {
					category: null,
					bankTransactionDescription: 'Exchange',
				}),
			},
		);
		const excluded = owner.bankAccounts[0].transactionIds.slice(0, 5 * MONTHS.length);
		const rows = await storedRows(excluded);
		expect(rows.filter(({ownTransferEvidence}) => ownTransferEvidence === 'IBAN')).toHaveLength(6);
		expect(rows.filter(({financialEventType}) => financialEventType !== null)).toHaveLength(6);
		const other = await createRecurringOwner(monthly('04', '-60.00', 'Example Club'));

		const {expenses, income} = await owner.lists();

		expect(expenses.series).toEqual([]);
		expect(income.series.map(({name}) => name)).toEqual(['Example Employer']);
		expect((await other.expenses()).series.map(({name}) => name)).toEqual(['Example Club']);
		for (const id of excluded) expect(await owner.detail(id)).toBeNull();
		await other.agent
			.get(`/bank-transactions/${excluded[0]}/recurring`)
			.query({asOf: AS_OF})
			.expect(404, refusal(404, 'transaction_not_found'));
		await owner.agent
			.get(`/bank-transactions/${randomUUID()}/recurring`)
			.query({asOf: AS_OF})
			.expect(404, refusal(404, 'transaction_not_found'));
	});

	it.each(['', '2026-02-30', 'invalid'])('rejects an invalid recurring lookup date %p', async (asOf) => {
		const {agent} = await createOwner();
		await agent.get(`/bank-transactions/${randomUUID()}/recurring`).query({asOf}).expect(400);
	});

	it('lists recurring income apart from bills in the same read, and each payment’s detail lists the series’ newest payments through the given day', async () => {
		const owner = await createRecurringOwner([
			...monthly('25', '2500.00', 'Example Employer', {category: 'INCOME'}),
			...monthly('03', '-29.99', 'Example Gym'),
		]);

		const {expenses, income} = await owner.lists();

		expect(income.series).toEqual([
			expect.objectContaining({name: 'Example Employer', cadence: 'MONTHLY', typicalAmount: '2500.00'}),
		]);
		expect(expenses.series.map(({name}) => name)).toEqual(['Example Gym']);
		const salaries = owner.ids.slice(0, 6);
		const newestThroughAsOf = await paymentsOf([salaries[4], salaries[3], salaries[2]]);
		expect((await owner.detail(salaries[0]))?.payments).toEqual(newestThroughAsOf);
		expect((await owner.detail(salaries[5]))?.payments).toEqual(newestThroughAsOf);
	});
});
