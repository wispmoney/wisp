import {INestApplication} from '@nestjs/common';
import {BANK_CONNECTION_ERROR_MESSAGES} from '@wisp/contracts';
import type {
	BankBalanceTrend,
	BankConnection as BankConnectionResponse,
	BankTransactionCategory,
	BankTransaction as BankTransactionResponse,
	BankTransactionsResponse,
} from '@wisp/contracts';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {McpReaderService} from '@modules/banking/mcp/mcp-reader.service';

import {getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';

const AS_OF = '2026-08-31';
const AUGUST = {'filter[date][from]': '2026-08-01', 'filter[date][to]': '2026-08-31'};
const MAIN_IBAN = 'NL91ABNA0417164300';
const CARD_IBAN = 'DE89370400440532013000';
const GYM_MONTHS = ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08'];

const categorized = (bookingDate: string, amount: string, category: BankTransactionCategory) =>
	({amount, bookingDate, category, categoryStatus: 'COMPLETED', categorySource: 'AI'}) as const;

describe('Bank account settings', () => {
	let app: INestApplication<Server>;

	beforeAll(() => {
		app = getApp();
	});

	async function createSettingsOwner({transferReceived = false}: {transferReceived?: boolean} = {}) {
		const received = {
			...categorized('2026-08-15', '100.00', 'TRANSFER_IN'),
			description: 'Example Savings',
			counterpartyIban: CARD_IBAN,
		};
		const {id, agent, bankData} = await createOwner({
			bankData: [
				{
					syncedAt: '2026-08-31T12:00:00.000Z',
					accounts: [
						{
							iban: MAIN_IBAN,
							balance: '1500.00',
							transactionsFetchedThrough: AS_OF,
							transactions: [
								{
									...categorized('2026-08-20', '-20.00', 'GROCERIES'),
									description: 'Example Market',
									counterpartyName: 'Example Market',
								},
								{
									...categorized('2026-08-25', '2000.00', 'INCOME'),
									description: 'Example Employer',
									counterpartyName: 'Example Employer',
								},
								...(transferReceived ? [received] : []),
							],
						},
						{
							name: 'Card account',
							iban: CARD_IBAN,
							balance: '200.00',
							transactionsFetchedThrough: AS_OF,
							transactions: [
								...GYM_MONTHS.map((month) => ({
									...categorized(`${month}-05`, '-30.00', 'HEALTH'),
									description: 'Example Gym',
									counterpartyName: 'Example Gym',
								})),
								{
									...categorized('2026-08-12', '-50.00', 'SHOPPING'),
									description: 'Example Shop',
									counterpartyName: 'Example Shop',
								},
								{
									...categorized('2026-08-15', '-100.00', 'TRANSFER_OUT'),
									description: 'Example Savings',
									counterpartyName: 'Example Savings',
									counterpartyIban: MAIN_IBAN,
								},
							],
						},
					],
				},
			],
		});
		const [{connectionId, bankAccounts}] = bankData;
		const [main, card] = bankAccounts;
		const [transferId, shopId, newestGymId] = [...card.transactionIds].reverse();
		return {id, agent, connectionId, main, card, transferId, shopId, newestGymId};
	}

	async function reads(agent: TestAgent) {
		const get = async (path: string, query: Record<string, string>) =>
			(await agent.get(path).query(query).expect(200)).body as unknown;
		return {
			recurring: await get('/recurring-series', {asOf: AS_OF}),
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
			balanceTrend: await get('/bank-transactions/balance-trend', {
				interval: 'month',
				from: '2026-03-01',
				to: AS_OF,
				asOf: AS_OF,
			}),
		};
	}

	const accountRow = (id: string) => app.get(DataSource).getRepository(Account).findOneByOrFail({id});
	const connectionsOf = async (agent: TestAgent) =>
		(await agent.get('/bank-connections').expect(200)).body as BankConnectionResponse[];
	const accountOf = async (agent: TestAgent, id: string) =>
		(await connectionsOf(agent)).flatMap(({bankAccounts}) => bankAccounts).find((account) => account.id === id);
	const listed = async (agent: TestAgent, query: Record<string, string>) =>
		((await agent.get('/bank-transactions').query(query).expect(200)).body as BankTransactionsResponse)
			.transactions;
	const recurringOf = async (agent: TestAgent, id: string) =>
		(await agent.get(`/bank-transactions/${id}/recurring`).query({asOf: AS_OF}).expect(200)).body as unknown;

	it('names the account as the owner renamed it in every account read, and goes back to the bank’s name', async () => {
		const {id, agent, connectionId, main, card, shopId, transferId} = await createSettingsOwner({
			transferReceived: true,
		});

		const response = await agent
			.patch(`/bank-connections/${connectionId}/accounts/${card.id}`)
			.send({alias: '  Holiday card  '})
			.expect(200);

		expect(response.body).toMatchObject({
			id: card.id,
			name: 'Card account',
			alias: 'Holiday card',
			isHidden: false,
		});
		expect(await accountOf(agent, card.id)).toMatchObject({alias: 'Holiday card'});
		expect(await accountOf(agent, main.id)).toMatchObject({alias: null});
		expect((await listed(agent, AUGUST)).find(({id}) => id === shopId)).toMatchObject({
			bankAccountName: 'Card account',
			bankAccountAlias: 'Holiday card',
		});
		const detail = async (id: string) =>
			(await agent.get(`/bank-transactions/${id}`).expect(200)).body as BankTransactionResponse;
		expect(await detail(shopId)).toMatchObject({bankAccountAlias: 'Holiday card'});
		expect((await detail(main.transactionIds[2])).ownTransfer?.counterpart).toMatchObject({
			id: transferId,
			bankAccountAlias: 'Holiday card',
		});
		const assistant = await app
			.get(McpReaderService)
			.forAccount(await accountRow(id))
			.listAccounts();
		expect(assistant.flatMap(({bankAccounts}) => bankAccounts).find(({id}) => id === card.id)).toMatchObject({
			alias: 'Holiday card',
		});

		await agent.patch(`/bank-connections/${connectionId}/accounts/${card.id}`).send({alias: '   '}).expect(200);
		expect(await accountOf(agent, card.id)).toMatchObject({name: 'Card account', alias: null});
		await agent
			.patch(`/bank-connections/${connectionId}/accounts/${card.id}`)
			.send({alias: 'Holiday card'})
			.expect(200);
		await agent.patch(`/bank-connections/${connectionId}/accounts/${card.id}`).send({alias: null}).expect(200);
		expect(await accountOf(agent, card.id)).toMatchObject({alias: null});

		await agent
			.patch(`/bank-connections/${connectionId}/accounts/${card.id}`)
			.send({alias: 'x'.repeat(101)})
			.expect(400);
		expect(await accountOf(agent, card.id)).toMatchObject({alias: null});
	});

	it('takes a hidden account’s rows out of every total and the AI assistant’s reads, keeps them listed and its balance, and puts them back when shown', async () => {
		const {id, agent, connectionId, main, card, shopId, newestGymId} = await createSettingsOwner();
		const before = await reads(agent);
		expect(before.totals).toMatchObject({spending: '100.00', income: '2000.00'});
		expect(before.summary).toMatchObject({totals: {spending: '100.00', ownTransfers: '100.00'}});
		expect(await recurringOf(agent, newestGymId)).not.toBeNull();

		const response = await agent
			.patch(`/bank-connections/${connectionId}/accounts/${card.id}`)
			.send({isHidden: true})
			.expect(200);

		expect(response.body).toMatchObject({id: card.id, isHidden: true, currentBalanceAmount: '200.00000000'});
		expect(await accountOf(agent, main.id)).toMatchObject({isHidden: false});
		const after = await reads(agent);
		expect(after.totals).toMatchObject({spending: '20.00', income: '2000.00', count: 5});
		expect(after.summary).toMatchObject({totals: {spending: '20.00', income: '2000.00', ownTransfers: '0.00'}});
		expect(
			(after.summary as {categories: Array<{category: string}>}).categories.map(({category}) => category),
		).toEqual(['GROCERIES']);
		expect(
			(after.cashFlow as {periods: Array<{spending: string | null}>}).periods.map(({spending}) => spending),
		).toEqual([null, null, null, null, null, '20.00']);
		const parts = (after.breakdown as {periods: Array<{total: string; parts: Array<{key: string}>}>}).periods[0];
		expect(parts).toMatchObject({total: '20.00'});
		expect(parts.parts.map(({key}) => key)).toEqual(['GROCERIES']);
		const rankedNames = (body: unknown) =>
			(body as {merchants: Array<{name: string}>}).merchants.map(({name}) => name);
		expect(rankedNames(before.ranking)).toEqual(['Example Shop', 'Example Gym', 'Example Market']);
		expect(rankedNames(after.ranking)).toEqual(['Example Market']);
		const spentAt = (body: unknown, name: string) =>
			(body as {merchants: Array<{name: string; spent: string}>}).merchants.find(
				(merchant) => merchant.name === name,
			)?.spent;
		expect(spentAt(before.merchants, 'Example Gym')).toBe('180.00');
		expect(spentAt(after.merchants, 'Example Gym') ?? '0.00').toBe('0.00');
		expect(spentAt(after.merchants, 'Example Market')).toBe('20.00');
		expect(await recurringOf(agent, newestGymId)).toBeNull();
		expect(after.recurring).not.toEqual(before.recurring);
		const august = (body: unknown) => (body as BankBalanceTrend).periods.at(-1)!;
		expect(august(before.balanceTrend)).toMatchObject({total: '1700.00'});
		expect(august(after.balanceTrend)).toMatchObject({
			total: '1500.00',
			accounts: expect.arrayContaining([{id: card.id, balance: '200.00', ownBalance: '200.00', unknown: false}]),
		});
		const march = (body: unknown) => (body as BankBalanceTrend).periods[0];
		expect(march(before.balanceTrend)).toMatchObject({start: '2026-03-01', total: '500.00'});
		expect(march(after.balanceTrend)).toMatchObject({
			start: '2026-03-01',
			total: null,
			accounts: expect.arrayContaining([{id: card.id, balance: '500.00', ownBalance: '500.00', unknown: false}]),
		});

		const reader = app.get(McpReaderService).forAccount(await accountRow(id));
		expect(await reader.transactionTotals({filters: {date: {from: '2026-08-01', to: '2026-08-31'}}})).toEqual(
			after.totals,
		);
		expect(await reader.monthSummary({month: '2026-08', asOf: AS_OF})).toEqual(after.summary);
		expect(await reader.listRecurring({asOf: AS_OF})).toEqual(after.recurring);

		const rows = await listed(agent, AUGUST);
		expect(rows.find(({id}) => id === shopId)).toMatchObject({bankAccountHidden: true, leftOutOfTotals: false});
		expect(rows.filter(({bankAccountId}) => bankAccountId === main.id)).toEqual(
			expect.arrayContaining([expect.objectContaining({bankAccountHidden: false})]),
		);
		expect(rows.some(({bankAccountId, bankAccountHidden}) => bankAccountId === main.id && bankAccountHidden)).toBe(
			false,
		);

		await agent.patch(`/bank-connections/${connectionId}/accounts/${card.id}`).send({isHidden: false}).expect(200);

		expect(await reads(agent)).toEqual(before);
		expect(await recurringOf(agent, newestGymId)).not.toBeNull();
	});

	it("refuses another owner's account, or one named under another connection, for rename, hide and remove, and changes nothing", async () => {
		const owner = await createSettingsOwner();
		const other = await createSettingsOwner();
		const {agent, connectionId, card} = owner;
		const state = async () => ({
			owner: await connectionsOf(owner.agent),
			other: await connectionsOf(other.agent),
			ownerRows: await listed(owner.agent, {}),
			otherRows: await listed(other.agent, {}),
		});
		const before = await state();
		expect(before).toMatchObject({ownerRows: {length: 10}, otherRows: {length: 10}});
		const otherPath = `/bank-connections/${other.connectionId}/accounts/${other.card.id}`;
		const crossedPath = `/bank-connections/${other.connectionId}/accounts/${card.id}`;

		for (const path of [otherPath, crossedPath]) {
			await agent.patch(path).send({alias: 'Taken'}).expect(404, refusal(404, 'bank_account_not_found'));
			await agent.patch(path).send({isHidden: true}).expect(404, refusal(404, 'bank_account_not_found'));
			await agent.delete(path).send({confirmation: 'DELETE'}).expect(404, refusal(404, 'bank_account_not_found'));
		}
		const refused = await agent
			.delete(`/bank-connections/${connectionId}/accounts/${card.id}`)
			.send({confirmation: 'DELETE'})
			.expect(409);
		expect(refused.body).toEqual({
			statusCode: 409,
			code: 'synced_account_removal',
			message: BANK_CONNECTION_ERROR_MESSAGES.synced_account_removal,
		});
		await agent.delete(`/bank-connections/${connectionId}/accounts/${card.id}`).send({}).expect(400);
		for (const isHidden of ['yes', null]) {
			await agent.patch(`/bank-connections/${connectionId}/accounts/${card.id}`).send({isHidden}).expect(400);
		}

		expect(await state()).toEqual(before);
	});
});
