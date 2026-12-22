import type {BankTransactionBreakdownPeriod, BankTransactionsResponse, TestBankTransactionInput} from '@wisp/contracts';

import {OTHER_EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {enableMerchantLogosE2e} from '../../setup/e2e.setup';
import {bankRow, createOwnerReportingIn} from '../../utils/bank-rows';
import {md5} from '../../utils/md5';
import {createOwner} from '../../utils/owner';

enableMerchantLogosE2e();

const BREAKDOWN = '/bank-transactions/breakdown';
const CASH_FLOW = '/bank-transactions/cash-flow';
const ASOF = '2026-03-10';
const EMPLOYER = {brand: 'Example Employer BV', logo: Buffer.from('synthetic logo').toString('base64')};
const PROCESSOR = 'Adyen';
const TO_SAVINGS = {counterpartyIban: OTHER_EXAMPLE_IBAN, category: null} as const;
const EXCHANGED = {description: 'Exchanged to GBP', category: null} as const;

const paid = (date: string, amount: string, name: string, overrides: Partial<TestBankTransactionInput> = {}) =>
	bankRow(date, amount, {description: name, ...overrides});

const SAVINGS = {iban: OTHER_EXAMPLE_IBAN, transactionsFetchedThrough: ASOF};

function poundAccount(exchangedOn: string) {
	return {
		currency: 'GBP',
		transactionsFetchedThrough: ASOF,
		transactions: [bankRow(exchangedOn, '80.00', EXCHANGED)],
	};
}

function createHistoryOwner() {
	return createOwnerReportingIn('EUR', [
		{
			accounts: [
				{
					transactionsFetchedThrough: ASOF,
					transactions: [
						paid('2025-11-15', '-50.00', 'Corner Shop', {category: 'GROCERIES'}),
						paid('2025-11-20', '1000.00', 'Example Employer', {category: 'INCOME', merchant: EMPLOYER}),
						paid('2025-12-05', '-30.00', 'Corner Shop', {category: 'GROCERIES'}),
						paid('2025-12-10', '-200.00', 'Example Store'),
						paid('2025-12-12', '40.00', 'Example Store', {category: 'REFUND'}),
						paid('2025-12-20', '1000.00', 'Example Payroll', {category: 'INCOME', merchant: EMPLOYER}),
						paid('2025-12-21', '1500.00', 'Example Client', {category: 'INCOME'}),
						paid('2025-12-22', '25.00', PROCESSOR, {category: null}),
						paid('2026-01-08', '-80.00', 'Unknown Place', {category: null}),
						paid('2026-01-20', '1000.00', 'Example Employer', {category: 'INCOME'}),
						paid('2026-01-09', '-500.00', 'Own Savings', TO_SAVINGS),
						paid('2026-01-09', '500.00', 'Own Savings', TO_SAVINGS),
						bankRow('2026-01-10', '-300.00', EXCHANGED),
						paid('2026-01-11', '-999.00', 'Foreign Shop', {currency: 'CHF'}),
						paid('2026-02-03', '60.00', 'Example Store', {category: 'REFUND'}),
						paid('2026-02-04', '-10.00', 'Corner Shop', {category: 'GROCERIES'}),
						paid('2026-02-10', '150.00', 'Alex Example', {category: 'TRANSFER_IN'}),
						paid('2026-03-02', '-20.00', 'Corner Shop', {category: 'GROCERIES'}),
						paid('2026-03-05', '-15.00', 'Corner Shop', {category: 'GROCERIES'}),
					],
				},
				SAVINGS,
				poundAccount('2026-01-10'),
			],
		},
	]);
}

describe('Bank transaction history', () => {
	describe('breakdown', () => {
		it('splits each month’s spending by category, net of refunds, with cash flow’s totals and the rows counted', async () => {
			const {agent} = await createHistoryOwner();
			const query = {interval: 'month', from: '2025-10-01', to: ASOF, asOf: ASOF};
			const [{body}, {body: flow}] = await Promise.all([
				agent
					.get(BREAKDOWN)
					.query({...query, by: 'category'})
					.expect(200),
				agent.get(CASH_FLOW).query(query).expect(200),
			]);

			const part = (key: string, amount: string, count = 1) => ({key, label: key, amount, count});
			expect(body).toMatchObject({
				baseCurrency: 'EUR',
				interval: 'month',
				by: 'category',
				periods: [
					{start: '2025-10-01', end: '2025-10-31', complete: false, total: null, parts: []},
					{
						start: '2025-11-01',
						end: '2025-11-30',
						complete: false,
						total: '50.00',
						parts: [part('GROCERIES', '50.00')],
					},
					{
						start: '2025-12-01',
						end: '2025-12-31',
						complete: true,
						total: '190.00',
						parts: [part('SHOPPING', '200.00'), part('GROCERIES', '30.00'), part('REFUND', '-40.00')],
					},
					{
						start: '2026-01-01',
						end: '2026-01-31',
						complete: true,
						total: '80.00',
						parts: [part('UNCATEGORIZED', '80.00')],
					},
					{
						start: '2026-02-01',
						end: '2026-02-28',
						complete: true,
						total: '-50.00',
						parts: [part('GROCERIES', '10.00'), part('REFUND', '-60.00')],
					},
					{
						start: '2026-03-01',
						end: ASOF,
						complete: false,
						total: '35.00',
						parts: [part('GROCERIES', '35.00', 2)],
					},
				],
			});
			expect(body.periods.map(({start, total}: {start: string; total: string}) => [start, total])).toEqual(
				flow.periods.map(({start, spending}: {start: string; spending: string}) => [start, spending]),
			);
		});

		it('splits each year’s income by merchant, one source per company whatever names it pays under, and the rest by name', async () => {
			const {agent} = await createHistoryOwner();
			const query = {interval: 'year', from: '2025-01-01', to: ASOF, asOf: ASOF};
			const [{body}, {body: flow}] = await Promise.all([
				agent
					.get(BREAKDOWN)
					.query({...query, by: 'source'})
					.expect(200),
				agent.get(CASH_FLOW).query(query).expect(200),
			]);

			const employer = {
				key: `b_${md5('example employer bv')}`,
				label: 'Example Employer BV',
				merchantLogoUrl: expect.stringMatching(/^\/merchant-logos\/[\w-]+\/[0-9a-f]{64}$/),
				category: 'INCOME',
				merchantGroupId: `b_${md5('example employer bv')}`,
			};
			const client = {
				key: `k_${md5('example client')}`,
				label: 'Example Client',
				merchantLogoUrl: null,
				category: 'INCOME',
				merchantGroupId: `k_${md5('example client')}`,
			};
			const processor = {
				key: PROCESSOR,
				label: PROCESSOR,
				merchantLogoUrl: null,
				category: null,
				merchantGroupId: null,
			};
			const person = {
				key: `k_${md5('alex example')}`,
				label: 'Alex Example',
				merchantLogoUrl: null,
				category: 'TRANSFER_IN',
				merchantGroupId: `k_${md5('alex example')}`,
			};
			expect(body).toMatchObject({
				baseCurrency: 'EUR',
				interval: 'year',
				by: 'source',
				periods: [
					{
						start: '2025-01-01',
						end: '2025-12-31',
						complete: false,
						total: '3525.00',
						parts: [
							{...employer, amount: '2000.00', count: 2},
							{...client, amount: '1500.00', count: 1},
							{...processor, amount: '25.00', count: 1},
						],
					},
					{
						start: '2026-01-01',
						end: ASOF,
						complete: false,
						total: '1150.00',
						parts: [
							{...employer, amount: '1000.00', count: 1},
							{...person, amount: '150.00', count: 1},
						],
					},
				],
			});
			expect(body.periods.map(({total}: {total: string}) => total)).toEqual(
				flow.periods.map(({income}: {income: string}) => income),
			);

			for (const period of body.periods as BankTransactionBreakdownPeriod[])
				for (const part of period.parts) {
					const {body: list} = await agent
						.get('/bank-transactions')
						.query({
							'filter[date][from]': period.start,
							'filter[date][to]': period.end,
							'filter[cashFlows][]': 'INCOME',
							'filter[baseAmount]': 'PRESENT',
							...(part.merchantGroupId
								? {'filter[merchantGroup]': part.merchantGroupId}
								: {'filter[incomeSource]': part.key}),
						})
						.expect(200);
					const cents = (list as BankTransactionsResponse).transactions.reduce(
						(sum, row) => sum + Math.round(Number(row.amountInBaseCurrency) * 100),
						0,
					);
					expect([part.key, cents]).toEqual([part.key, Math.round(Number(part.amount) * 100)]);
					if (!part.merchantGroupId) continue;
					const {body: merchant} = await agent.get(`/merchants/${part.merchantGroupId}`).expect(200);
					expect(merchant).toMatchObject({name: part.label, logoUrl: part.merchantLogoUrl});
				}
		});

		it('counts every category’s transactions in either direction on every account through the last day asked for, matching the list filtered by that category', async () => {
			const {agent} = await createOwnerReportingIn('EUR', [
				{
					accounts: [
						{
							transactionsFetchedThrough: ASOF,
							transactions: [
								paid('2026-03-05', '-15.00', 'Example Market', {category: 'GROCERIES'}),
								paid('2026-01-05', '2500.00', 'Example Employer', {category: 'INCOME'}),
								paid('2026-01-10', '-30.00', 'Example Venue', {category: 'ENTERTAINMENT'}),
								paid('2026-01-12', '30.00', 'Example Venue', {category: 'ENTERTAINMENT'}),
								paid('2026-01-15', '-40.00', 'Example Store', {currency: 'CHF'}),
								paid('2026-02-01', '-500.00', 'Own Savings', TO_SAVINGS),
								paid('2026-02-02', '-12.00', 'Unknown Place', {category: null}),
								paid('2026-02-04', '-8.00', 'Unclear Place', {category: 'NEEDS_REVIEW'}),
								bankRow('2026-02-03', '-100.00', EXCHANGED),
							],
						},
						{
							transactionsFetchedThrough: '2026-03-01',
							transactions: [paid('2026-02-20', '-5.00', 'Example Bakery', {category: 'GROCERIES'})],
						},
						{
							hidden: true,
							transactionsFetchedThrough: ASOF,
							transactions: [paid('2026-02-10', '-25.00', 'Example Pharmacy', {category: 'HEALTH'})],
						},
						SAVINGS,
						poundAccount('2026-02-03'),
					],
				},
			]);
			const query = {interval: 'year', by: 'allCategories', from: '2026-01-01', to: ASOF, asOf: ASOF};

			const {body} = await agent.get(BREAKDOWN).query(query).expect(200);

			const part = (key: string, amount: string, count: number) => ({key, label: key, amount, count});
			expect(body).toMatchObject({
				baseCurrency: 'EUR',
				interval: 'year',
				by: 'allCategories',
				periods: [
					{
						start: '2026-01-01',
						end: ASOF,
						complete: false,
						total: '1935.00',
						parts: [
							part('INCOME', '2500.00', 1),
							part('ENTERTAINMENT', '0.00', 2),
							part('SHOPPING', '0.00', 1),
							part('GROCERIES', '-20.00', 2),
							part('UNCATEGORIZED', '-20.00', 2),
							part('HEALTH', '-25.00', 1),
							part('TRANSFER_OUT', '-500.00', 1),
						],
					},
				],
			});
			for (const {key, count} of (body as {periods: BankTransactionBreakdownPeriod[]}).periods[0].parts) {
				const {body: list} = await agent
					.get('/bank-transactions')
					.query({'filter[date][from]': '2026-01-01', 'filter[date][to]': ASOF, 'filter[categories][]': key})
					.expect(200);
				expect([key, (list as BankTransactionsResponse).total]).toEqual([key, count]);
			}
		});

		it('leaves out another owner’s rows', async () => {
			await createHistoryOwner();
			const {agent} = await createOwner({
				bankData: [
					{
						accounts: [
							{
								transactionsFetchedThrough: ASOF,
								transactions: [
									paid('2026-01-05', '-7777.00', 'Corner Shop', {category: 'GROCERIES'}),
									paid('2026-01-06', '5555.00', 'Example Employer', {category: 'INCOME'}),
								],
							},
						],
					},
				],
			});
			const {body} = await agent
				.get(BREAKDOWN)
				.query({interval: 'year', by: 'category', from: '2025-01-01', to: ASOF, asOf: ASOF})
				.expect(200);
			expect(body.periods).toMatchObject([
				{start: '2025-01-01', end: '2025-12-31', complete: false, total: null, parts: []},
				{
					start: '2026-01-01',
					end: ASOF,
					complete: false,
					total: '7777.00',
					parts: [{key: 'GROCERIES', label: 'GROCERIES', amount: '7777.00', count: 1}],
				},
			]);
		});

		it.each([
			['240 months', {interval: 'month', from: '2006-04-01', to: ASOF, asOf: ASOF}],
			['20 years', {interval: 'year', from: '2007-01-01', to: ASOF, asOf: ASOF}],
		])('accepts exactly %s', async (_case, query) => {
			const {agent} = await createOwner();
			await agent
				.get(BREAKDOWN)
				.query({...query, by: 'category'})
				.expect(200);
		});

		it.each([
			[
				'a range that runs backwards',
				{interval: 'month', from: '2026-03-02', to: '2026-03-01', asOf: ASOF},
				'to',
				"The end date can't be before the start date.",
			],
			[
				'more than 240 months',
				{interval: 'month', from: '2006-03-31', to: ASOF, asOf: ASOF},
				'from',
				'A report by month can cover at most 240 months, counting partial ones.',
			],
			[
				'more than 20 years',
				{interval: 'year', from: '2006-12-31', to: ASOF, asOf: ASOF},
				'from',
				'A report by year can cover at most 20 years, counting partial ones.',
			],
			[
				'an end after the given date',
				{interval: 'month', from: '2026-01-01', to: '2026-03-11', asOf: ASOF},
				'to',
				"The end date can't be after the given date.",
			],
		])('explains why it rejects %s', async (_case, query, field, rule) => {
			const {agent} = await createOwner();
			const {body} = await agent
				.get(BREAKDOWN)
				.query({...query, by: 'category'})
				.expect(400);
			expect(body).toMatchObject({
				code: 'invalid_request',
				fields: [{field, rule}],
			});
		});

		it.each([
			['an unknown interval', {interval: 'fortnight', by: 'category'}],
			['an unknown dimension', {interval: 'month', by: 'merchant'}],
			['a missing dimension', {interval: 'month'}],
			['an impossible day', {interval: 'month', by: 'category', to: '2026-02-30'}],
		])('rejects %s', async (_case, query) => {
			const {agent} = await createOwner();
			await agent
				.get(BREAKDOWN)
				.query({from: '2026-01-01', to: ASOF, asOf: ASOF, ...query})
				.expect(400);
		});
	});
});
