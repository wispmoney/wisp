import {INestApplication} from '@nestjs/common';
import type {ScopedOneOffPurchases} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {ONE_OFF_PURCHASES_FUTURE_PERIOD} from '@modules/banking/api/constants/banking-messages.constants';
import type {BankTransaction} from '@modules/banking/bank-transaction.entity';

import {BankingFixtures, CURRENCY_EXCHANGE_EVENT, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

const ONE_OFFS = '/bank-transactions/one-off-purchases';
const AS_OF = '2026-10-18';
const YEAR_OF_MONTHS = ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'];

const smallPurchases = (count: number) =>
	Array.from({length: count}, (_, index) =>
		bookedRow(
			`${YEAR_OF_MONTHS[index % YEAR_OF_MONTHS.length]}-${String((index % 27) + 1).padStart(2, '0')}`,
			`-${11 + index}.00`,
			named(`Example Shop ${index}`),
		),
	);

const named = (name: string) => ({counterpartyName: name, description: name});

describe('One-off purchases', () => {
	let app: INestApplication;
	let fixtures: BankingFixtures;

	beforeAll(() => {
		app = getApp();
		fixtures = new BankingFixtures(app);
	});

	const coveredOwner = async () => {
		const owner = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update(owner.bankAccount.id, {transactionsFetchedThrough: AS_OF});
		return owner;
	};
	const read = async (agent: TestAgent, query: Record<string, string | number>) =>
		(
			await agent
				.get(ONE_OFFS)
				.query({asOf: AS_OF, ...query})
				.expect(200)
		).body as ScopedOneOffPurchases;
	const names = ({purchases}: ScopedOneOffPurchases) => purchases.map(({counterpartyName}) => counterpartyName);

	it('lists a month’s or year’s purchases above the bar of the owner’s 12 months, biggest first', async () => {
		const {agent, bankAccount} = await coveredOwner();
		const other = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.createTransactions(bankAccount, [
			...smallPurchases(95),
			bookedRow('2026-02-10', '-900.00', named('Example Furniture')),
			bookedRow('2026-09-10', '-300.00', named('Example Cycles')),
			bookedRow('2026-10-02', '-250.00', named('Example Cameras')),
			bookedRow('2026-10-03', '-400.00', named('Example Travel')),
			bookedRow('2026-10-04', '-120.00', named('Example Garden')),
			...Array.from({length: 20}, (_, day) =>
				bookedRow(`2025-10-${String((day % 15) + 1).padStart(2, '0')}`, '-5000.00', named(`Older Shop ${day}`)),
			),
		]);
		await fixtures.createTransactions(other.bankAccount, [
			bookedRow('2026-10-05', '-9000.00', named('Someone else')),
		]);

		const month = await read(agent, {interval: 'month', period: '2026-10-10'});
		expect(month).toMatchObject({
			baseCurrency: 'EUR',
			interval: 'month',
			start: '2026-10-01',
			end: '2026-10-31',
			through: AS_OF,
		});
		expect(names(month)).toEqual(['Example Travel', 'Example Cameras', 'Example Garden']);
		expect(names(await read(agent, {interval: 'month', period: '2026-10-01', limit: 2}))).toEqual([
			'Example Travel',
			'Example Cameras',
		]);
		const year = await read(agent, {interval: 'year', period: '2026-03-01', limit: 50});
		expect(year).toMatchObject({start: '2026-01-01', end: '2026-12-31', through: AS_OF});
		expect(names(year)).toEqual([
			'Example Furniture',
			'Example Travel',
			'Example Cycles',
			'Example Cameras',
			'Example Garden',
		]);
		expect(names(await read(agent, {interval: 'month', period: '2026-08-01'}))).toEqual([]);
	});

	it('leaves out recurring payments, a pending one at about the bill’s price included, and money that is no purchase', async () => {
		const {agent, bankAccount} = await coveredOwner();
		const rent = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10'].map((month) =>
			bookedRow(`${month}-01`, '-1500.00', {...named('Example Housing'), category: 'HOUSING_AND_UTILITIES'}),
		);
		const left: Array<Partial<BankTransaction>> = [
			{category: null, ownTransferEvidence: 'IBAN'},
			CURRENCY_EXCHANGE_EVENT,
			{leftOutOfTotals: true},
			{category: 'TRANSFER_OUT'},
			{category: 'REFUND'},
		];
		await fixtures.createTransactions(bankAccount, [
			...rent,
			...['2026-04', '2026-05', '2026-06', '2026-07', '2026-08'].map((month) =>
				bookedRow(`${month}-03`, '-900.00', {...named('Example Gym'), category: 'HEALTH'}),
			),
			bookedRow('2026-10-13', '-950.00', {
				...named('Example Gym'),
				category: 'HEALTH',
				transactionStatus: 'PDNG',
			}),
			...['2026-06', '2026-07', '2026-08', '2026-09', '2026-10'].map((month) =>
				bookedRow(`${month}-01`, '-4.00', {...named('Example Papers'), category: 'SERVICES'}),
			),
			bookedRow('2026-10-18', '-7.00', {
				...named('Example Papers'),
				category: 'SERVICES',
				transactionStatus: 'PDNG',
			}),
			bookedRow('2026-10-18', '-1500.00', {
				...named('Example Housing'),
				category: 'HOUSING_AND_UTILITIES',
				transactionStatus: 'PDNG',
			}),
			bookedRow('2026-10-17', '-4000.00', {
				...named('Example Housing'),
				category: 'SHOPPING',
				transactionStatus: 'PDNG',
			}),
			bookedRow('2026-10-12', '-1700.00', {
				...named('Example Housing'),
				category: 'SHOPPING',
				transactionStatus: 'PDNG',
			}),
			bookedRow('2026-10-15', '-1500.00', {
				...named('Example Carpenter'),
				category: 'SHOPPING',
				transactionStatus: 'PDNG',
			}),
			bookedRow('2026-10-17', '-1500.00', {
				...named('Example Housing'),
				category: 'SHOPPING',
				currency: 'USD',
				amountInBaseCurrency: '-1300.00',
				transactionStatus: 'PDNG',
			}),
			...left.map((overrides, index) =>
				bookedRow('2026-10-05', '-2000.00', {...named(`Left ${index}`), ...overrides}),
			),
			bookedRow('2026-10-06', '2000.00', {...named('Example Payer'), category: 'INCOME'}),
			bookedRow('2026-10-07', '-40.00', named('Example Shop')),
			bookedRow('2026-10-08', '-60.00', {...named('Example Market'), category: null}),
			bookedRow('2026-10-09', '-50.00', {...named('Example Salon'), category: 'NEEDS_REVIEW'}),
		]);

		expect(names(await read(agent, {interval: 'month', period: '2026-10-01', limit: 10}))).toEqual([
			'Example Housing',
			'Example Housing',
			'Example Carpenter',
			'Example Housing',
			'Example Gym',
			'Example Market',
			'Example Salon',
			'Example Shop',
			'Example Papers',
		]);
	});

	it('needs 60 purchases in the 12 months before a bar applies', async () => {
		const under = await coveredOwner();
		const enough = await coveredOwner();
		const october = bookedRow('2026-10-02', '-15.00', named('Example Cafe'));
		await fixtures.createTransactions(under.bankAccount, [...smallPurchases(58), october]);
		await fixtures.createTransactions(enough.bankAccount, [...smallPurchases(59), october]);

		expect(names(await read(under.agent, {interval: 'month', period: '2026-10-01'}))).toEqual(['Example Cafe']);
		expect(names(await read(enough.agent, {interval: 'month', period: '2026-10-01'}))).toEqual([]);
	});

	it('names none while there is no main currency', async () => {
		const {agent, bankAccount} = await createBankingOwner(app, {baseCurrency: null});
		await fixtures.createTransactions(bankAccount, [
			bookedRow('2026-10-02', '-15.00', {...named('Example Cafe'), amountInBaseCurrency: null}),
		]);

		expect(await read(agent, {interval: 'month', period: '2026-10-01'})).toMatchObject({
			baseCurrency: null,
			purchases: [],
		});
	});

	it.each([
		['a period after the date', {period: '2026-11-01'}, 'period', ONE_OFF_PURCHASES_FUTURE_PERIOD],
		['an unknown interval', {interval: 'fortnight'}, 'interval', expect.any(String)],
		['too many rows', {limit: 51}, 'limit', expect.any(String)],
	])('refuses %s', async (_, query, field, rule) => {
		const {agent} = await createBankingOwner(app, {baseCurrency: 'EUR'});

		const refused = await agent
			.get(ONE_OFFS)
			.query({interval: 'month', period: '2026-10-01', asOf: AS_OF, ...query})
			.expect(400);
		expect(refused.body).toMatchObject({
			code: 'invalid_request',
			fields: [{field, rule}],
		});
	});
});
