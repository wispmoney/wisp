import {BANK_CONNECTION_ERROR_MESSAGES, type ClosedTaskList, type ClosedTaskRequest} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';
import TestAgent from 'supertest/lib/agent';

import {Clock} from '@core/time/clock';

import {getApp, loginAgent} from '../../setup/e2e.setup';
import {expectInvalidField} from '../../utils/auth-utils';
import {createOwner} from '../../utils/owner';

const FIRST = new Date('2027-01-04T09:00:00.000Z');
const LATER = new Date('2027-01-05T09:00:00.000Z');
const UNTIL = '2027-01-09T12:00:00.000Z';

describe('Closed tasks', () => {
	let now: jest.SpyInstance<Date, []>;

	beforeAll(() => {
		now = jest.spyOn(getApp().get(Clock), 'now');
	});
	beforeEach(() => now.mockReturnValue(FIRST));
	afterAll(() => now.mockRestore());

	const close = (agent: TestAgent, task: object) => agent.put('/closed-tasks').send(task);

	async function closedOf(agent: TestAgent) {
		return ((await agent.get('/closed-tasks').expect(200)).body as ClosedTaskList).tasks;
	}

	async function ownerWithBank() {
		const owner = await createOwner({bankData: [{accounts: [{name: 'Example Account'}]}]});
		const {connectionId: bankConnectionId, bankAccounts} = owner.bankData[0];
		return {...owner, bankConnectionId, bankAccountId: bankAccounts[0].id};
	}

	it('keeps each closed task with the state its owner saw, for every device, and replaces it when closed again', async () => {
		const {agent, credentials, bankConnectionId, bankAccountId} = await ownerWithBank();
		const other = await loginAgent(getApp().getHttpServer(), credentials.email, credentials.password);
		expect(await closedOf(agent)).toEqual([]);
		const tasks: ClosedTaskRequest[] = [
			{kind: 'bankAccess', bankConnectionId, status: 'ending', until: UNTIL},
			{kind: 'homeScreen'},
			{kind: 'statement', bankAccountId, coveredThrough: '2026-11-20'},
			{kind: 'syncFailing', bankConnectionId, lastSuccessfulSyncAt: null},
			{kind: 'uncategorized', newestAt: '2027-01-03T08:00:00.000Z'},
			{kind: 'waiting', last: '2027-01-12'},
		];
		const closedAt = FIRST.toISOString();
		for (const task of tasks) {
			expect((await close(agent, task).expect(200)).body).toEqual({...task, closedAt});
		}
		expect(await closedOf(other)).toEqual(tasks.map((task) => ({...task, closedAt})));

		now.mockReturnValue(LATER);
		const ended = {kind: 'bankAccess', bankConnectionId, status: 'ended', until: UNTIL};
		await Promise.all([close(agent, ended).expect(200), close(other, ended).expect(200)]);
		const inCapitals = {...ended, bankConnectionId: bankConnectionId.toUpperCase()};
		expect((await close(agent, inCapitals).expect(200)).body).toEqual({...ended, closedAt: LATER.toISOString()});

		expect(await closedOf(agent)).toEqual([
			...tasks.slice(1).map((task) => ({...task, closedAt})),
			{...ended, closedAt: LATER.toISOString()},
		]);
	});

	it('answers a bank or account of somebody else like one that does not exist, and keeps nothing', async () => {
		const owner = await ownerWithBank();
		const {agent} = await createOwner();
		const refusal = (code: 'connection_not_found' | 'bank_account_not_found') => ({
			statusCode: 404,
			code,
			message: BANK_CONNECTION_ERROR_MESSAGES[code],
		});
		for (const bankConnectionId of [owner.bankConnectionId, randomUUID()]) {
			const task = {kind: 'syncFailing', bankConnectionId, lastSuccessfulSyncAt: null};
			expect((await close(agent, task).expect(404)).body).toEqual(refusal('connection_not_found'));
		}
		for (const bankAccountId of [owner.bankAccountId, randomUUID()]) {
			const task = {kind: 'statement', bankAccountId, coveredThrough: null};
			expect((await close(agent, task).expect(404)).body).toEqual(refusal('bank_account_not_found'));
		}
		expect(await closedOf(agent)).toEqual([]);
		expect(await closedOf(owner.agent)).toEqual([]);
	});

	it('forgets the closed tasks of a bank and its accounts when the bank is removed', async () => {
		const {agent, bankConnectionId, bankAccountId} = await ownerWithBank();
		await close(agent, {kind: 'syncFailing', bankConnectionId, lastSuccessfulSyncAt: null}).expect(200);
		await close(agent, {kind: 'statement', bankAccountId, coveredThrough: null}).expect(200);
		await close(agent, {kind: 'homeScreen'}).expect(200);

		await agent.delete(`/bank-connections/${bankConnectionId}`).send({confirmation: 'DELETE'}).expect(204);

		expect(await closedOf(agent)).toEqual([{kind: 'homeScreen', closedAt: FIRST.toISOString()}]);
	});

	const bankConnectionId = randomUUID();
	it.each<[string, object, string]>([
		['an unknown kind', {kind: 'example'}, 'kind'],
		['a status outside the two', {kind: 'bankAccess', bankConnectionId, status: 'Example', until: null}, 'status'],
		[
			'a time that is none',
			{kind: 'syncFailing', bankConnectionId, lastSuccessfulSyncAt: 'today'},
			'lastSuccessfulSyncAt',
		],
		['a day that does not exist', {kind: 'waiting', last: '2027-02-30'}, 'last'],
		['a missing bank', {kind: 'syncFailing', lastSuccessfulSyncAt: null}, 'bankConnectionId'],
	])('refuses %s and keeps nothing', async (_case, task, field) => {
		const {agent} = await createOwner();
		expectInvalidField(await close(agent, task).expect(400), field);
		expect(await closedOf(agent)).toEqual([]);
	});

	it('refuses a field the task does not have and keeps nothing', async () => {
		const {agent} = await createOwner();
		await close(agent, {kind: 'homeScreen', note: 'Example note'}).expect(400);
		expect(await closedOf(agent)).toEqual([]);
	});
});
