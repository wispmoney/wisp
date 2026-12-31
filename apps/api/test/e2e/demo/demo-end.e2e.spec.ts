import type {OperatorStats} from '@wisp/contracts';
import Redis from 'ioredis';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {Clock} from '@core/time/clock';

import {getApp} from '../../setup/e2e.setup';
import {DELETE_UNUSED_DEMOS, closeDemo, demoIds, openDemo, removeDemos, startDemo} from '../../utils/demo-utils';
import {runJob} from '../../utils/job-utils';
import {signedInOperator} from '../../utils/operator-utils';
import {LIST} from '../../utils/report-utils';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';
import {PUSH_KEYS} from '../security/cross-account-routes';

const MINUTE_MS = 60_000;

describe('The end of a demo', () => {
	jest.setTimeout(60_000);

	let dataSource: DataSource;
	let now: Date;

	beforeAll(() => {
		dataSource = getApp().get(DataSource);
	});

	beforeEach(async () => {
		now = new Date('2027-05-19T12:00:00.000Z');
		jest.spyOn(getApp().get(Clock), 'now').mockImplementation(() => now);
		await openDemo();
	});

	afterEach(async () => {
		jest.restoreAllMocks();
		await removeDemos();
		await closeDemo();
	});

	const pass = (minutes: number) => (now = new Date(now.getTime() + minutes * MINUTE_MS));

	async function everyTable(): Promise<() => Promise<Record<string, unknown>>> {
		const tables: {name: string}[] = await dataSource.query(
			`SELECT table_name AS name FROM information_schema.tables
			WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`,
		);
		return fingerprinterOverPreMigrationColumns(
			dataSource,
			tables.map(({name}) => name),
			[],
		);
	}

	async function keysNaming(accountId: string): Promise<string[]> {
		const redis = getApp().get<Redis>(REDIS);
		const naming: string[] = [];
		for (const key of await redis.keys('*')) {
			const value = (await redis.type(key)) === 'string' ? await redis.get(key) : null;
			if (key.includes(accountId) || value?.includes(accountId)) naming.push(key);
		}
		return naming;
	}

	async function changeEverything(agent: TestAgent): Promise<void> {
		const {transactions} = (await agent.get(LIST).query({asOf: '2027-05-19'}).expect(200)).body;
		const [{id: rowId}] = transactions;
		const {body: tag} = await agent.post('/tags').send({name: 'Example demo tag'}).expect(201);
		await agent
			.put(`/bank-transactions/${rowId}/tags`)
			.send({tagIds: [tag.id]})
			.expect(200);
		await agent.patch(`/bank-transactions/${rowId}/category`).send({category: 'SHOPPING'}).expect(200);
		await agent
			.put('/notifications/subscriptions')
			.send({endpoint: 'https://fcm.googleapis.com/fcm/send/example-demo', keys: PUSH_KEYS})
			.expect(204);
		await agent.patch('/accounts/me').send({monthStartDay: 25}).expect(200);
	}

	it('deletes a demo an hour after its last use, leaving every table as it was before, while one still in use stays', async () => {
		const {agent: used, id: usedId} = await startDemo();
		const fingerprint = await everyTable();
		const before = await fingerprint();

		const {agent: left, id: leftId} = await startDemo();
		await changeEverything(left);
		expect(await fingerprint()).not.toEqual(before);
		expect(await keysNaming(leftId)).not.toEqual([]);

		pass(59);
		await runJob(DELETE_UNUSED_DEMOS);
		expect((await demoIds()).sort()).toEqual([usedId, leftId].sort());

		await used.get('/accounts/me').expect(200);
		pass(1);
		await runJob(DELETE_UNUSED_DEMOS);
		expect(await demoIds()).toEqual([usedId]);
		await left.get('/accounts/me').expect(401);
		await used.get('/accounts/me').expect(200);
		expect(await keysNaming(leftId)).toEqual([]);

		await dataSource.query(`UPDATE accounts SET "demoLastUsedAt" = $1 WHERE id = $2`, [
			new Date('2027-05-19T12:00:00.000Z'),
			usedId,
		]);
		expect(await fingerprint()).toEqual(before);
	});

	it('lets a visitor delete their demo without a password', async () => {
		const {agent} = await startDemo();
		await agent.delete('/accounts/me').send({}).expect(204);
		await agent.get('/accounts/me').expect(401);
		expect(await demoIds()).toEqual([]);
	});

	it('leaves demos out of every count of accounts and the day’s sign-ups, before and after their end', async () => {
		const {agent: operator} = await signedInOperator(getApp());
		const counts = async () => {
			const stats = (await operator.get('/operator/stats').expect(200)).body as OperatorStats;
			const banks = (await operator.get('/operator/banks').expect(200)).body as object;
			const signUps: unknown[] = await dataSource.query('SELECT * FROM sign_up_days ORDER BY day');
			const tallies: unknown[] = await dataSource.query('SELECT * FROM account_tallies ORDER BY id');
			return {stats, banks, signUps, tallies};
		};
		const before = await counts();
		const {agent} = await startDemo();
		await changeEverything(agent);
		expect(await counts()).toEqual(before);

		pass(60);
		await runJob(DELETE_UNUSED_DEMOS);
		expect(await demoIds()).toEqual([]);
		expect(await counts()).toEqual({...before, stats: {...before.stats, asOf: expect.any(String)}});
	});
});
