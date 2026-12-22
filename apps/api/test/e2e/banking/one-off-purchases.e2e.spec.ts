import type {ScopedOneOffPurchases, TestBankTransactionInput} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {
	HOLDER,
	TO_OWN_ACCOUNT,
	bankRow,
	createOwnerReportingIn,
	createOwnerWithoutMainCurrency,
	named,
} from '../../utils/bank-rows';
import {createOwner} from '../../utils/owner';
import {ONE_OFFS} from '../../utils/report-utils';

const AS_OF = '2026-10-18';
const YEAR_OF_MONTHS = ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'];

const smallPurchases = (count: number) =>
	Array.from({length: count}, (_, index) =>
		bankRow(
			`${YEAR_OF_MONTHS[index % YEAR_OF_MONTHS.length]}-${String((index % 27) + 1).padStart(2, '0')}`,
			`-${11 + index}.00`,
			named(`Example Shop ${index}`),
		),
	);

describe('One-off purchases', () => {
	const ownerWith = (transactions: TestBankTransactionInput[]) =>
		createOwner({bankData: [{accounts: [{transactionsFetchedThrough: AS_OF, transactions}]}]});
	const read = async (agent: TestAgent, query: Record<string, string | number>) =>
		(
			await agent
				.get(ONE_OFFS)
				.query({asOf: AS_OF, ...query})
				.expect(200)
		).body as ScopedOneOffPurchases;
	const names = ({purchases}: ScopedOneOffPurchases) => purchases.map(({counterpartyName}) => counterpartyName);

	it('lists a month’s or year’s purchases above the bar of the owner’s 12 months, biggest first', async () => {
		await ownerWith([bankRow('2026-10-05', '-9000.00', named('Someone else'))]);
		const {agent} = await ownerWith([
			...smallPurchases(95),
			bankRow('2026-02-10', '-900.00', named('Example Furniture')),
			bankRow('2026-09-10', '-300.00', named('Example Cycles')),
			bankRow('2026-10-02', '-250.00', named('Example Cameras')),
			bankRow('2026-10-03', '-400.00', named('Example Travel')),
			bankRow('2026-10-04', '-120.00', named('Example Garden')),
			...Array.from({length: 20}, (_, day) =>
				bankRow(`2025-10-${String((day % 15) + 1).padStart(2, '0')}`, '-5000.00', named(`Older Shop ${day}`)),
			),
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
		const rent = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10'].map((month) =>
			bankRow(`${month}-01`, '-1500.00', {...named('Example Housing'), category: 'HOUSING_AND_UTILITIES'}),
		);
		const left: Array<Partial<TestBankTransactionInput>> = [
			TO_OWN_ACCOUNT,
			{description: 'Exchanged to GBP', category: null},
			{leftOutOfTotals: true},
			{category: 'TRANSFER_OUT'},
			{category: 'REFUND'},
		];
		const euros = [
			...rent,
			...['2026-04', '2026-05', '2026-06', '2026-07', '2026-08'].map((month) =>
				bankRow(`${month}-03`, '-900.00', {...named('Example Gym'), category: 'HEALTH'}),
			),
			bankRow('2026-10-13', '-950.00', {
				...named('Example Gym'),
				category: 'HEALTH',
				pending: true,
			}),
			...['2026-06', '2026-07', '2026-08', '2026-09', '2026-10'].map((month) =>
				bankRow(`${month}-01`, '-4.00', {...named('Example Papers'), category: 'SERVICES'}),
			),
			bankRow('2026-10-18', '-7.00', {
				...named('Example Papers'),
				category: 'SERVICES',
				pending: true,
			}),
			bankRow('2026-10-18', '-1500.00', {
				...named('Example Housing'),
				category: 'HOUSING_AND_UTILITIES',
				pending: true,
			}),
			bankRow('2026-10-17', '-4000.00', {
				...named('Example Housing'),
				category: 'SHOPPING',
				pending: true,
			}),
			bankRow('2026-10-12', '-1700.00', {
				...named('Example Housing'),
				category: 'SHOPPING',
				pending: true,
			}),
			bankRow('2026-10-15', '-1500.00', {
				...named('Example Carpenter'),
				category: 'SHOPPING',
				pending: true,
			}),
			bankRow('2026-10-17', '-1500.00', {
				...named('Example Housing'),
				category: 'SHOPPING',
				currency: 'USD',
				instructedAmount: '1300.00',
				instructedCurrency: 'EUR',
				pending: true,
			}),
			...left.map((overrides, index) =>
				bankRow('2026-10-05', '-2000.00', {...named(`Left ${index}`), ...overrides}),
			),
			bankRow('2026-10-06', '2000.00', {...named('Example Payer'), category: 'INCOME'}),
			bankRow('2026-10-07', '-40.00', named('Example Shop')),
			bankRow('2026-10-08', '-60.00', {...named('Example Market'), category: null}),
			bankRow('2026-10-09', '-50.00', {...named('Example Salon'), category: 'NEEDS_REVIEW'}),
		];
		const pounds = [bankRow('2026-10-05', '1700.00', {description: 'Exchanged to GBP', category: null})];
		const {agent} = await createOwnerReportingIn('EUR', [
			{
				accounts: [
					{name: HOLDER, transactionsFetchedThrough: AS_OF, transactions: euros},
					{name: HOLDER, transactionsFetchedThrough: AS_OF, currency: 'GBP', transactions: pounds},
				],
			},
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
		const october = bankRow('2026-10-02', '-15.00', named('Example Cafe'));
		const under = await ownerWith([...smallPurchases(58), october]);
		const enough = await ownerWith([...smallPurchases(59), october]);

		expect(names(await read(under.agent, {interval: 'month', period: '2026-10-01'}))).toEqual(['Example Cafe']);
		expect(names(await read(enough.agent, {interval: 'month', period: '2026-10-01'}))).toEqual([]);
	});

	it('knows a month no account covers only from the transactions stored in it', async () => {
		const {agent} = await createOwner({
			bankData: [
				{
					accounts: [
						{
							syncCoveredFrom: '2026-05-01',
							syncCoveredThrough: '2026-05-31',
							transactions: [bankRow('2026-07-05', '-15.00', named('Example Cafe'))],
						},
						{
							transactionsFetchedThrough: AS_OF,
							transactions: [bankRow('2026-09-01', '-6.00', named('Example Market'))],
						},
					],
				},
			],
		});

		for (const [start, end, through, purchases] of [
			['2026-04-01', '2026-04-30', null, []],
			['2026-06-01', '2026-06-30', null, []],
			['2026-07-01', '2026-07-31', '2026-07-31', ['Example Cafe']],
		] as const) {
			const month = await read(agent, {interval: 'month', period: start});
			expect(month).toMatchObject({start, end, through, scope: {from: start, through: end}});
			expect(names(month)).toEqual(purchases);
		}
	});

	it('names none while there is no main currency', async () => {
		const cafe = bankRow('2026-10-02', '-15.00', named('Example Cafe'));
		const {agent} = await createOwnerWithoutMainCurrency({transactions: [cafe]});

		expect(await read(agent, {interval: 'month', period: '2026-10-01'})).toMatchObject({
			baseCurrency: null,
			purchases: [],
		});
	});

	it.each([
		['a period after the date', {period: '2026-11-01'}, 'period', "The period can't start after the given date."],
		['an unknown interval', {interval: 'fortnight'}, 'interval', expect.any(String)],
		['too many rows', {limit: 51}, 'limit', expect.any(String)],
	])('refuses %s', async (_, query, field, rule) => {
		const {agent} = await createOwner();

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
