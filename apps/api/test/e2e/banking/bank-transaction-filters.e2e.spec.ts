import {
	BANK_IMPORT_MAX_IMPORTED_ACCOUNTS,
	BANK_TRANSACTION_CATEGORIES,
	BANK_TRANSACTION_CATEGORY_FILTER_VALUES,
	BANK_TRANSACTION_SEARCH_MAX_LENGTH,
	type BankTransactionsResponse,
	INVALID_REQUEST_CODE,
	type TestBankTransactionInput,
} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';
import TestAgent from 'supertest/lib/agent';

import {MAX_QUERY_VALUES} from '@core/validation/long-addresses';
import {
	BANK_TRANSACTION_CASH_FLOW_TREATMENTS,
	BANK_TRANSACTION_FINANCIAL_EVENT_RULE_VERSION,
} from '@modules/banking/bank-transaction-financial-event';
import {fillMissingDates} from '@modules/banking/sync/enable-banking.client';
import type {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {mockBankProvider} from '../../utils/bank-provider';
import {HOLDER, TO_OWN_ACCOUNT, bankRow, createOwnerReportingIn} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {createOwner} from '../../utils/owner';
import {LIST, TOTALS} from '../../utils/report-utils';
import {connectSyncedBank} from '../../utils/synced-bank';

const COFFEE = bankRow('2026-08-26', '-4.50', {
	transactionDate: '2026-08-24',
	description: 'Coffee shop',
	counterpartyName: 'Cafe',
	category: null,
});
const GROCERIES = bankRow('2026-08-25', '-30.00', {
	description: 'Groceries',
	counterpartyName: 'Market',
	category: null,
});
const SALARY = bankRow('2026-08-20', '100.00', {description: 'Salary', counterpartyName: 'Employer', category: null});
const TRANSFER = bankRow('2026-08-10', '20.00', {description: 'Transfer', counterpartyName: 'Savings', category: null});

const ownerWith = (...transactions: TestBankTransactionInput[]) =>
	createOwner({bankData: [{accounts: [{transactions}]}]});

async function list(agent: TestAgent, query: object): Promise<BankTransactionsResponse> {
	return (await agent.get(LIST).query(query).expect(200)).body as BankTransactionsResponse;
}
const descriptions = ({transactions}: BankTransactionsResponse) => transactions.map(({description}) => description);
const sorted = (...ids: string[]) => [...ids].sort();

describe('Bank transaction filters', () => {
	afterEach(() => jest.restoreAllMocks());

	it('applies date, account, and search filters, where search matches text, an exact amount or the day shown', async () => {
		const {agent, bankData} = await createOwner({
			bankData: [{accounts: [{transactions: [COFFEE, GROCERIES, SALARY]}, {transactions: [COFFEE, TRANSFER]}]}],
		});
		const days = {from: '2026-08-21', to: '2026-08-24'};
		const bankAccountIds = [bankData[0].bankAccounts[0].id];

		const filtered = await list(agent, {filter: {date: days, bankAccountIds, search: 'coffee'}});
		expect(filtered).toMatchObject({
			total: 1,
			transactions: [{description: 'Coffee shop', bankAccountId: bankAccountIds[0]}],
		});
		expect(descriptions(await list(agent, {filter: {bankAccountIds, search: 'groceries'}}))).toEqual(['Groceries']);

		const fromOlderClient = await list(agent, {
			filter: {bookingDate: days, bankAccountIds},
			sort: {by: 'bookingDate', order: 'DESC'},
		});
		expect(descriptions(fromOlderClient)).toEqual(['Coffee shop']);

		const abroad = bankRow('2026-08-25', '-12.50', {
			description: 'Example foreign shop',
			currency: 'USD',
			instructedAmount: '11.48',
			instructedCurrency: 'EUR',
		});
		const {agent: traveller} = await ownerWith(COFFEE, GROCERIES, SALARY, abroad);
		for (const [search, description] of [
			['4,50', 'Coffee shop'],
			['-30', 'Groceries'],
			['€100.00', 'Salary'],
			['12.50', 'Example foreign shop'],
			['$12.50', 'Example foreign shop'],
			['11.48', 'Example foreign shop'],
		])
			expect(descriptions(await list(traveller, {filter: {search}}))).toEqual([description]);

		const named = (description: string) => bankRow('2026-08-20', '-1.00', {description});
		const {agent: reader} = await ownerWith(
			COFFEE,
			bankRow('2025-08-24', '-12.50', {description: 'Example Bakery'}),
			bankRow('2026-08-19', '2500.00', {description: 'Example Employer'}),
			bankRow('2026-08-19', '-1234.00', {description: 'Example Garage'}),
			named('Example 24 Aug club'),
			named('Example 12.50 menu'),
			named('Example 24-08 sale'),
			named('Example 2026-08-24 ticket'),
		);
		for (const [search, found] of [
			['24-08-2026', ['Coffee shop']],
			['24/8/2026', ['Coffee shop']],
			['24.08.2026', ['Coffee shop']],
			['2026-08-24', ['Coffee shop', 'Example 2026-08-24 ticket']],
			['August 24, 2026', ['Coffee shop']],
			['24 Aug', ['Coffee shop', 'Example 24 Aug club', 'Example Bakery']],
			['26-08-2026', []],
			['31-02-2026', []],
			['12.50', ['Example 12.50 menu', 'Example Bakery']],
			['24-08', ['Example 24-08 sale']],
			['2,500.00', ['Example Employer']],
			['+€2.500,00', ['Example Employer']],
			['1.234', ['Example Garage']],
			['\u22121\u00a0234,00\u00a0kr', ['Example Garage']],
			['12 50', []],
			['1,23', []],
			['2,50', []],
		] as const) {
			const {transactions} = await list(reader, {filter: {search}});
			expect([search, transactions.map(({description}) => description).sort()]).toEqual([
				search,
				[...found].sort(),
			]);
		}
	});

	it('filters by the day each transaction shows and names only the dates the bank sent', async () => {
		const sent = (
			id: string,
			dates: Parameters<typeof fillMissingDates>[0],
			status = 'BOOK',
		): EnableBankingTransaction => ({
			providerTransactionId: id,
			amount: '1.00',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			status,
			...fillMissingDates(dates),
		});
		const {agent, idsOf} = await connectSyncedBank(await mockBankProvider(), [
			{
				sent: [
					sent('pending', {transactionDate: '2026-08-15'}, 'PDNG'),
					sent('value-dated', {valueDate: '2026-08-14'}),
					sent('booked', {transactionDate: '2026-08-12', bookingDate: '2026-08-16'}),
					sent('later', {bookingDate: '2026-08-16'}),
				],
			},
		]);
		const [pending, valueDated, booked] = await idsOf(0);

		const {transactions} = await list(agent, {filter: {date: {from: '2026-08-12', to: '2026-08-15'}}});

		expect(transactions).toEqual(
			[
				{
					id: pending,
					date: '2026-08-15',
					transactionDate: '2026-08-15',
					bookingDate: null,
					valueDate: null,
				},
				{
					id: valueDated,
					date: '2026-08-14',
					transactionDate: null,
					bookingDate: null,
					valueDate: '2026-08-14',
				},
				{
					id: booked,
					date: '2026-08-12',
					transactionDate: '2026-08-12',
					bookingDate: '2026-08-16',
					valueDate: null,
				},
			].map((row) => expect.objectContaining(row)),
		);
	});

	it('finds a payment by its whole payment text, up to 1000 characters', async () => {
		const remittanceInformation = 'Example long transaction remittance '.padEnd(1000, 'x');
		const row = {
			amount: '1.00',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			status: 'BOOK',
			bookingDate: '2026-08-25',
		} as const;
		const {agent, idsOf} = await connectSyncedBank(await mockBankProvider(), [
			{
				sent: [
					{...row, providerTransactionId: 'long', description: 'Example payment', remittanceInformation},
					{...row, providerTransactionId: 'other', description: 'Example payment'},
				],
			},
		]);
		const [long] = await idsOf(0);

		expect(await list(agent, {filter: {search: remittanceInformation}})).toMatchObject({
			total: 1,
			transactions: [{id: long, remittanceInformation}],
		});
	});

	it.each([
		['50%', 'Example 50% off', 'Example 500 off'],
		['a_b', 'Example a_b', 'Example axb'],
		['c\\d', 'Example c\\d', 'Example cd'],
	])('searches for %s as written, in the list and its totals', async (search, match, lookalike) => {
		const {agent} = await ownerWith(
			bankRow('2026-08-25', '-1.00', {description: match}),
			bankRow('2026-08-25', '-1.00', {description: lookalike}),
		);

		expect(descriptions(await list(agent, {filter: {search}}))).toEqual([match]);
		const totals = await agent.get(TOTALS).query({filter: {search}}).expect(200);
		expect(totals.body.count).toBe(1);
	});

	it('applies one or multiple category filters, a plain value as a list of one', async () => {
		const {agent} = await ownerWith(
			{...COFFEE, category: 'GROCERIES'},
			{...GROCERIES, category: 'SHOPPING'},
			SALARY,
			TRANSFER,
		);

		const single = await list(agent, {'filter[categories][]': 'GROCERIES'});
		expect(single.total).toBe(1);
		expect(descriptions(single)).toEqual(['Coffee shop']);
		expect(await list(agent, {'filter[categories]': 'GROCERIES'})).toEqual(single);

		const multiple = await list(agent, {'filter[categories][]': ['GROCERIES', 'SHOPPING']});
		expect(multiple.total).toBe(2);
		expect(descriptions(multiple)).toEqual(['Groceries', 'Coffee shop']);
	});

	it('applies as many values as a person can choose, beside the longest texts, and refuses more than it reads', async () => {
		const {agent, bankData} = await ownerWith(
			...BANK_TRANSACTION_CATEGORIES.map((category) =>
				bankRow('2026-08-20', '-1.00', {description: category, category}),
			),
		);
		const [{id: bankAccountId}] = bankData[0].bankAccounts;
		const params = (key: string, values: readonly string[]) => values.map((value) => [key, value]);
		const read = (path: string, ...entries: string[][]) => agent.get(`${path}?${new URLSearchParams(entries)}`);

		const chosen = BANK_TRANSACTION_CATEGORIES.slice(0, 21);
		for (const key of ['filter[categories][]', 'filter[categories]']) {
			const {body} = await read(LIST, ...params(key, chosen), ['pagination[pageSize]', '50']).expect(200);
			expect(new Set(descriptions(body))).toEqual(new Set(chosen));
		}

		const others = (count: number) => Array.from({length: count}, () => randomUUID());
		const largest = [
			...params('filter[categories][]', BANK_TRANSACTION_CATEGORY_FILTER_VALUES),
			...params('filter[bankAccountIds][]', [...others(BANK_IMPORT_MAX_IMPORTED_ACCOUNTS - 1), bankAccountId]),
		];
		const {body: all} = await read(TOTALS, ...largest).expect(200);
		expect(all.count).toBe(BANK_TRANSACTION_CATEGORIES.length);

		const longest = '🏳️'.repeat(BANK_TRANSACTION_SEARCH_MAX_LENGTH);
		const full = [
			...largest,
			...params('filter[tagIds][]', others(MAX_QUERY_VALUES - largest.length - 2)),
			['filter[search]', longest],
			['filter[incomeSource]', longest],
		];
		for (const path of [LIST, TOTALS]) {
			await read(path, ...full).expect(200);
			const {body} = await read(path, ...full, ['filter[uncategorized]', 'true']).expect(400);
			expect(body).toMatchObject({
				code: INVALID_REQUEST_CODE,
				fields: [{field: 'query', rule: `Takes at most ${MAX_QUERY_VALUES} values.`}],
			});
		}
	});

	it('filters uncategorized transactions and categorization sources', async () => {
		const categorizedByAi = {categoryStatus: 'COMPLETED', categorySource: 'AI'} as const;
		const {agent, bankData} = await ownerWith(
			{...COFFEE, category: 'GROCERIES', categorySource: 'MANUAL'},
			{...GROCERIES, category: 'SHOPPING', ...categorizedByAi},
			{...SALARY, category: 'NEEDS_REVIEW', ...categorizedByAi},
			TRANSFER,
		);
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route stores no confidence with a category, so the job's is set here.
		await bankingRepositories().transactionRows.update(bankData[0].bankAccounts[0].transactionIds[2], {
			categoryConfidence: '0.980',
		});

		const uncategorized = await list(agent, {'filter[categories][]': 'UNCATEGORIZED'});
		expect(uncategorized.transactions.map(({category}) => category).sort()).toEqual(['NEEDS_REVIEW', null]);

		expect(await list(agent, {'filter[categories][]': 'NEEDS_REVIEW'})).toMatchObject({
			total: 1,
			transactions: [
				{
					description: 'Salary',
					category: 'NEEDS_REVIEW',
					categoryStatus: 'COMPLETED',
					categorySource: 'AI',
					categoryConfidence: '0.980',
				},
			],
		});

		const mixed = await list(agent, {'filter[categories][]': ['GROCERIES', 'UNCATEGORIZED']});
		expect(mixed.total).toBe(3);
		expect(descriptions(mixed).sort()).toEqual(['Coffee shop', 'Salary', 'Transfer']);

		const manual = await list(agent, {'filter[categorySources][]': 'MANUAL'});
		expect(manual.total).toBe(1);
		expect(descriptions(manual)).toEqual(['Coffee shop']);

		const byAi = await list(agent, {'filter[categorySources][]': 'AI'});
		expect(byAi.total).toBe(2);
		expect(descriptions(byAi)).toEqual(['Groceries', 'Salary']);
	});

	it('exposes and filters currency exchange events without treating them as uncategorized', async () => {
		const exchanged = {description: 'Exchanged to GBP', category: null};
		const {agent, bankData} = await createOwnerReportingIn('EUR', [
			{
				accounts: [
					{transactions: [bankRow('2026-08-15', '-10.00', exchanged), COFFEE]},
					{
						currency: 'GBP',
						transactions: [
							bankRow('2026-08-15', '8.00', {
								...exchanged,
								category: 'SHOPPING',
								categorySource: 'MANUAL',
							}),
						],
					},
				],
			},
		]);
		const [{connectionId, bankAccounts}] = bankData;
		const [[ruleExchange, coffee], [manualExchange]] = bankAccounts.map(({transactionIds}) => transactionIds);
		const event = {
			financialEventType: 'CURRENCY_EXCHANGE',
			financialEventSource: 'RULE',
			financialEventRuleVersion: BANK_TRANSACTION_FINANCIAL_EVENT_RULE_VERSION,
			cashFlowTreatment: BANK_TRANSACTION_CASH_FLOW_TREATMENTS.INTERNAL,
		};

		const exchanges = await list(agent, {'filter[financialEventTypes][]': 'CURRENCY_EXCHANGE'});
		expect(exchanges.total).toBe(2);
		expect(exchanges.transactions).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					...event,
					id: ruleExchange,
					category: null,
					categoryStatus: 'NOT_APPLICABLE',
				}),
				expect.objectContaining({
					...event,
					id: manualExchange,
					category: 'SHOPPING',
					categorySource: 'MANUAL',
				}),
			]),
		);

		const uncategorized = await list(agent, {'filter[categories][]': 'UNCATEGORIZED'});
		expect(uncategorized.transactions.map(({id}) => id)).toEqual([coffee]);

		const ofConnection = await agent.get(`/bank-connections/${connectionId}/transactions?limit=100`).expect(200);
		expect(ofConnection.body.transactions).toEqual(
			expect.arrayContaining([
				expect.objectContaining({id: ruleExchange, cashFlowTreatment: 'INTERNAL'}),
				expect.objectContaining({id: manualExchange, financialEventType: 'CURRENCY_EXCHANGE'}),
			]),
		);
	});

	it('filters by cash flow, base amount and categorization status', async () => {
		const june = (day: number) => `2026-06-${String(day).padStart(2, '0')}`;
		const own = {category: null, counterpartyIban: EXAMPLE_IBAN};
		const exchanged = {category: null, description: 'Exchanged to GBP'};
		const {agent, bankData} = await createOwnerReportingIn('EUR', [
			{
				accounts: [
					{
						name: HOLDER,
						transactions: [
							bankRow(june(1), '-10.00'),
							bankRow(june(2), '-20.00', {category: 'TRANSFER_OUT'}),
							bankRow(june(3), '5.00', {category: 'REFUND'}),
							bankRow(june(4), '1000.00', {category: 'INCOME'}),
							bankRow(june(5), '-50.00', {...TO_OWN_ACCOUNT, currency: 'CHF'}),
							bankRow(june(6), '50.00', own),
							bankRow(june(7), '-30.00', exchanged),
							bankRow(june(9), '-7.00', {currency: 'CHF'}),
							bankRow(june(10), '-3.00', {category: null, categoryStatus: 'FAILED'}),
							bankRow(june(11), '-4.00', {category: null}),
						],
					},
					{iban: EXAMPLE_IBAN},
					{currency: 'GBP', transactions: [bankRow(june(7), '25.00', exchanged)]},
				],
			},
		]);
		const [{id: bankAccountId, transactionIds}] = bankData[0].bankAccounts;
		const [expense, transferOut, refund, salary, ownOut, ownIn, currencyExchange, unconverted, failed, pending] =
			transactionIds;
		const idsFor = async (filter: Record<string, string | string[]>) => {
			const {transactions} = await list(agent, {
				'filter[bankAccountIds][]': bankAccountId,
				'pagination[pageSize]': '100',
				...filter,
			});
			return transactions.map(({id}) => id).sort();
		};

		expect(await idsFor({'filter[cashFlows][]': 'SPENDING'})).toEqual(
			sorted(expense, transferOut, refund, unconverted, failed, pending),
		);
		expect(await idsFor({'filter[cashFlows][]': 'INCOME'})).toEqual([salary]);
		expect(await idsFor({'filter[cashFlows][]': 'INTERNAL'})).toEqual(sorted(ownOut, ownIn, currencyExchange));
		expect(await idsFor({'filter[cashFlows][]': 'CURRENCY_EXCHANGE'})).toEqual([currencyExchange]);
		expect(await idsFor({'filter[cashFlows][]': 'OWN_TRANSFER'})).toEqual(sorted(ownOut, ownIn));
		expect(await idsFor({'filter[cashFlows][]': ['INCOME', 'CURRENCY_EXCHANGE']})).toEqual(
			sorted(salary, currencyExchange),
		);
		expect(await idsFor({'filter[cashFlows][]': 'SPENDING', 'filter[baseAmount]': 'PRESENT'})).toEqual(
			sorted(expense, transferOut, refund, failed, pending),
		);
		expect(await idsFor({'filter[baseAmount]': 'MISSING'})).toEqual([unconverted]);
		expect(await idsFor({'filter[cashFlows][]': 'INTERNAL', 'filter[baseAmount]': 'PRESENT'})).toEqual(
			sorted(ownIn, currencyExchange),
		);
		expect(await idsFor({'filter[categoryStatuses][]': 'FAILED'})).toEqual([failed]);
		expect(await idsFor({'filter[categoryStatuses][]': 'CATEGORIZING'})).toEqual([pending]);
		expect(await idsFor({'filter[categoryStatuses][]': ['FAILED', 'CATEGORIZING']})).toEqual(
			sorted(failed, pending),
		);
	});

	it('filters the list, its totals and its day totals by the amount in the reporting currency, ignoring filter names it does not know', async () => {
		const may = (day: number) => `2026-05-${String(day).padStart(2, '0')}`;
		const {agent, bankData} = await ownerWith(
			bankRow(may(1), '-5.00'),
			bankRow(may(2), '-10.00'),
			bankRow(may(3), '-50.00'),
			bankRow(may(4), '100.00', {category: 'INCOME'}),
			bankRow(may(5), '-200.00'),
			bankRow(may(6), '-80.00', {currency: 'USD', instructedAmount: '70.00', instructedCurrency: 'EUR'}),
			bankRow(may(7), '-60.00', {currency: 'CHF'}),
		);
		const [five, ten, fifty, hundredIn, twoHundred, converted] = bankData[0].bankAccounts[0].transactionIds;
		const idsFor = async (amount: object) =>
			(await list(agent, {filter: {amount}, pagination: {pageSize: 100}})).transactions.map(({id}) => id).sort();

		expect(await idsFor({min: '50'})).toEqual(sorted(fifty, hundredIn, twoHundred, converted));
		expect(await idsFor({max: '10.00'})).toEqual(sorted(five, ten));
		const between = {min: '10', max: '70'};
		expect(await idsFor(between)).toEqual(sorted(ten, fifty, converted));

		const withUnknownNames = {serch: 'Example Shop', amount: {...between, minimum: '100'}};
		const listed = await list(agent, {filter: withUnknownNames, pagination: {pageSize: 100}});
		expect(listed.transactions.map(({id}) => id).sort()).toEqual(sorted(ten, fifty, converted));

		const totals = await agent.get(TOTALS).query({filter: withUnknownNames}).expect(200);
		expect(totals.body).toMatchObject({
			count: 3,
			spending: '130.00',
			income: '0.00',
			excluded: {missingBaseAmount: 0},
		});
		const days = await agent
			.get(`${LIST}/day-totals`)
			.query({filter: {date: {from: may(1), to: may(31)}, amount: {min: '100'}}})
			.expect(200);
		expect(days.body.days).toEqual([
			{date: may(5), spending: '200.00', income: '0.00', net: '-200.00', count: 1},
			{date: may(4), spending: '0.00', income: '100.00', net: '100.00', count: 1},
		]);
	});

	it.each([
		['a positive page index', {'pagination[pageIndex]': '1'}, 200],
		['the dashboard page size', {'pagination[pageSize]': '5'}, 200],
		['an existing allowed page size', {'pagination[pageSize]': '50'}, 200],
		['the maximum page size', {'pagination[pageSize]': '100'}, 200],
		['a suffix in the page index', {'pagination[pageIndex]': '1oops'}, 400],
		['a space before the page index', {'pagination[pageIndex]': ' 1'}, 400],
		['a negative page index', {'pagination[pageIndex]': '-1'}, 400],
		['zero page size', {'pagination[pageSize]': '0'}, 400],
		['a page size not in the allowed options', {'pagination[pageSize]': '11'}, 400],
		['the older name of the date sort', {'sort[by]': 'bookingDate', 'sort[order]': 'ASC'}, 200],
		['an unsupported sort field', {'sort[by]': 'postedDate'}, 400],
		['an unsupported sort order', {'sort[order]': 'DOWN'}, 400],
		['a search of 1000 characters written with two UTF-16 units each', {'filter[search]': '😀'.repeat(1000)}, 200],
	])('validates list input for %s', async (_case, query, expectedStatus) => {
		const {agent} = await createOwner();

		await agent.get(LIST).query(query).expect(expectedStatus);
	});

	it.each([
		['a search longer than 1000 characters', {'filter[search]': 'x'.repeat(1001)}],
		['an invalid date', {'filter[date][from]': '2026-99-99'}],
		['a malformed bank account ID', {'filter[bankAccountIds][]': 'not-a-uuid'}],
		['an unsupported category', {'filter[categories][]': 'NOT_A_CATEGORY'}],
		['an unsupported categorization source', {'filter[categorySources][]': 'RULE'}],
		['an unsupported financial event', {'filter[financialEventTypes][]': 'TRANSFER'}],
		['an unsupported cash flow', {'filter[cashFlows][]': 'EXPENSE'}],
		['an unsupported base amount state', {'filter[baseAmount]': 'ANY'}],
		['an unsupported categorization status', {'filter[categoryStatuses][]': 'PENDING'}],
		['a negative amount', {'filter[amount][min]': '-1'}],
		['an amount that is not a number', {'filter[amount][max]': 'ten'}],
		['a lowest amount above the highest', {'filter[amount][min]': '100', 'filter[amount][max]': '10'}],
		['an invalid date in the older date name', {'filter[bookingDate][to]': '2026-02-30'}],
		['a date before the year 100', {'filter[date][from]': '0099-12-31'}],
		['a malformed recurring series key', {'filter[recurringSeriesKey]': 'F'.repeat(32)}],
		['a malformed merchant group', {'filter[merchantGroup]': 'x_1'}],
		['a malformed tag ID', {'filter[tagIds][]': 'not-a-uuid'}],
		['a flag set to anything but true', {'filter[uncategorized]': 'false'}],
		['a search sent twice', {'filter[search]': ['coffee', 'tea']}],
		['an income source longer than 1000 characters', {'filter[incomeSource]': 'x'.repeat(1001)}],
	])('rejects %s', async (_case, query) => {
		const {agent} = await createOwner();

		const refused = await agent.get(LIST).query(query).expect(400);
		expect(refused.body).toMatchObject({
			code: 'invalid_request',
			fields: expect.arrayContaining([expect.objectContaining({field: expect.stringMatching(/^filter\.\w+/)})]),
		});
		await agent.get(TOTALS).query(query).expect(400);
	});
});
