import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {createHash} from 'node:crypto';
import TestAgent from 'supertest/lib/agent';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {
	MERCHANT_GROUP_ID_INVALID,
	MERCHANT_NOT_FOUND,
	MERCHANT_RANKING_FUTURE_PERIOD,
} from '@modules/banking/api/constants/banking-messages.constants';
import {MerchantLogoService} from '@modules/banking/merchant-logos/merchant-logo.service';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';

import {BankingFixtures, CURRENCY_EXCHANGE_EVENT, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

const md5 = (value: string) => createHash('md5').update(value).digest('hex');
const BURGER = `b_${md5('example burger')}`;
const FRIEND = `k_${md5('alex example')}`;
const CORNER = `k_${md5('corner shop')}`;
const PROJECT = `k_${md5('sepa overboeking omschrijving: projectnaam: rent')}`;
const FITNESS = `k_${md5('example fitness')}`;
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

		// One company under two keys, spelled differently: its own brand, with no company recorded, and a
		// product it sells under another name. A third key of the brand has no rows yet.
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
			// An own transfer and a currency exchange never count toward a merchant, whatever their key.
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
				description: '  BEA, Betaalpas Corner Shop 201,PAS123 NR:XX000, 15.10.26/12:00 Example City',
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
					merchantKey: 'EXPENSE:example fitness',
					description: 'SEPA Incasso Naam: Adyen N.V. Omschrijving: Example Fitness B.V. Example City: 123',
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
				merchantKey: 'EXPENSE:example fitness',
				description: 'Membership',
				counterpartyName: 'EXAMPLE FITNESS B.V.',
				category: 'HEALTH',
			}),
		]);
	});

	afterAll(async () => {
		await removeData();
	});

	it('lists every merchant group of the owner, most spent first, and searches names and variants', async () => {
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
		// Logos are looked up for the page only.
		const logos = jest.spyOn(app.get(MerchantLogoService), 'getLogoUrls');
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
			expect.objectContaining({id: FITNESS, name: 'Example Fitness B.V.', count: 3}),
			expect.objectContaining({id: SHOP, name: 'Example Shop B.V.', count: 3}),
		]);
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
		// The brand's refund is a REFUND row, so it stays out of what was spent eating out.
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
		// Another owner's shopping with the same brand is theirs alone.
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
			excluded: {missingBaseAmount: 0},
			variants: [
				{
					key: 'example burger online',
					name: 'Example Burger Online',
					spent: '13.50',
					received: '0.00',
					count: 1,
					lastDate: '2026-10-03',
				},
				{
					key: 'example burger nl',
					name: 'Example Burger NL',
					spent: '12.50',
					received: '0.00',
					count: 3,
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
		expect(corner.body).toMatchObject({spent: '10.00', count: 3, excluded: {missingBaseAmount: 1}});
		// Money received from a payee is not a payment to them.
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

	it('refuses malformed ids, other owners’ groups and malformed filters', async () => {
		const malformed = await ownerAgent.get('/merchants/not-a-group').expect(400);
		expect(malformed.body.message).toBe(MERCHANT_GROUP_ID_INVALID);
		const unknown = await ownerAgent.get(`/merchants/k_${md5('example unknown')}`).expect(404);
		expect(unknown.body.message).toBe(MERCHANT_NOT_FOUND);
		await otherAgent.get(`/merchants/${CORNER}`).expect(404);
		await otherAgent
			.get(`/merchants/${CORNER}/periods`)
			.query({interval: 'month', from: '2026-08-01', to: '2026-10-18', asOf: '2026-10-18'})
			.expect(404);
		await ownerAgent.get('/bank-transactions').query({'filter[merchantGroup]': 'x_1'}).expect(400);
	});

	it('totals a group per period from the owner’s first booking', async () => {
		const {body} = await ownerAgent
			.get(`/merchants/${BURGER}/periods`)
			.query({interval: 'month', from: '2026-07-01', to: '2026-10-18', asOf: '2026-10-18'})
			.expect(200);
		expect(body).toEqual({
			baseCurrency: 'EUR',
			interval: 'month',
			periods: [
				{start: '2026-08-01', end: '2026-08-31', complete: false, spent: '0.00', received: '0.00', count: 0},
				{start: '2026-09-01', end: '2026-09-30', complete: true, spent: '10.00', received: '0.00', count: 1},
				{start: '2026-10-01', end: '2026-10-18', complete: false, spent: '16.00', received: '0.00', count: 3},
			],
		});
	});

	it('ranks a running period against the same days of earlier periods', async () => {
		const {body} = await ownerAgent
			.get('/merchants/ranking')
			.query({interval: 'month', period: '2026-10-01', asOf: '2026-10-18', limit: '2'})
			.expect(200);
		expect(body).toEqual({
			baseCurrency: 'EUR',
			interval: 'month',
			start: '2026-10-01',
			end: '2026-10-31',
			through: '2026-10-18',
			baselinePeriods: ['2026-08-01', '2026-09-01'],
			total: 3,
			merchants: [
				{
					id: FRIEND,
					name: 'Alex Exämple',
					kind: 'MERCHANT',
					logoUrl: null,
					spent: '50.00',
					count: 3,
					usual: '0.00',
					change: '50.00',
				},
				// September's payment falls before the 18th; August's corner shop payment after it.
				{
					id: BURGER,
					name: 'Example Burger',
					kind: 'BRAND',
					logoUrl: null,
					spent: '16.00',
					count: 3,
					usual: '5.00',
					change: '11.00',
				},
			],
		});

		const past = await ownerAgent
			.get('/merchants/ranking')
			.query({interval: 'month', period: '2026-09-05', asOf: '2026-10-18'})
			.expect(200);
		expect(past.body).toMatchObject({
			through: '2026-09-30',
			baselinePeriods: ['2026-08-01'],
			total: 1,
			merchants: [{id: BURGER, spent: '10.00', usual: '0.00', change: '10.00'}],
		});

		const future = await ownerAgent
			.get('/merchants/ranking')
			.query({interval: 'month', period: '2026-11-01', asOf: '2026-10-18'})
			.expect(400);
		expect(future.body.message).toBe(MERCHANT_RANKING_FUTURE_PERIOD);
	});
});
