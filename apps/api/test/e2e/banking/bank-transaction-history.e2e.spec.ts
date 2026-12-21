import {INestApplication} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {BankTransactionBreakdownPeriod, BankTransactionsResponse} from '@wisp/contracts';
import {createHash} from 'node:crypto';
import TestAgent from 'supertest/lib/agent';
import type {DeepPartial} from 'typeorm';
import {Repository} from 'typeorm';

import type {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {MerchantLogo} from '@modules/banking/merchant-logos/merchant-logo.entity';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';

import {BankingFixtures, CURRENCY_EXCHANGE_EVENT, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

const BREAKDOWN = '/bank-transactions/breakdown';
const CASH_FLOW = '/bank-transactions/cash-flow';

const md5 = (value: string) => createHash('md5').update(value).digest('hex');

const named = (date: string, amount: string, name: string, overrides: DeepPartial<BankTransaction> = {}) =>
	bookedRow(date, amount, {
		description: name,
		displayDescription: name,
		merchantKey: `${amount.startsWith('-') ? 'EXPENSE' : 'INCOME'}:${name.toLowerCase()}`,
		...overrides,
	});

describe('Bank transaction history', () => {
	let app: INestApplication;
	let fixtures: BankingFixtures;

	beforeAll(() => {
		app = getApp();
		fixtures = new BankingFixtures(app);
	});

	describe('breakdown', () => {
		let agent: TestAgent;
		let otherAgent: TestAgent;
		let ownerId: string;
		const ASOF = '2026-03-10';

		beforeAll(async () => {
			const owner = await createBankingOwner(app, {baseCurrency: 'EUR'});
			const other = await createBankingOwner(app, {baseCurrency: 'EUR'});
			agent = owner.agent;
			ownerId = owner.owner.id;
			otherAgent = other.agent;
			for (const {bankAccount} of [owner, other])
				await fixtures.bankAccounts.update(bankAccount.id, {transactionsFetchedThrough: ASOF});
			const employer = {merchantKey: 'INCOME:example employer'};
			await fixtures.createTransactions(owner.bankAccount, [
				named('2025-11-15', '-50.00', 'Corner Shop', {category: 'GROCERIES'}),
				named('2025-11-20', '1000.00', 'Example Employer', {category: 'INCOME', ...employer}),
				named('2025-12-05', '-30.00', 'Corner Shop', {category: 'GROCERIES'}),
				named('2025-12-10', '-200.00', 'Example Store', {category: 'SHOPPING'}),
				named('2025-12-12', '40.00', 'Example Store', {category: 'REFUND'}),
				named('2025-12-20', '1000.00', 'Example Payroll', {category: 'INCOME'}),
				named('2025-12-21', '1500.00', 'Example Client', {category: 'INCOME'}),
				named('2025-12-22', '25.00', 'Market Stall', {category: null, merchantKey: null}),
				named('2026-01-08', '-80.00', 'Unknown Place', {category: null}),
				named('2026-01-20', '1000.00', 'Example Employer', {category: 'INCOME', ...employer}),
				named('2026-01-09', '-500.00', 'Own Savings', {category: null, ownTransferEvidence: 'IBAN'}),
				named('2026-01-09', '500.00', 'Own Savings', {category: null, ownTransferEvidence: 'IBAN'}),
				named('2026-01-10', '-300.00', 'Exchange', {
					category: null,
					categoryStatus: 'NOT_APPLICABLE',
					...CURRENCY_EXCHANGE_EVENT,
				}),
				named('2026-01-11', '-999.00', 'Foreign Shop', {category: 'SHOPPING', amountInBaseCurrency: null}),
				named('2026-02-03', '60.00', 'Example Store', {category: 'REFUND'}),
				named('2026-02-04', '-10.00', 'Corner Shop', {category: 'GROCERIES'}),
				named('2026-02-10', '150.00', 'Jane Example', {category: 'TRANSFER_IN'}),
				named('2026-03-02', '-20.00', 'Corner Shop', {category: 'GROCERIES'}),
				named('2026-03-05', '-15.00', 'Corner Shop', {category: 'GROCERIES'}),
			]);
			await fixtures.createTransactions(other.bankAccount, [
				named('2026-01-05', '-7777.00', 'Corner Shop', {category: 'GROCERIES'}),
				named('2026-01-06', '5555.00', 'Example Employer', {category: 'INCOME', ...employer}),
			]);
		});

		it('splits each month’s spending by category, net of refunds, with cash flow’s totals and the rows counted', async () => {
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
			const merchants = app.get<Repository<Merchant>>(getRepositoryToken(Merchant));
			const logos = app.get<Repository<MerchantLogo>>(getRepositoryToken(MerchantLogo));
			const image = Buffer.from('synthetic logo');
			const logo = await logos.save(
				logos.create({
					domain: 'employer.example.test',
					status: 'READY',
					image,
					version: createHash('sha256').update(image).digest('hex'),
					siteNames: ['Example Employer'],
					homepageLoaded: true,
					sourceSize: 256,
					retryAfter: new Date(0),
				}),
			);
			await merchants.save([
				...['example employer', 'example payroll'].map((key) =>
					merchants.create({
						accountId: ownerId,
						key,
						status: 'IDENTIFIED',
						brand: 'Example Employer BV',
						domain: logo.domain,
						domainConfident: true,
						logoId: logo.id,
					}),
				),
				merchants.create({accountId: ownerId, key: 'jane example', status: 'NONE'}),
			]);
			const config = app.get(ConfigService);
			config.set('MERCHANT_LOGOS_ENABLED', true);
			const query = {interval: 'year', from: '2025-01-01', to: ASOF, asOf: ASOF};
			try {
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
					merchantLogoUrl: `/merchant-logos/${logo.id}/${logo.version}`,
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
				const stall = {
					key: 'Market Stall',
					label: 'Market Stall',
					merchantLogoUrl: null,
					category: null,
					merchantGroupId: null,
				};
				const person = {
					key: `k_${md5('jane example')}`,
					label: 'Jane Example',
					merchantLogoUrl: null,
					category: 'TRANSFER_IN',
					merchantGroupId: `k_${md5('jane example')}`,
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
								{...stall, amount: '25.00', count: 1},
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
			} finally {
				config.set('MERCHANT_LOGOS_ENABLED', false);
			}
		});

		it('counts every category’s transactions in either direction on every account through the last day asked for, matching the list filtered by that category', async () => {
			const counted = await createBankingOwner(app, {baseCurrency: 'EUR'});
			await fixtures.bankAccounts.update(counted.bankAccount.id, {transactionsFetchedThrough: ASOF});
			const late = await fixtures.createBankAccount(counted.connection, {
				transactionsFetchedThrough: '2026-03-01',
			});
			const hidden = await fixtures.createBankAccount(counted.connection, {
				transactionsFetchedThrough: ASOF,
				isHidden: true,
			});
			await fixtures.createTransactions(late, [
				named('2026-02-20', '-5.00', 'Example Bakery', {category: 'GROCERIES'}),
			]);
			await fixtures.createTransactions(hidden, [
				named('2026-02-10', '-25.00', 'Example Pharmacy', {category: 'HEALTH'}),
			]);
			await fixtures.createTransactions(counted.bankAccount, [
				named('2026-03-05', '-15.00', 'Example Market', {category: 'GROCERIES'}),
				named('2026-01-05', '2500.00', 'Example Employer', {category: 'INCOME'}),
				named('2026-01-10', '-30.00', 'Example Venue', {category: 'ENTERTAINMENT'}),
				named('2026-01-12', '30.00', 'Example Venue', {category: 'ENTERTAINMENT'}),
				named('2026-01-15', '-40.00', 'Example Store', {category: 'SHOPPING', amountInBaseCurrency: null}),
				named('2026-02-01', '-500.00', 'Own Savings', {category: 'TRANSFER_OUT', ownTransferEvidence: 'IBAN'}),
				named('2026-02-02', '-12.00', 'Unknown Place', {category: null}),
				named('2026-02-04', '-8.00', 'Unclear Place', {category: 'NEEDS_REVIEW'}),
				named('2026-02-03', '-100.00', 'Exchange', {
					category: null,
					categoryStatus: 'NOT_APPLICABLE',
					...CURRENCY_EXCHANGE_EVENT,
				}),
			]);
			const query = {interval: 'year', by: 'allCategories', from: '2026-01-01', to: ASOF, asOf: ASOF};

			const {body} = await counted.agent.get(BREAKDOWN).query(query).expect(200);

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
				const {body: list} = await counted.agent
					.get('/bank-transactions')
					.query({'filter[date][from]': '2026-01-01', 'filter[date][to]': ASOF, 'filter[categories][]': key})
					.expect(200);
				expect([key, (list as BankTransactionsResponse).total]).toEqual([key, count]);
			}
		});

		it('leaves out another owner’s rows', async () => {
			const {body} = await otherAgent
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
			await agent
				.get(BREAKDOWN)
				.query({from: '2026-01-01', to: ASOF, asOf: ASOF, ...query})
				.expect(400);
		});
	});
});
