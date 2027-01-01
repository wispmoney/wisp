import {
	type BankBalanceTrend,
	type BankConnection,
	type BankTransactionBreakdown,
	type BankTransactionCashFlow,
	type BankTransactionReviewCounts,
	type BankTransaction as ListedTransaction,
	type MerchantGroup,
	type MerchantGroupsResponse,
	type OneOffPurchases,
	RECURRING_UPCOMING_DAYS,
	type RecurringExpectedPayments,
	type RecurringSummary,
	type ScopedBankTransactionsResponse,
	type ScopedPeriodSpending,
	type ScopedRecurringSeriesLists,
	type SpendingPace,
	type TagSpending,
	type TagWithCount,
} from '@wisp/contracts';
import {DataSource, IsNull} from 'typeorm';

import {Clock} from '@core/time/clock';
import {addDays, daysBetween} from '@core/time/days';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {getMerchantKeyName} from '@modules/banking/categorization/bank-transaction-merchant-key';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';
import {calendarGrid} from '@modules/banking/reports/calendar';
import {ExampleAccountRefusedError} from '@modules/example-account/errors/example-account-refused.error';
import {ExampleAccountService} from '@modules/example-account/example-account.service';

import {getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';
import {
	BALANCE_TREND,
	BREAKDOWN,
	CASH_FLOW,
	LIST,
	MERCHANTS,
	ONE_OFFS,
	PACE,
	PERIOD_SPENDING,
	RECURRING,
	type ReportReader,
	TAG_SPENDING,
	cents,
	reportReader,
} from '../../utils/report-utils';

const PAGE_SIZE = 100;

describe.each([
	['an ordinary day', '2027-05-19', '2026-05-01'],
	['1 March', '2028-03-01', '2027-03-01'],
	['31 December', '2027-12-31', '2026-12-01'],
	['29 February', '2028-02-29', '2027-02-01'],
])('the example account on %s', (_, today, firstDay) => {
	const thisMonth = `${today.slice(0, 7)}-01`;
	const range = {from: firstDay, to: today, asOf: today};
	let ownerId: string;
	let reader: ReportReader;
	let transactions: ListedTransaction[];

	const named = (name: string) => transactions.filter(({displayDescription}) => displayDescription === name);

	beforeAll(async () => {
		const owner = await createOwner();
		ownerId = owner.id;
		reader = reportReader(owner.agent);
		jest.spyOn(getApp().get(Clock), 'now').mockReturnValue(new Date(`${today}T12:00:00.000Z`));
		await getApp().get(ExampleAccountService).load(ownerId, today);
		transactions = [];
		for (let pageIndex = 0; ; pageIndex++) {
			const page = await reader.get<ScopedBankTransactionsResponse>(LIST, {
				asOf: today,
				pagination: {pageIndex, pageSize: PAGE_SIZE},
			});
			transactions.push(...page.transactions);
			if (transactions.length >= page.total) break;
		}
	}, 60_000);

	afterAll(() => jest.restoreAllMocks());

	it('lists a year of transactions from the first day through today', () => {
		const dates = transactions.map(({date}) => date!);
		expect(transactions.length).toBeGreaterThan(800);
		expect(dates.at(-1)! >= firstDay).toBe(true);
		expect(dates[0]).toBe(today);
		expect(dates).toContain(addDays(today, -1));
		expect(transactions.filter(({amountInBaseCurrency}) => amountInBaseCurrency === null)).toEqual([]);
	});

	it('knows four balances a year ago and today, and they add up in euros', async () => {
		const [connection, ...others] = await reader.get<BankConnection[]>('/bank-connections', {});
		expect(others).toEqual([]);
		expect(connection.bankAccounts.map(({name}) => name)).toEqual([
			'Everyday',
			'Savings',
			'Credit card',
			'Travel card',
		]);
		const trend = await reader.get<BankBalanceTrend>(BALANCE_TREND, {...range, interval: 'month'});
		for (const {total, unknownBalances, accounts} of trend.periods) {
			expect(unknownBalances).toBe(0);
			expect(cents(total!)).toBe(accounts.reduce((sum, {balance}) => sum + cents(balance!), 0));
		}
		const current = new Map(
			connection.bankAccounts.map(({id, currentBalanceAmount}) => [id, currentBalanceAmount]),
		);
		for (const {id, balance} of trend.periods.at(-1)!.accounts)
			expect(cents(balance!)).toBe(cents(current.get(id)!));
		expect(cents(trend.periods.at(-1)!.total!)).toBeGreaterThan(cents(trend.periods[0].total!));

		const [yearAgo] = (
			await reader.get<BankBalanceTrend>(BALANCE_TREND, {
				from: firstDay,
				to: firstDay,
				asOf: today,
				interval: 'day',
			})
		).periods;
		const openings = {Everyday: 2_418_36, Savings: 4_000_00, 'Credit card': -386_20, 'Travel card': 84_50};
		for (const [name, opening] of Object.entries(openings)) {
			const {id} = connection.bankAccounts.find((account) => account.name === name)!;
			const rows = transactions.filter(({bankAccountId}) => bankAccountId === id);
			const total = (listed: ListedTransaction[]) =>
				listed.reduce((sum, row) => sum + cents(row.amountInBaseCurrency!), opening);
			expect(cents(current.get(id)!)).toBe(total(rows));
			expect(cents(yearAgo.accounts.find((account) => account.id === id)!.balance!)).toBe(
				total(rows.filter(({date}) => date === firstDay)),
			);
		}
	});

	it('has money left over in every whole month and compares the running one with the usual', async () => {
		const cashFlow = await reader.get<BankTransactionCashFlow>(CASH_FLOW, {...range, interval: 'month'});
		const wholeMonths = cashFlow.periods.slice(0, 12);
		expect(wholeMonths.filter(({complete, net}) => !complete || cents(net) <= 0)).toEqual([]);

		const pace = await reader.get<SpendingPace>(PACE, {asOf: today});
		expect(cents(pace.usual!.byLastCoveredDay)).toBeGreaterThan(0);
		for (const interval of ['week', 'month', 'quarter'] as const) {
			const {startOf} = calendarGrid(interval);
			const spending = await reader.get<ScopedPeriodSpending>(PERIOD_SPENDING, {
				interval,
				period: startOf(addDays(startOf(today), -1)),
				asOf: today,
			});
			expect(spending.total.usual).not.toBeNull();
			expect(spending.scope).toMatchObject({newAccounts: [], laterAccounts: [], missingDays: []});
			expect(spending.categories.length).toBeGreaterThan(3);
		}
		const sources = await reader.get<BankTransactionBreakdown>(BREAKDOWN, {
			...range,
			interval: 'month',
			by: 'source',
		});
		expect(new Set(sources.periods.flatMap(({parts}) => parts.map(({label}) => label))).size).toBeGreaterThan(3);
	});

	it('shows one late bill, one risen price, and what is due in the next 30 days', async () => {
		const {expenses, income} = await reader.get<ScopedRecurringSeriesLists>(RECURRING, {asOf: today});
		expect(expenses.series.filter(({flags}) => flags.includes('LATE')).map(({name}) => name)).toEqual([
			'Luma Mobile',
		]);
		expect(
			expenses.series
				.filter(({priceChange}) => priceChange)
				.map(({name, priceChange}) => [name, priceChange!.amount]),
		).toEqual([['Netflix', '2.00']]);
		expect(expenses.series.map(({name}) => name)).toEqual(
			expect.arrayContaining([
				'Linden Court Homes',
				'Greenfield Energy',
				'Spotify',
				'Basic-Fit',
				'Kestrel Insurance',
			]),
		);
		expect(income.series.map(({name}) => name)).toEqual(['Halden & Moor', 'Tidewell Bank Interest']);

		const summary = await reader.get<RecurringSummary>(`${RECURRING}/summary`, {asOf: today});
		expect(summary.upcoming).toHaveLength(3);
		const expected = await reader.get<RecurringExpectedPayments>(`${RECURRING}/expected`, {
			asOf: today,
			from: today,
			to: addDays(today, RECURRING_UPCOMING_DAYS),
		});
		expect(cents(expected.expenseTotal)).toBeGreaterThan(100_000);
		expect(cents(expected.incomeTotal)).toBeGreaterThan(0);
	});

	it('counts moves between the accounts as own transfers and the refund against spending', async () => {
		const transfers = transactions.filter(({ownTransfer}) => ownTransfer);
		expect(new Set(transfers.map(({displayDescription}) => displayDescription))).toEqual(
			new Set(['Monthly savings', 'Credit card payment', 'Travel card top-up']),
		);
		expect(transfers.filter(({ownTransfer}) => ownTransfer!.counterpart === null)).toEqual([]);
		expect(transfers.filter(({category}) => category !== 'TRANSFER_IN' && category !== 'TRANSFER_OUT')).toEqual([]);

		const refunds = transactions.filter(({category}) => category === 'REFUND');
		expect(refunds).toHaveLength(1);
		const shop = await reader.get<MerchantGroup>(`${MERCHANTS}/${refunds[0].merchantGroupId}`, {});
		expect(shop).toMatchObject({name: 'Zara', refunded: '45.95'});
		expect(cents(shop.spent)).toBe(cents(shop.paid) - 45_95);
	});

	it('leaves three transactions to categorize, each with suggestions', async () => {
		expect(await reader.get<BankTransactionReviewCounts>(`${LIST}/review-counts`, {})).toMatchObject({
			needsReview: 3,
			uncategorized: 3,
			categorizing: 0,
			waiting: 0,
			missingBaseAmount: 0,
		});
		const open = transactions.filter(({category}) => category === 'NEEDS_REVIEW');
		expect(open.map(({date}) => daysBetween(date!, today))).toEqual([3, 13, 26]);
		expect(open.every(({categorySuggestions}) => categorySuggestions.length === 2)).toBe(true);
	});

	it('has two tagged weekends in kroner and pounds, notes, one-off purchases and merchants', async () => {
		const tags = await reader.get<TagWithCount[]>('/tags', {});
		expect(tags.map(({name}) => name)).toEqual([
			'Copenhagen weekend',
			'Friends',
			'Gifts',
			'London weekend',
			'Work',
		]);
		const currencies = (tag: string) =>
			new Set(
				transactions
					.filter(({tags}) => tags.some(({name}) => name === tag))
					.flatMap(({instructedCurrency}) => instructedCurrency ?? []),
			);
		expect(currencies('Copenhagen weekend')).toEqual(new Set(['DKK']));
		expect(currencies('London weekend')).toEqual(new Set(['GBP']));
		const year = {interval: 'custom', period: firstDay, to: today, asOf: today};
		const tagged = await reader.get<TagSpending>(TAG_SPENDING, year);
		expect(tagged.tags).toHaveLength(5);
		const thisMonthTagged = await reader.get<TagSpending>(TAG_SPENDING, {
			interval: 'month',
			period: thisMonth,
			asOf: today,
		});
		expect(thisMonthTagged.tags.length).toBeGreaterThan(0);

		expect(transactions.filter(({note}) => note).length).toBeGreaterThan(8);
		const oneOffs = await reader.get<OneOffPurchases>(ONE_OFFS, {...year, limit: 20});
		expect(oneOffs.purchases.map(({displayDescription}) => displayDescription)).toEqual(
			expect.arrayContaining(['MediaMarkt', 'IKEA']),
		);

		const {merchants} = await reader.get<MerchantGroupsResponse>(MERCHANTS, {});
		expect(merchants.map(({name}) => name)).toEqual(
			expect.arrayContaining(['Booking.com', 'IKEA', 'Lidl', 'Netflix', 'Spotify', 'Uber', 'Zara']),
		);
		expect(named('Lidl').length).toBeGreaterThan(40);
	});

	it('knows every merchant, so none is left for the AI to identify', async () => {
		const merchants = await getApp().get(DataSource).getRepository(Merchant).findBy({accountId: ownerId});
		expect(merchants.filter(({status}) => status === 'PENDING')).toEqual([]);
		expect(
			merchants
				.filter(({status}) => status === 'IDENTIFIED')
				.map(({brand, domain}) => [brand, domain])
				.sort(),
		).toEqual([
			['ALDI', 'aldi.com'],
			['Amazon', 'amazon.com'],
			['Basic-Fit', 'basic-fit.com'],
			['Bolt', 'bolt.eu'],
			['Booking.com', 'booking.com'],
			['Carrefour', 'carrefour.com'],
			['Decathlon', 'decathlon.com'],
			['Disney+', 'disneyplus.com'],
			['FlixBus', 'flixbus.com'],
			['H&M', 'hm.com'],
			['IKEA', 'ikea.com'],
			['Lidl', 'lidl.com'],
			["McDonald's", 'mcdonalds.com'],
			['MediaMarkt', 'mediamarkt.de'],
			['Netflix', 'netflix.com'],
			['Spotify', 'spotify.com'],
			['Starbucks', 'starbucks.com'],
			['Uber', 'uber.com'],
			['Zara', 'zara.com'],
		]);
		const keys = new Set(merchants.map(({key}) => key));
		const rows = await getApp()
			.get(DataSource)
			.getRepository(BankTransaction)
			.findBy({bankAccount: {bankConnection: {accountId: ownerId}}, ownTransferEvidence: IsNull()});
		expect(rows.filter(({merchantKey}) => !keys.has(getMerchantKeyName(merchantKey)!))).toEqual([]);
	});

	it('ends first setup', async () => {
		expect(await reader.get<{setupDoneAt: string | null}>('/accounts/me', {})).toMatchObject({
			setupDoneAt: expect.any(String),
			baseCurrency: 'EUR',
		});
	});

	it('refuses to load over existing data', async () => {
		await expect(getApp().get(ExampleAccountService).load(ownerId, today)).rejects.toThrow(
			ExampleAccountRefusedError,
		);
		const page = await reader.get<ScopedBankTransactionsResponse>(LIST, {asOf: today});
		expect(page.total).toBe(transactions.length);
	});
});
