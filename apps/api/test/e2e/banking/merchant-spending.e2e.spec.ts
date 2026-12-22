import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {MERCHANT_ERROR_MESSAGES, type ScopedMerchantRanking, type ScopedPeriodSpending} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {MerchantLogoService} from '@modules/banking/merchant-logos/merchant-logo.service';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';

import {BankingFixtures, CURRENCY_EXCHANGE_EVENT, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';
import {md5} from '../../utils/md5';

const BURGER = `b_${md5('example burger')}`;
const FRIEND = `k_${md5('alex example')}`;
const CORNER = `k_${md5('corner shop')}`;
const PROJECT = `k_${md5('sepa overboeking omschrijving: projectnaam: rent')}`;
const FITNESS = `k_${md5('example fitness by design')}`;
const SHOP = `k_${md5('example shop')}`;

describe('Merchant spending', () => {
	let app: INestApplication;
	let fixtures: BankingFixtures;
	let merchants: Repository<Merchant>;
	let owner: Account;
	let otherOwner: Account;
	let ownerAgent: TestAgent;
	let otherAgent: TestAgent;

	async function removeData() {
		const accountIds = [owner.id, otherOwner.id];
		await fixtures.connections
			.createQueryBuilder()
			.delete()
			.where('accountId IN (:...accountIds)', {accountIds})
			.execute();
		await merchants.createQueryBuilder().delete().where('accountId IN (:...accountIds)', {accountIds}).execute();
	}

	beforeAll(async () => {
		app = getApp();
		fixtures = new BankingFixtures(app);
		merchants = app.get(getRepositoryToken(Merchant));
		const ownerSetup = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const otherSetup = await createBankingOwner(app, {baseCurrency: 'EUR'});
		({owner, agent: ownerAgent} = ownerSetup);
		({owner: otherOwner, agent: otherAgent} = otherSetup);
		const ownerBankAccount = ownerSetup.bankAccount;
		const otherBankAccount = otherSetup.bankAccount;
		await fixtures.bankAccounts.update(ownerBankAccount.id, {transactionsFetchedThrough: '2026-10-18'});

		await merchants.save([
			{accountId: owner.id, key: 'example burger nl', status: 'IDENTIFIED', brand: 'Example Burger'},
			{
				accountId: owner.id,
				key: 'example burger online',
				status: 'IDENTIFIED',
				brand: 'Burger Online',
				company: 'EXAMPLE BURGER ',
			},
			{accountId: owner.id, key: 'example burger station', status: 'IDENTIFIED', brand: 'Example Burger'},
			{accountId: owner.id, key: 'alex example', status: 'NONE', brand: null},
			{accountId: otherOwner.id, key: 'example burger nl', status: 'IDENTIFIED', brand: 'Example Burger'},
		]);
		const burgerNl = {merchantKey: 'EXPENSE:example burger nl', description: 'Example Burger NL'};
		await fixtures.createTransactions(ownerBankAccount, [
			bookedRow('2026-08-20', '-4.00', {
				merchantKey: 'EXPENSE:corner shop',
				description: 'Corner Shop',
				counterpartyName: 'Example Pay Ltd',
			}),
			bookedRow('2026-09-10', '-10.00', {
				...burgerNl,
				counterpartyName: 'Example Burger NL',
				category: 'EATING_OUT',
			}),
			bookedRow('2026-10-03', '-13.50', {
				merchantKey: 'EXPENSE:example burger online',
				description: 'Example Burger Online',
				category: 'EATING_OUT',
			}),
			bookedRow('2026-10-05', '-50.00', {
				merchantKey: 'EXPENSE:alex example',
				description: 'Transfer to Alex Example',
				counterpartyName: 'Alex Exämple',
				category: 'TRANSFER_OUT',
			}),
			bookedRow('2026-10-05', '5.00', {
				merchantKey: 'INCOME:alex example',
				description: 'From Alex E',
				counterpartyName: 'Alex  Exämple',
				category: 'TRANSFER_IN',
			}),
			bookedRow('2026-10-06', '20.00', {
				merchantKey: 'INCOME:alex example',
				description: 'snacks From Alex E',
				counterpartyName: 'Alex Example',
				category: 'TRANSFER_IN',
			}),
			bookedRow('2026-10-07', '-100.00', {
				merchantKey: 'EXPENSE:alex example',
				description: 'Transfer to Alex Example',
				counterpartyName: 'Alex Example',
				category: null,
				ownTransferEvidence: 'NAME',
			}),
			bookedRow('2026-10-08', '-40.00', {
				merchantKey: 'EXPENSE:corner shop',
				category: null,
				categoryStatus: 'NOT_APPLICABLE',
				...CURRENCY_EXCHANGE_EVENT,
			}),
			bookedRow('2026-10-12', '-7.50', {...burgerNl, category: 'EATING_OUT'}),
			bookedRow('2026-10-14', '5.00', {...burgerNl, merchantKey: 'INCOME:example burger nl', category: 'REFUND'}),
			bookedRow('2026-10-15', '-6.00', {
				merchantKey: 'EXPENSE:corner shop',
				description: '\u00a0 BEA, Betaalpas Corner Shop 201,PAS123 NR:XX000, 15.10.26/12:00 Example City',
				counterpartyName: 'Corner Shop B.V.',
			}),
			bookedRow('2026-10-16', '-9.99', {
				merchantKey: 'EXPENSE:corner shop',
				description: 'Corner Shop',
				amountInBaseCurrency: null,
			}),
		]);
		const friendOfOther = {merchantKey: 'EXPENSE:alex example', category: 'TRANSFER_OUT'} as const;
		await fixtures.createTransactions(otherBankAccount, [
			bookedRow('2026-10-04', '-999.00', burgerNl),
			bookedRow('2026-09-01', '-1.00', {...friendOfOther, description: 'Rent', counterpartyName: 'Alex Example'}),
			...['2026-09-02', '2026-09-03'].map((date) =>
				bookedRow(date, '-1.00', {
					...friendOfOther,
					description: 'SEPA Overboeking Naam: ALEX EXAMPLE via Example Pay Omschrijving: Rent',
					counterpartyName: '\t',
				}),
			),
			...[
				['2026-09-04', 'Rent'],
				['2026-09-05', 'Rent'],
				['2026-09-06', 'RENT'],
			].map(([date, rent]) =>
				bookedRow(date, '-0.50', {
					description: `SEPA Overboeking Omschrijving: projectnaam: ${rent}`,
					category: 'TRANSFER_OUT',
				}),
			),
			...['2026-09-07', '2026-09-08'].map((date) =>
				bookedRow(date, '-0.10', {
					description:
						'SEPA Incasso Naam: Adyen N.V. Omschrijving: Example Fitness by Design B.V. Example City: 123',
					counterpartyName: 'Adyen N.V.',
					category: 'HEALTH',
				}),
			),
			...['2026-09-10', '2026-09-11'].map((date) =>
				bookedRow(date, '-0.01', {description: 'Example\u00a0Shop', category: 'HEALTH'}),
			),
			bookedRow('2026-09-12', '-0.01', {
				description: 'Order',
				counterpartyName: 'Example Shop B.V.',
				category: 'HEALTH',
			}),
			bookedRow('2026-09-09', '-0.10', {
				description: 'Transfer to Example Fitness by Design',
				category: 'HEALTH',
			}),
		]);
	});

	afterAll(async () => {
		await removeData();
	});

	it('lists every merchant group of the owner’s shown accounts, most spent first, and searches names and variants', async () => {
		const {body} = await ownerAgent.get('/merchants').expect(200);
		expect(body).toEqual({
			baseCurrency: 'EUR',
			total: 3,
			merchants: [
				{
					id: FRIEND,
					name: 'Alex Exämple',
					kind: 'MERCHANT',
					logoUrl: null,
					spent: '50.00',
					received: '25.00',
					count: 3,
					lastDate: '2026-10-06',
				},
				{
					id: BURGER,
					name: 'Example Burger',
					kind: 'BRAND',
					logoUrl: null,
					spent: '26.00',
					received: '0.00',
					count: 4,
					lastDate: '2026-10-14',
				},
				{
					id: CORNER,
					name: 'Corner Shop',
					kind: 'MERCHANT',
					logoUrl: null,
					spent: '10.00',
					received: '0.00',
					count: 3,
					lastDate: '2026-10-16',
				},
			],
		});

		const search = await ownerAgent.get('/merchants').query({search: 'ONLINE'}).expect(200);
		expect(search.body.merchants.map(({id}: {id: string}) => id)).toEqual([BURGER]);
		const byName = await ownerAgent.get('/merchants').query({search: 'Exämple'}).expect(200);
		expect(byName.body.merchants.map(({id}: {id: string}) => id)).toEqual([FRIEND]);
		const logos = jest.spyOn(app.get(MerchantLogoService), 'getLogos');
		try {
			const page = await ownerAgent.get('/merchants').query({offset: '1', limit: '1'}).expect(200);
			expect(page.body).toMatchObject({total: 3, merchants: [{id: BURGER}]});
			expect(logos.mock.calls.map(([, groups]) => groups.map(({id}) => id))).toEqual([[BURGER]]);
		} finally {
			logos.mockRestore();
		}

		const other = await otherAgent.get('/merchants').expect(200);
		expect(other.body.merchants).toEqual([
			expect.objectContaining({id: BURGER, spent: '999.00', count: 1}),
			expect.objectContaining({id: FRIEND, name: 'ALEX EXAMPLE via Example Pay', spent: '3.00', count: 3}),
			expect.objectContaining({id: PROJECT, name: 'SEPA Overboeking Omschrijving: projectnaam: RENT'}),
			expect.objectContaining({id: FITNESS, name: 'Example Fitness by Design B.V.', count: 3}),
			expect.objectContaining({id: SHOP, name: 'Example Shop B.V.', count: 3}),
		]);

		const withHidden = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const hidden = await fixtures.createBankAccount(withHidden.connection, {isHidden: true});
		const bakery = {merchantKey: 'EXPENSE:example bakery', description: 'Example Bakery'};
		await fixtures.createTransactions(withHidden.bankAccount, [bookedRow('2026-10-02', '-3.00', bakery)]);
		await fixtures.createTransactions(hidden, [
			bookedRow('2026-10-03', '-8.00', {...bakery, counterpartyName: 'EXAMPLE BAKERY'}),
			bookedRow('2026-10-04', '-20.00', {merchantKey: 'EXPENSE:example florist', description: 'Example Florist'}),
		]);
		const shownOnly = await withHidden.agent.get('/merchants').expect(200);
		expect(shownOnly.body).toEqual({
			baseCurrency: 'EUR',
			total: 1,
			merchants: [
				{
					id: `k_${md5('example bakery')}`,
					name: 'Example Bakery',
					kind: 'MERCHANT',
					logoUrl: null,
					spent: '3.00',
					received: '0.00',
					count: 1,
					lastDate: '2026-10-02',
				},
			],
		});
	});

	it('totals each merchant group over a date range, leaving out groups without rows in it', async () => {
		const {body} = await ownerAgent.get('/merchants').query({from: '2026-10-10', to: '2026-10-31'}).expect(200);
		expect(body).toEqual({
			baseCurrency: 'EUR',
			total: 2,
			merchants: [
				expect.objectContaining({
					id: CORNER,
					spent: '6.00',
					received: '0.00',
					count: 2,
					lastDate: '2026-10-16',
				}),
				expect.objectContaining({
					id: BURGER,
					spent: '2.50',
					received: '0.00',
					count: 2,
					lastDate: '2026-10-14',
				}),
			],
		});

		const fromOnly = await ownerAgent.get('/merchants').query({from: '2026-10-06'}).expect(200);
		expect(fromOnly.body.merchants.map(({id, name}: {id: string; name: string}) => [id, name])).toEqual([
			[CORNER, 'Corner Shop'],
			[BURGER, 'Example Burger'],
			[FRIEND, 'Alex Example'],
		]);
		const other = await otherAgent.get('/merchants').query({from: '2026-10-10', to: '2026-10-31'}).expect(200);
		expect(other.body).toMatchObject({total: 0, merchants: []});
		await ownerAgent.get('/merchants').query({from: '2026-13-01'}).expect(400);
	});

	it('ranks the owner’s merchants by one category’s rows only, reconciling with the transactions of that category', async () => {
		const eatingOut = await ownerAgent
			.get('/merchants')
			.query({category: 'EATING_OUT', from: '2026-09-01', to: '2026-10-31'})
			.expect(200);
		expect(eatingOut.body).toEqual({
			baseCurrency: 'EUR',
			total: 1,
			merchants: [
				expect.objectContaining({
					id: BURGER,
					spent: '31.00',
					received: '0.00',
					count: 3,
					lastDate: '2026-10-12',
				}),
			],
		});
		const rows = await ownerAgent
			.get('/bank-transactions')
			.query({'filter[merchantGroup]': BURGER, 'filter[categories][]': 'EATING_OUT'})
			.expect(200);
		expect(rows.body.total).toBe(3);

		const shopping = await ownerAgent.get('/merchants').query({category: 'SHOPPING'}).expect(200);
		expect(shopping.body).toMatchObject({
			total: 1,
			merchants: [{id: CORNER, spent: '10.00', count: 3}],
		});
		const other = await otherAgent.get('/merchants').query({category: 'SHOPPING'}).expect(200);
		expect(other.body).toMatchObject({total: 1, merchants: [{id: BURGER, spent: '999.00', count: 1}]});
		const transfersIn = await ownerAgent.get('/merchants').query({category: 'TRANSFER_IN'}).expect(200);
		expect(transfersIn.body.merchants).toEqual([expect.objectContaining({id: FRIEND, name: 'Alex Example'})]);
		const none = await ownerAgent.get('/merchants').query({category: 'TRAVEL'}).expect(200);
		expect(none.body).toMatchObject({total: 0, merchants: []});
		await ownerAgent.get('/merchants').query({category: 'NOT_A_CATEGORY'}).expect(400);
	});

	it('shows a group’s all-time totals and variants, reconciling with the transactions filtered by it', async () => {
		const {body} = await ownerAgent.get(`/merchants/${BURGER}`).expect(200);
		expect(body).toEqual({
			id: BURGER,
			name: 'Example Burger',
			kind: 'BRAND',
			logoUrl: null,
			baseCurrency: 'EUR',
			spent: '26.00',
			received: '0.00',
			paid: '31.00',
			refunded: '5.00',
			count: 4,
			paymentCount: 3,
			averagePayment: '10.33',
			firstDate: '2026-09-10',
			lastDate: '2026-10-14',
			firstPaymentDate: '2026-09-10',
			lastPaymentDate: '2026-10-12',
			firstCountedDate: '2026-09-10',
			lastCountedDate: '2026-10-12',
			excluded: {missingBaseAmount: 0, leftOutOrHidden: 0},
			variants: [
				{
					key: 'example burger online',
					name: 'Example Burger Online',
					spent: '13.50',
					received: '0.00',
					count: 1,
					counted: 1,
					lastDate: '2026-10-03',
				},
				{
					key: 'example burger nl',
					name: 'Example Burger NL',
					spent: '12.50',
					received: '0.00',
					count: 3,
					counted: 3,
					lastDate: '2026-10-14',
				},
			],
		});

		const totals = await ownerAgent
			.get('/bank-transactions/totals')
			.query({'filter[merchantGroup]': BURGER})
			.expect(200);
		expect(totals.body).toMatchObject({spending: body.spent, count: body.count});

		const corner = await ownerAgent.get(`/merchants/${CORNER}`).expect(200);
		expect(corner.body).toMatchObject({
			spent: '10.00',
			count: 3,
			excluded: {missingBaseAmount: 1, leftOutOrHidden: 0},
		});
		const friend = await ownerAgent.get(`/merchants/${FRIEND}`).expect(200);
		expect(friend.body).toMatchObject({
			name: 'Alex Exämple',
			variants: [expect.objectContaining({key: 'alex example', name: 'snacks From Alex E'})],
			firstDate: '2026-10-05',
			lastDate: '2026-10-06',
			firstPaymentDate: '2026-10-05',
			lastPaymentDate: '2026-10-05',
		});

		const list = await ownerAgent
			.get('/bank-transactions')
			.query({'filter[merchantGroup]': FRIEND, 'pagination[pageSize]': '100'})
			.expect(200);
		expect(list.body.total).toBe(3);
		expect(list.body.transactions.map(({merchantGroupId}: {merchantGroupId: string}) => merchantGroupId)).toEqual([
			FRIEND,
			FRIEND,
			FRIEND,
		]);
		const ownTransfer = await ownerAgent
			.get('/bank-transactions')
			.query({'filter[cashFlows][]': 'OWN_TRANSFER'})
			.expect(200);
		expect(ownTransfer.body.transactions).toEqual([expect.objectContaining({merchantGroupId: null})]);
	});

	it('counts a group’s transactions outside its totals once each: unconverted ones, and those left out or on a hidden account', async () => {
		const {connection, bankAccount, agent} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const hidden = await fixtures.createBankAccount(connection, {isHidden: true});
		const bakery = {merchantKey: 'EXPENSE:example bakery', description: 'Example Bakery'};
		const florist = {merchantKey: 'EXPENSE:example florist', description: 'Example Florist'};
		const market = {merchantKey: 'EXPENSE:example market', description: 'Example Market'};
		const income = {merchantKey: 'INCOME:example market', category: 'INCOME'} as const;
		const refund = {merchantKey: 'INCOME:example bakery', category: 'REFUND'} as const;
		await fixtures.createTransactions(bankAccount, [
			bookedRow('2026-08-20', '-9.99', {...bakery, amountInBaseCurrency: null}),
			bookedRow('2026-09-25', '4.00', {
				...bakery,
				...refund,
				leftOutOfTotals: true,
			}),
			bookedRow('2026-10-02', '1.00', {...bakery, ...refund}),
			bookedRow('2026-10-05', '-8.00', bakery),
			bookedRow('2026-10-06', '-70.00', {...bakery, ownTransferEvidence: 'NAME'}),
			bookedRow('2026-10-07', '-6.00', {...florist, leftOutOfTotals: true}),
			bookedRow('2026-09-08', '50.00', {...market, ...income, leftOutOfTotals: true}),
			bookedRow('2026-10-08', '100.00', {...market, ...income}),
			bookedRow('2026-10-10', '12.00', {...market, ...income, category: 'REFUND'}),
		]);
		await fixtures.createTransactions(hidden, [
			bookedRow('2026-09-02', '-20.00', {...bakery, leftOutOfTotals: true}),
			bookedRow('2026-09-03', '-30.00', {...bakery, amountInBaseCurrency: null}),
			bookedRow('2026-10-09', '-40.00', bakery),
			bookedRow('2026-10-11', '-20.00', market),
		]);

		const mixed = await agent.get(`/merchants/k_${md5('example bakery')}`).expect(200);
		expect(mixed.body).toMatchObject({
			spent: '7.00',
			refunded: '1.00',
			count: 7,
			paymentCount: 1,
			firstDate: '2026-08-20',
			firstPaymentDate: '2026-08-20',
			firstCountedDate: '2026-10-05',
			lastCountedDate: '2026-10-05',
			excluded: {missingBaseAmount: 1, leftOutOrHidden: 4},
			variants: [{key: 'example bakery', count: 7, counted: 2}],
		});
		const noneCounted = await agent.get(`/merchants/k_${md5('example florist')}`).expect(200);
		expect(noneCounted.body).toMatchObject({
			spent: '0.00',
			count: 1,
			paymentCount: 0,
			firstDate: '2026-10-07',
			firstCountedDate: null,
			lastCountedDate: null,
			excluded: {missingBaseAmount: 0, leftOutOrHidden: 1},
			variants: [{key: 'example florist', count: 1, counted: 0}],
		});
		const noPaymentCounted = await agent.get(`/merchants/k_${md5('example market')}`).expect(200);
		expect(noPaymentCounted.body).toMatchObject({
			received: '100.00',
			refunded: '12.00',
			count: 4,
			paymentCount: 0,
			firstDate: '2026-09-08',
			lastDate: '2026-10-11',
			firstCountedDate: '2026-10-08',
			lastCountedDate: '2026-10-10',
			excluded: {missingBaseAmount: 0, leftOutOrHidden: 2},
		});
	});

	it('refuses malformed ids, other owners’ groups and malformed filters', async () => {
		const malformed = await ownerAgent.get('/merchants/not-a-group').expect(400);
		expect(malformed.body).toMatchObject({
			code: 'invalid_request',
			fields: [{field: 'id', rule: 'Merchant id must be b_ or k_ followed by 32 lowercase hex characters.'}],
		});
		const unknown = await ownerAgent.get(`/merchants/k_${md5('example unknown')}`).expect(404);
		expect(unknown.body).toEqual({
			statusCode: 404,
			code: 'merchant_not_found',
			message: MERCHANT_ERROR_MESSAGES.merchant_not_found,
		});
		await otherAgent.get(`/merchants/${CORNER}`).expect(404);
		await otherAgent
			.get(`/merchants/${CORNER}/periods`)
			.query({interval: 'month', from: '2026-08-01', to: '2026-10-18', asOf: '2026-10-18'})
			.expect(404);
		await ownerAgent.get('/bank-transactions').query({'filter[merchantGroup]': 'x_1'}).expect(400);
	});

	it('totals a group in every period asked for, unknown before the owner’s data starts', async () => {
		const {body} = await ownerAgent
			.get(`/merchants/${BURGER}/periods`)
			.query({interval: 'month', from: '2026-07-01', to: '2026-10-18', asOf: '2026-10-18'})
			.expect(200);
		expect(body).toMatchObject({
			baseCurrency: 'EUR',
			interval: 'month',
			periods: [
				{start: '2026-07-01', end: '2026-07-31', complete: false, spent: null, received: null, count: 0},
				{start: '2026-08-01', end: '2026-08-31', complete: false, spent: '0.00', received: '0.00', count: 0},
				{start: '2026-09-01', end: '2026-09-30', complete: true, spent: '10.00', received: '0.00', count: 1},
				{start: '2026-10-01', end: '2026-10-18', complete: false, spent: '16.00', received: '0.00', count: 3},
			],
		});
	});

	describe('ranking', () => {
		const AS_OF = '2026-10-18';
		const OCTOBER = {interval: 'month', period: '2026-10-01', asOf: AS_OF};
		const MARKET = `k_${md5('example market')}`;
		const DEPOT = `k_${md5('example depot')}`;
		const CAFE = `k_${md5('example cafe')}`;
		const at = (key: string) => ({merchantKey: `EXPENSE:${key}`, description: key});
		const market = {...at('example market'), category: 'GROCERIES'} as const;
		const depot = {...at('example depot'), category: 'SHOPPING'} as const;

		async function ownerWith(rows: ReturnType<typeof bookedRow>[], fetchedThrough = AS_OF) {
			const {agent, bankAccount, connection} = await createBankingOwner(app, {baseCurrency: 'EUR'});
			await fixtures.bankAccounts.update({id: bankAccount.id}, {transactionsFetchedThrough: fetchedThrough});
			await fixtures.createTransactions(bankAccount, rows);
			const get = async <T>(path: string, query: Record<string, string>) =>
				(await agent.get(path).query(query).expect(200)).body as T;
			const rank = (query: Record<string, string>) => get<ScopedMerchantRanking>('/merchants/ranking', query);
			return {agent, connection, get, rank};
		}

		const HISTORY = [
			bookedRow('2025-09-10', '-5.00', market),
			bookedRow('2025-10-10', '-40.00', market),
			bookedRow('2025-10-25', '-60.00', market),
			...['04', '05', '06', '07', '08', '09'].flatMap((month) => [
				bookedRow(`2026-${month}-05`, '-30.00', market),
				bookedRow(`2026-${month}-25`, '-10.00', market),
			]),
			bookedRow('2026-09-18', '-60.00', depot),
			bookedRow('2026-09-19', '-600.00', depot),
		];

		it('compares a running month’s merchants as its total from shown accounts, and names the category most of their spending went to', async () => {
			const {connection, get, rank} = await ownerWith([
				...HISTORY,
				bookedRow('2026-10-02', '-20.00', market),
				bookedRow('2026-10-03', '-32.00', {...market, category: 'GIFTS_AND_DONATIONS'}),
				bookedRow('2026-10-04', '2.00', {...market, merchantKey: 'INCOME:example market', category: 'REFUND'}),
				bookedRow('2026-10-05', '-8.00', {...depot, category: null}),
				bookedRow('2026-10-06', '-12.00', {...at('example cafe'), category: 'EATING_OUT'}),
				bookedRow('2026-10-07', '-3.00', {...at('example cafe'), category: null}),
				bookedRow('2026-10-19', '-1000.00', {...at('example cafe'), category: 'EATING_OUT'}),
			]);
			const hidden = await fixtures.createBankAccount(connection, {
				isHidden: true,
				transactionsFetchedThrough: AS_OF,
			});
			await fixtures.createTransactions(hidden, [
				bookedRow('2026-10-08', '-99.00', market),
				bookedRow('2026-10-09', '-1.00', depot),
			]);

			expect(await rank(OCTOBER)).toEqual({
				unspentMerchants: [],
				scope: expect.objectContaining({from: '2026-10-01', through: AS_OF}),
				baseCurrency: 'EUR',
				interval: 'month',
				start: '2026-10-01',
				end: '2026-10-31',
				through: AS_OF,
				comparedPeriods: {
					usual: ['2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01'],
					previous: ['2026-09-01'],
					lastYear: ['2025-10-01'],
				},
				spending: '73.00',
				total: 3,
				merchants: [
					{
						id: MARKET,
						name: 'example market',
						kind: 'MERCHANT',
						logoUrl: null,
						logoColor: null,
						count: 3,
						mainCategory: 'GIFTS_AND_DONATIONS',
						isNew: false,
						spending: '50.00',
						usual: '30.00',
						previous: '30.00',
						lastYear: '40.00',
					},
					{
						id: CAFE,
						name: 'example cafe',
						kind: 'MERCHANT',
						logoUrl: null,
						logoColor: null,
						count: 2,
						mainCategory: 'EATING_OUT',
						isNew: true,
						spending: '15.00',
						usual: '0.00',
						previous: '0.00',
						lastYear: '0.00',
					},
					{
						id: DEPOT,
						name: 'example depot',
						kind: 'MERCHANT',
						logoUrl: null,
						logoColor: null,
						count: 1,
						mainCategory: null,
						isNew: false,
						spending: '8.00',
						usual: '10.00',
						previous: '60.00',
						lastYear: '0.00',
					},
				],
			});
			expect((await get<ScopedPeriodSpending>('/bank-transactions/period-spending', OCTOBER)).total).toEqual({
				spending: '73.00',
				usual: '40.00',
				previous: '90.00',
				lastYear: '40.00',
			});
		});

		it('compares whole months once the month has ended, and counts through the last covered day when the data stops inside it', async () => {
			const september = {interval: 'month', period: '2026-09-12', asOf: AS_OF};
			const complete = await ownerWith(HISTORY);
			expect(await complete.rank(september)).toMatchObject({
				through: '2026-09-30',
				merchants: [
					{id: DEPOT, spending: '660.00', usual: '0.00', isNew: true},
					{id: MARKET, spending: '40.00', usual: '33.33', previous: '40.00'},
				],
			});

			const partial = await ownerWith(HISTORY, '2026-09-20');
			expect(await partial.rank(september)).toMatchObject({
				through: '2026-09-20',
				merchants: [{id: DEPOT}, {id: MARKET, spending: '30.00', usual: '25.00', previous: '30.00'}],
			});
			expect(await partial.rank(OCTOBER)).toMatchObject({
				through: null,
				comparedPeriods: {usual: null, previous: null, lastYear: null},
				spending: null,
				merchants: [],
				total: 0,
			});
		});

		it('compares a running week through the same weekday of earlier weeks', async () => {
			const {rank} = await ownerWith(
				[
					bookedRow('2026-09-20', '-1.00', depot),
					bookedRow('2026-09-23', '-10.00', market),
					bookedRow('2026-10-01', '-100.00', market),
					bookedRow('2026-10-07', '-20.00', market),
					bookedRow('2026-10-14', '-50.00', market),
				],
				'2026-10-14',
			);
			expect(await rank({interval: 'week', period: '2026-10-14', asOf: '2026-10-14'})).toMatchObject({
				start: '2026-10-12',
				end: '2026-10-18',
				through: '2026-10-14',
				comparedPeriods: {
					usual: ['2026-09-21', '2026-09-28', '2026-10-05'],
					previous: ['2026-10-05'],
					lastYear: null,
				},
				merchants: [{id: MARKET, spending: '50.00', usual: '10.00', previous: '20.00', lastYear: null}],
			});
		});

		it('lists as many as asked for, with the count and total of all of them', async () => {
			const keys = Array.from({length: 13}, (_, index) => `example shop ${String.fromCharCode(97 + index)}`);
			const {rank} = await ownerWith(
				keys.map((key, index) => bookedRow('2026-10-02', `-${100 - index}.00`, at(key))),
			);

			for (const [limit, listed] of [
				['10', keys.slice(0, 10)],
				['5000', keys],
			] as const) {
				const ranking = await rank({...OCTOBER, limit});
				expect(ranking.merchants.map(({name}) => name)).toEqual(listed);
				expect(ranking).toMatchObject({total: 13, spending: '1222.00'});
			}
		});

		it('refuses a period after the given day, saying why', async () => {
			const {body} = await ownerAgent
				.get('/merchants/ranking')
				.query({...OCTOBER, period: '2026-11-01'})
				.expect(400);
			expect(body).toMatchObject({
				code: 'invalid_request',
				fields: [{field: 'period', rule: "The ranked period can't start after the given date."}],
			});
		});
	});
});
