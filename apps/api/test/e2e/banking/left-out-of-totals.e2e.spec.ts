import {getRepositoryToken} from '@nestjs/typeorm';
import type {BankTransactionsResponse} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {In, Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {McpReaderService} from '@modules/banking/mcp/mcp-reader.service';

import {getApp} from '../../setup/e2e.setup';
import {HOLDER, TO_OWN_ACCOUNT, bankRow, named} from '../../utils/bank-rows';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {UNDOABLE} from '../../utils/undoable';

const AS_OF = '2026-08-31';
const AUGUST = {'filter[date][from]': '2026-08-01', 'filter[date][to]': '2026-08-31'};
const GYM = {...named('Example Gym'), category: 'HEALTH'} as const;
const GYM_MONTHS = ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08'];

describe('Leave out of totals', () => {
	async function seed() {
		const {id, agent, bankData} = await createOwner({
			bankData: [
				{
					syncedAt: '2026-08-31T12:00:00.000Z',
					accounts: [
						{
							name: HOLDER,
							balance: '1500.00',
							transactionsFetchedThrough: AS_OF,
							transactions: [
								bankRow('2026-08-12', '-50.00', named('Example Shop')),
								bankRow('2026-08-20', '-20.00', {...named('Example Market'), category: 'GROCERIES'}),
								bankRow('2026-08-15', '-100.00', {...named('Example Savings'), ...TO_OWN_ACCOUNT}),
								bankRow('2026-08-25', '2000.00', {...named('Example Employer'), category: 'INCOME'}),
								...GYM_MONTHS.map((month) => bankRow(`${month}-05`, '-30.00', GYM)),
							],
						},
					],
				},
			],
		});
		const [shop, market, transfer, , ...gym] = bankData[0].bankAccounts[0].transactionIds;
		return {id, agent, gym, shop, market, transfer};
	}

	async function reads(agent: TestAgent) {
		const get = async (path: string, query: Record<string, string>) =>
			(await agent.get(path).query(query).expect(200)).body as unknown;
		return {
			totals: await get('/bank-transactions/totals', AUGUST),
			dayTotals: await get('/bank-transactions/day-totals', AUGUST),
			summary: await get('/bank-transactions/summary', {month: '2026-08', asOf: AS_OF}),
			cashFlow: await get('/bank-transactions/cash-flow', {
				interval: 'month',
				from: '2026-03-01',
				to: AS_OF,
				asOf: AS_OF,
			}),
			breakdown: await get('/bank-transactions/breakdown', {
				interval: 'month',
				by: 'category',
				from: '2026-08-01',
				to: AS_OF,
				asOf: AS_OF,
			}),
			ranking: await get('/merchants/ranking', {interval: 'month', period: '2026-08-01', asOf: AS_OF}),
			merchants: await get('/merchants', {}),
			recurring: await get('/recurring-series', {asOf: AS_OF}),
			balanceTrend: await get('/bank-transactions/balance-trend', {
				interval: 'month',
				from: '2026-03-01',
				to: AS_OF,
				asOf: AS_OF,
			}),
		};
	}

	async function mcpReads(ownerId: Account['id']) {
		const owner = await getApp()
			.get<Repository<Account>>(getRepositoryToken(Account))
			.findOneByOrFail({id: ownerId});
		const reader = getApp().get(McpReaderService).forAccount(owner);
		const august = {date: {from: '2026-08-01', to: '2026-08-31'}};
		return {
			totals: await reader.transactionTotals({filters: august}),
			summary: await reader.monthSummary({month: '2026-08', asOf: AS_OF}),
			cashFlow: await reader.cashFlow({interval: 'month', from: '2026-03-01', to: AS_OF, asOf: AS_OF}),
			breakdown: await reader.spendingBreakdown({
				interval: 'month',
				by: 'category',
				from: '2026-08-01',
				to: AS_OF,
				asOf: AS_OF,
			}),
			ranking: await reader.merchantRanking({interval: 'month', period: '2026-08-01', asOf: AS_OF}),
			merchants: await reader.listMerchants({}),
			recurring: await reader.listRecurring({asOf: AS_OF}),
		};
	}

	const listed = async (agent: TestAgent, query: Record<string, string>) =>
		((await agent.get('/bank-transactions').query(query).expect(200)).body as BankTransactionsResponse)
			.transactions;
	const recurringOf = async (agent: TestAgent, id: string) =>
		(await agent.get(`/bank-transactions/${id}/recurring`).query({asOf: AS_OF}).expect(200)).body as unknown;

	it('leaves one payment out of every total and the AI assistant’s reads, keeps it listed and the balance, and puts it back', async () => {
		const {id: ownerId, agent, gym} = await seed();
		const augustGym = gym.at(-1)!;
		const before = await reads(agent);
		expect(before.totals).toMatchObject({spending: '100.00', income: '2000.00'});
		expect(await recurringOf(agent, augustGym)).not.toBeNull();

		const response = await agent
			.patch(`/bank-transactions/${augustGym}/left-out-of-totals`)
			.send({leftOutOfTotals: true})
			.expect(200);

		expect(response.body).toMatchObject({id: augustGym, leftOutOfTotals: true});
		const after = await reads(agent);
		expect(after.totals).toMatchObject({spending: '70.00', income: '2000.00', count: 5});
		expect(after.dayTotals).toMatchObject({
			days: expect.arrayContaining([
				{date: '2026-08-05', spending: '0.00', income: '0.00', net: '0.00', count: 1},
			]),
		});
		expect(after.summary).toMatchObject({totals: {spending: '70.00', income: '2000.00'}});
		expect(
			(after.summary as {categories: Array<{category: string}>}).categories.map(({category}) => category),
		).toEqual(['SHOPPING', 'GROCERIES']);
		expect((after.cashFlow as {periods: Array<{spending: string}>}).periods.map(({spending}) => spending)).toEqual([
			'30.00',
			'30.00',
			'30.00',
			'30.00',
			'30.00',
			'70.00',
		]);
		const parts = (after.breakdown as {periods: Array<{total: string; parts: Array<{key: string}>}>}).periods[0];
		expect(parts).toMatchObject({total: '70.00'});
		expect(parts.parts.map(({key}) => key)).toEqual(['SHOPPING', 'GROCERIES']);
		const rankedNames = (body: unknown) =>
			(body as {merchants: Array<{name: string}>}).merchants.map(({name}) => name);
		expect(rankedNames(before.ranking)).toContain('Example Gym');
		expect(rankedNames(after.ranking)).toEqual(['Example Shop', 'Example Market']);
		const gymGroup = (body: unknown) =>
			(body as {merchants: Array<{name: string; spent: string}>}).merchants.find(
				({name}) => name === 'Example Gym',
			);
		expect(gymGroup(before.merchants)).toMatchObject({spent: '180.00'});
		expect(gymGroup(after.merchants)).toMatchObject({spent: '150.00'});
		expect(await recurringOf(agent, augustGym)).toBeNull();
		const series = (await recurringOf(agent, gym.at(-2)!)) as {payments: Array<{id: string}>};
		expect(series.payments.map(({id}) => id)).toEqual([gym[4], gym[3], gym[2]]);
		expect(after.balanceTrend).toEqual(before.balanceTrend);

		const mcp = await mcpReads(ownerId);
		expect(mcp).toEqual({
			totals: after.totals,
			summary: after.summary,
			cashFlow: after.cashFlow,
			breakdown: after.breakdown,
			ranking: after.ranking,
			merchants: after.merchants,
			recurring: after.recurring,
		});

		const august = await listed(agent, AUGUST);
		expect(august.map(({id}) => id)).toContain(augustGym);
		expect(august.find(({id}) => id === augustGym)).toMatchObject({leftOutOfTotals: true});
		expect(august.filter(({id}) => id !== augustGym).every(({leftOutOfTotals}) => !leftOutOfTotals)).toBe(true);
		expect((await listed(agent, {'filter[cashFlows][]': 'LEFT_OUT'})).map(({id}) => id)).toEqual([augustGym]);
		expect((await listed(agent, {...AUGUST, 'filter[cashFlows][]': 'SPENDING'})).map(({id}) => id)).not.toContain(
			augustGym,
		);
		expect(
			await agent.get('/bank-transactions/totals').query({'filter[cashFlows][]': 'LEFT_OUT'}).expect(200),
		).toMatchObject({body: {spending: '0.00', income: '0.00', count: 1}});

		await agent
			.patch(`/bank-transactions/${augustGym}/left-out-of-totals`)
			.send({leftOutOfTotals: false})
			.expect(200);

		expect(await reads(agent)).toEqual(before);
		expect(await recurringOf(agent, augustGym)).not.toBeNull();
	});

	it('leaves picked rows, or every row a filter matches, out of totals in one write, and counts them again', async () => {
		const {agent, gym, shop, market, transfer} = await seed();
		const totals = async () =>
			(await agent.get('/bank-transactions/totals').query(AUGUST).expect(200)).body as unknown;
		const ownTransfers = async () =>
			(
				(await agent.get('/bank-transactions/summary').query({month: '2026-08', asOf: AS_OF}).expect(200))
					.body as {totals: {ownTransfers: string}}
			).totals.ownTransfers;
		const before = await totals();
		expect(await ownTransfers()).toBe('100.00');

		const picked = await agent
			.patch('/bank-transactions/bulk-left-out-of-totals')
			.send({transactionIds: [shop, market, transfer], leftOutOfTotals: true})
			.expect(200);

		expect(picked.body).toEqual({updated: 3, ...UNDOABLE});
		expect(await totals()).toMatchObject({spending: '30.00', income: '2000.00'});
		expect(await ownTransfers()).toBe('0.00');
		await agent
			.patch('/bank-transactions/bulk-left-out-of-totals')
			.send({transactionIds: [shop, market, transfer], leftOutOfTotals: true})
			.expect(200, {updated: 0});

		const filtered = await agent
			.patch('/bank-transactions/bulk-left-out-of-totals')
			.send({filter: {search: 'Example Gym'}, leftOutOfTotals: true})
			.expect(200);
		expect(filtered.body).toEqual({updated: gym.length, ...UNDOABLE});
		expect(await totals()).toMatchObject({spending: '0.00', income: '2000.00'});

		const countedAgain = await agent
			.patch('/bank-transactions/bulk-left-out-of-totals')
			.send({filter: {cashFlows: ['LEFT_OUT']}, leftOutOfTotals: false})
			.expect(200);
		expect(countedAgain.body).toEqual({updated: gym.length + 3, ...UNDOABLE});
		expect(await totals()).toEqual(before);
		expect(await ownTransfers()).toBe('100.00');
	});

	it("refuses another owner's row, alone or in a selection, and writes nothing", async () => {
		const {agent, shop} = await seed();
		const other = await createOwner({
			bankData: [{accounts: [{transactions: [bankRow('2026-08-12', '-9.00')]}]}],
		});
		const [othersRow] = other.bankData[0].bankAccounts[0].transactionIds;
		const flags = () =>
			getApp()
				.get<Repository<BankTransaction>>(getRepositoryToken(BankTransaction))
				.find({
					select: {id: true, leftOutOfTotals: true},
					where: {id: In([shop, othersRow])},
					order: {id: 'ASC'},
				});
		const before = await flags();

		await agent
			.patch(`/bank-transactions/${othersRow}/left-out-of-totals`)
			.send({leftOutOfTotals: true})
			.expect(404, refusal(404, 'transaction_not_found'));
		await agent
			.patch('/bank-transactions/bulk-left-out-of-totals')
			.send({transactionIds: [shop, othersRow], leftOutOfTotals: true})
			.expect(404, refusal(404, 'transaction_not_found'));
		await other.agent
			.patch('/bank-transactions/bulk-left-out-of-totals')
			.send({filter: {search: 'Example Shop'}, leftOutOfTotals: true})
			.expect(404, refusal(404, 'transaction_not_found'));

		expect(await flags()).toEqual(before);
		expect(before).toHaveLength(2);
		expect(before.every(({leftOutOfTotals}) => !leftOutOfTotals)).toBe(true);
	});

	it.each<[string, (shop: string) => [string, object]]>([
		[
			'a selection given both by ids and by filter',
			(shop) => [
				'/bank-transactions/bulk-left-out-of-totals',
				{transactionIds: [shop], filter: {search: 'Example Shop'}, leftOutOfTotals: true},
			],
		],
		['a change without a choice', (shop) => [`/bank-transactions/${shop}/left-out-of-totals`, {}]],
	])('refuses %s and writes nothing', async (_case, requestFor) => {
		const {agent, shop} = await seed();
		const before = await reads(agent);
		const [path, body] = requestFor(shop);

		await agent.patch(path).send(body).expect(400);

		expect(await reads(agent)).toEqual(before);
	});
});
