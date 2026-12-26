import {getRepositoryToken} from '@nestjs/typeorm';
import {
	MERCHANT_ERROR_MESSAGES,
	type MerchantGroup,
	type MerchantGroupsResponse,
	type ScopedMerchantRanking,
	type ScopedPeriodSpending,
	type TestBankTransactionInput,
} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';

import {OTHER_EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {getApp} from '../../setup/e2e.setup';
import {bankRow, createOwnerReportingIn, named} from '../../utils/bank-rows';
import {md5} from '../../utils/md5';
import {createOwner} from '../../utils/owner';

const BURGER = `b_${md5('example burger')}`;
const FRIEND = `k_${md5('alex example')}`;
const CORNER = `k_${md5('corner shop')}`;
const PROJECT = `k_${md5('sepa overboeking omschrijving: projectnaam: rent')}`;
const FITNESS = `k_${md5('example fitness by design')}`;
const SHOP = `k_${md5('example shop')}`;
const MARKET_STORE = `k_${md5('example market 0018')}`;

const BURGER_NL = {description: 'Example Burger NL', merchant: {brand: 'Example Burger'}};

async function createBurgerOwner() {
	const {id, agent} = await createOwnerReportingIn('EUR', [
		{
			accounts: [
				{
					transactionsFetchedThrough: '2026-10-18',
					transactions: [
						bankRow('2026-08-20', '-4.00', {description: 'Corner Shop'}),
						bankRow('2026-09-10', '-10.00', {
							...BURGER_NL,
							counterpartyName: 'Example Burger NL',
							category: 'EATING_OUT',
						}),
						bankRow('2026-10-03', '-13.50', {
							description: 'Example Burger Online',
							merchant: {brand: 'Burger Online'},
							category: 'EATING_OUT',
						}),
						bankRow('2026-10-05', '-50.00', {
							description: 'Transfer to Alex Example',
							counterpartyName: 'Alex Exämple',
							category: 'TRANSFER_OUT',
						}),
						bankRow('2026-10-05', '5.00', {
							description: 'From Alex E',
							counterpartyName: 'Alex  Exämple',
							category: 'TRANSFER_IN',
						}),
						bankRow('2026-10-06', '20.00', {
							description: 'snacks From Alex E',
							counterpartyName: 'Alex Example',
							category: 'TRANSFER_IN',
						}),
						bankRow('2026-10-07', '-100.00', {
							description: 'Transfer to Alex Example',
							counterpartyName: 'Alex Example',
							counterpartyIban: OTHER_EXAMPLE_IBAN,
							category: null,
						}),
						bankRow('2026-10-08', '-40.00', {
							description: 'Corner Shop',
							bankTransactionDescription: 'Exchange',
							category: null,
						}),
						bankRow('2026-10-12', '-7.50', {...BURGER_NL, category: 'EATING_OUT'}),
						bankRow('2026-10-14', '5.00', {...BURGER_NL, category: 'REFUND'}),
						bankRow('2026-10-15', '-6.00', {
							description:
								'\u00a0 BEA, Betaalpas Corner Shop 201,PAS123 NR:XX000, 15.10.26/12:00 Example City',
							counterpartyName: 'Corner Shop B.V.',
						}),
						bankRow('2026-10-16', '-9.99', {description: 'Corner Shop', currency: 'CHF'}),
					],
				},
				{iban: OTHER_EXAMPLE_IBAN},
				{
					currency: 'GBP',
					transactionsFetchedThrough: '2026-10-18',
					transactions: [
						bankRow('2026-10-08', '34.00', {
							description: 'Conversion',
							bankTransactionDescription: 'Exchange',
							category: null,
						}),
					],
				},
			],
		},
	]);
	// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route can't write a merchant's company, an unidentified merchant or one without rows.
	const merchants = getApp().get<Repository<Merchant>>(getRepositoryToken(Merchant));
	await merchants.update({accountId: id, key: 'example burger online'}, {company: 'EXAMPLE BURGER '});
	await merchants.save([
		{accountId: id, key: 'example burger station', status: 'IDENTIFIED', brand: 'Example Burger'},
		{accountId: id, key: 'alex example', status: 'NONE', brand: null},
	]);
	return agent;
}

async function createOtherOwner() {
	const {agent} = await createOwner({
		bankData: [
			{
				accounts: [
					{
						transactions: [
							bankRow('2026-10-04', '-999.00', BURGER_NL),
							bankRow('2026-09-01', '-1.00', {
								description: 'Rent',
								counterpartyName: 'Alex Example',
								category: 'TRANSFER_OUT',
							}),
							...['2026-09-02', '2026-09-03'].map((date) =>
								bankRow(date, '-1.00', {
									description:
										'SEPA Overboeking Naam: ALEX EXAMPLE via Example Pay Omschrijving: Rent',
									counterpartyName: '\t',
									category: 'TRANSFER_OUT',
								}),
							),
							...[
								['2026-09-04', 'Rent'],
								['2026-09-05', 'Rent'],
								['2026-09-06', 'RENT'],
							].map(([date, rent]) =>
								bankRow(date, '-0.50', {
									description: `SEPA Overboeking Omschrijving: projectnaam: ${rent}`,
									category: 'TRANSFER_OUT',
								}),
							),
							...['2026-09-07', '2026-09-08'].map((date) =>
								bankRow(date, '-0.10', {
									description:
										'SEPA Incasso Naam: Adyen N.V. Omschrijving: Example Fitness by Design B.V. Example City: 123',
									counterpartyName: 'Adyen N.V.',
									category: 'HEALTH',
								}),
							),
							bankRow('2026-09-09', '-0.10', {
								description: 'Transfer to Example Fitness by Design',
								category: 'HEALTH',
							}),
							...['2026-09-10', '2026-09-11'].map((date) =>
								bankRow(date, '-0.01', {description: 'Example\u00a0Shop', category: 'HEALTH'}),
							),
							bankRow('2026-09-12', '-0.01', {
								description: 'Order',
								counterpartyName: 'Example Shop B.V.',
								category: 'HEALTH',
							}),
							...['C21', 'C46'].map((till) =>
								bankRow('2026-09-13', '-0.01', {
									description: 'Card purchase',
									counterpartyName: `Example Market 0018 ${till}`,
									transactionType: 'CARD_PAYMENT',
									category: 'HEALTH',
								}),
							),
						],
					},
				],
			},
		],
	});
	return agent;
}

describe('Merchant spending', () => {
	it('lists every merchant group of the owner’s shown accounts, most spent first, and searches names and variants', async () => {
		const ownerAgent = await createBurgerOwner();
		const otherAgent = await createOtherOwner();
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
					mainCategory: 'TRANSFER_OUT',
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
					mainCategory: 'EATING_OUT',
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
					mainCategory: 'SHOPPING',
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
		const page = await ownerAgent.get('/merchants').query({offset: '1', limit: '1'}).expect(200);
		expect(page.body).toMatchObject({total: 3, merchants: [{id: BURGER}]});
		expect(page.body.merchants).toHaveLength(1);

		const other = await otherAgent.get('/merchants').expect(200);
		expect(other.body.merchants).toEqual([
			expect.objectContaining({id: BURGER, spent: '999.00', count: 1}),
			expect.objectContaining({id: FRIEND, name: 'ALEX EXAMPLE via Example Pay', spent: '3.00', count: 3}),
			expect.objectContaining({id: PROJECT, name: 'SEPA Overboeking Omschrijving: projectnaam: RENT'}),
			expect.objectContaining({id: FITNESS, name: 'Example Fitness by Design B.V.', count: 3}),
			expect.objectContaining({id: SHOP, name: 'Example Shop B.V.', count: 3}),
			expect.objectContaining({id: MARKET_STORE, name: 'Example Market 0018', count: 2}),
		]);

		const withHidden = await createOwner({
			bankData: [
				{
					accounts: [
						{transactions: [bankRow('2026-10-02', '-3.00', {description: 'Example Bakery'})]},
						{
							hidden: true,
							transactions: [
								bankRow('2026-10-03', '-8.00', {
									description: 'Example Bakery',
									counterpartyName: 'EXAMPLE BAKERY',
								}),
								bankRow('2026-10-04', '-20.00', {description: 'Example Florist'}),
							],
						},
					],
				},
			],
		});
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
					mainCategory: 'SHOPPING',
					spent: '3.00',
					received: '0.00',
					count: 1,
					lastDate: '2026-10-02',
				},
			],
		});
	});

	it('names the category most of a merchant’s spending is in, or most of the money received without any', async () => {
		const {agent} = await createOwner({
			bankData: [
				{
					accounts: [
						{
							transactions: [
								bankRow('2026-10-01', '-20.00', {...named('Example Several'), category: 'GROCERIES'}),
								bankRow('2026-10-02', '-15.00', {...named('Example Several'), category: 'EATING_OUT'}),
								bankRow('2026-10-03', '-15.00', {...named('Example Several'), category: 'EATING_OUT'}),
								bankRow('2026-10-04', '-90.00', {...named('Example Several'), category: null}),
								bankRow('2026-10-05', '-60.00', {...named('Example Returns'), category: 'SHOPPING'}),
								bankRow('2026-10-06', '55.00', {...named('Example Returns'), category: 'REFUND'}),
								bankRow('2026-10-07', '-4.00', {...named('Example Returns'), category: 'SERVICES'}),
								bankRow('2026-10-08', '2500.00', {...named('Example Employer'), category: 'INCOME'}),
								bankRow('2026-10-09', '-5.00', {...named('Example Employer'), category: null}),
								bankRow('2026-10-10', '-7.00', {...named('Example Unknown'), category: null}),
							],
						},
						{
							hidden: true,
							transactions: [
								bankRow('2026-10-02', '-500.00', {...named('Example Several'), category: 'TRAVEL'}),
							],
						},
					],
				},
			],
		});
		const mainCategories = async (query = {}) => {
			const {body} = await agent.get('/merchants').query(query).expect(200);
			const {merchants} = body as MerchantGroupsResponse;
			return Object.fromEntries(merchants.map(({name, mainCategory}) => [name, mainCategory]));
		};
		const allTime = {
			'Example Several': 'EATING_OUT',
			'Example Returns': 'SHOPPING',
			'Example Employer': 'INCOME',
			'Example Unknown': null,
		};
		expect(await mainCategories()).toEqual(allTime);
		expect(await mainCategories({search: 'several', to: '2026-10-02'})).toEqual({'Example Several': 'GROCERIES'});
		const {body} = await agent.get('/merchants').expect(200);
		for (const {id, name, mainCategory} of (body as MerchantGroupsResponse).merchants) {
			const {body: merchant} = await agent.get(`/merchants/${id}`).expect(200);
			expect({name, mainCategory: (merchant as MerchantGroup).mainCategory}).toEqual({name, mainCategory});
		}
	});

	it('totals each merchant group over a date range, leaving out groups without rows in it', async () => {
		const ownerAgent = await createBurgerOwner();
		const otherAgent = await createOtherOwner();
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
		const ownerAgent = await createBurgerOwner();
		const otherAgent = await createOtherOwner();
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
		const ownerAgent = await createBurgerOwner();
		const {body} = await ownerAgent.get(`/merchants/${BURGER}`).expect(200);
		expect(body).toEqual({
			id: BURGER,
			name: 'Example Burger',
			kind: 'BRAND',
			logoUrl: null,
			mainCategory: 'EATING_OUT',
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
		const bakery = {description: 'Example Bakery'};
		const florist = {description: 'Example Florist'};
		const market = {description: 'Example Market'};
		const {agent} = await createOwnerReportingIn('EUR', [
			{
				accounts: [
					{
						transactions: [
							bankRow('2026-08-20', '-9.99', {...bakery, currency: 'CHF'}),
							bankRow('2026-09-25', '4.00', {...bakery, category: 'REFUND', leftOutOfTotals: true}),
							bankRow('2026-10-02', '1.00', {...bakery, category: 'REFUND'}),
							bankRow('2026-10-05', '-8.00', bakery),
							bankRow('2026-10-06', '-70.00', {...bakery, counterpartyIban: OTHER_EXAMPLE_IBAN}),
							bankRow('2026-10-07', '-6.00', {...florist, leftOutOfTotals: true}),
							bankRow('2026-09-08', '50.00', {...market, category: 'INCOME', leftOutOfTotals: true}),
							bankRow('2026-10-08', '100.00', {...market, category: 'INCOME'}),
							bankRow('2026-10-10', '12.00', {...market, category: 'REFUND'}),
						],
					},
					{
						iban: OTHER_EXAMPLE_IBAN,
						hidden: true,
						transactions: [
							bankRow('2026-09-02', '-20.00', {...bakery, leftOutOfTotals: true}),
							bankRow('2026-09-03', '-30.00', {...bakery, currency: 'CHF'}),
							bankRow('2026-10-09', '-40.00', bakery),
							bankRow('2026-10-11', '-20.00', market),
						],
					},
				],
			},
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
		const ownerAgent = await createBurgerOwner();
		const otherAgent = await createOtherOwner();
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
		const ownerAgent = await createBurgerOwner();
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
		const at = (description: string) => ({description});
		const market = {...at('example market'), category: 'GROCERIES'} as const;
		const depot = {...at('example depot'), category: 'SHOPPING'} as const;

		async function ownerWith(
			transactions: TestBankTransactionInput[],
			fetchedThrough = AS_OF,
			hidden: TestBankTransactionInput[] = [],
		) {
			const {agent} = await createOwner({
				bankData: [
					{
						accounts: [
							{transactionsFetchedThrough: fetchedThrough, transactions},
							...(hidden.length
								? [{transactionsFetchedThrough: fetchedThrough, transactions: hidden, hidden: true}]
								: []),
						],
					},
				],
			});
			const get = async <T>(path: string, query: Record<string, string>) =>
				(await agent.get(path).query(query).expect(200)).body as T;
			const rank = (query: Record<string, string>) => get<ScopedMerchantRanking>('/merchants/ranking', query);
			return {get, rank};
		}

		const HISTORY = [
			bankRow('2025-09-10', '-5.00', market),
			bankRow('2025-10-10', '-40.00', market),
			bankRow('2025-10-25', '-60.00', market),
			...['04', '05', '06', '07', '08', '09'].flatMap((month) => [
				bankRow(`2026-${month}-05`, '-30.00', market),
				bankRow(`2026-${month}-25`, '-10.00', market),
			]),
			bankRow('2026-09-18', '-60.00', depot),
			bankRow('2026-09-19', '-600.00', depot),
		];

		it('compares a running month’s merchants as its total from shown accounts, and names the category most of their spending went to', async () => {
			const october = [
				...HISTORY,
				bankRow('2026-10-02', '-20.00', market),
				bankRow('2026-10-03', '-32.00', {...market, category: 'GIFTS_AND_DONATIONS'}),
				bankRow('2026-10-04', '2.00', {...market, category: 'REFUND'}),
				bankRow('2026-10-05', '-8.00', {...depot, category: null}),
				bankRow('2026-10-06', '-12.00', {...at('example cafe'), category: 'EATING_OUT'}),
				bankRow('2026-10-07', '-3.00', {...at('example cafe'), category: null}),
				bankRow('2026-10-19', '-1000.00', {...at('example cafe'), category: 'EATING_OUT'}),
			];
			const {get, rank} = await ownerWith(october, AS_OF, [
				bankRow('2026-10-08', '-99.00', market),
				bankRow('2026-10-09', '-1.00', depot),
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
					bankRow('2026-09-20', '-1.00', depot),
					bankRow('2026-09-23', '-10.00', market),
					bankRow('2026-10-01', '-100.00', market),
					bankRow('2026-10-07', '-20.00', market),
					bankRow('2026-10-14', '-50.00', market),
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
				keys.map((key, index) => bankRow('2026-10-02', `-${100 - index}.00`, at(key))),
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
			const {agent} = await createOwner();
			const {body} = await agent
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
