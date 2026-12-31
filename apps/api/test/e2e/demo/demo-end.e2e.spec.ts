import type {OperatorStats} from '@wisp/contracts';
import Redis from 'ioredis';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {rawQuery} from '@core/database/raw-query';
import {REDIS} from '@core/redis/redis.constants';
import {AccountTally} from '@modules/account/account-tally.entity';
import {Account} from '@modules/account/account.entity';
import {SignUpDay} from '@modules/auth/sign-up/sign-up-day.entity';

import {getApp} from '../../setup/e2e.setup';
import {DELETE_UNUSED_DEMOS, closeDemo, demoIds, openDemo, removeDemos, startDemo} from '../../utils/demo-utils';
import {runJob} from '../../utils/job-utils';
import {signedInOperator} from '../../utils/operator-utils';
import {LIST} from '../../utils/report-utils';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';
import {type TestClock, stopClockAt} from '../../utils/test-clock';
import {PUSH_KEYS} from '../security/cross-account-routes';

const START = '2027-05-19T12:00:00.000Z';
const SECOND = 1 / 60;

describe('The end of a demo', () => {
	jest.setTimeout(60_000);

	let dataSource: DataSource;
	let clock: TestClock;

	beforeAll(() => {
		dataSource = getApp().get(DataSource);
	});

	beforeEach(async () => {
		clock = stopClockAt(START);
		await openDemo();
	});

	afterEach(async () => {
		jest.restoreAllMocks();
		await removeDemos();
		await closeDemo();
	});

	async function everyTable(): Promise<() => Promise<Record<string, unknown>>> {
		const {rows: tables} = await rawQuery<{name: string}>(
			dataSource.manager,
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
		clock.pass(50 * SECOND);
		await changeEverything(left);
		expect(await fingerprint()).not.toEqual(before);
		expect(await keysNaming(leftId)).not.toEqual([]);

		clock.pass(60 - SECOND);
		await runJob(DELETE_UNUSED_DEMOS);
		expect((await demoIds()).sort()).toEqual([usedId, leftId].sort());

		await used.get('/accounts/me').expect(200);
		clock.pass(1 + SECOND);
		await runJob(DELETE_UNUSED_DEMOS);
		expect(await demoIds()).toEqual([usedId]);
		await left.get('/accounts/me').expect(401);
		await used.get('/accounts/me').expect(200);
		expect(await keysNaming(leftId)).toEqual([]);

		await dataSource
			.getRepository(Account)
			.update({id: usedId}, {...KEEP_UPDATED_AT, demoLastUsedAt: new Date(START)});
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
			const signUps = await dataSource.getRepository(SignUpDay).find({order: {day: 'ASC'}});
			const tallies = await dataSource.getRepository(AccountTally).find({order: {id: 'ASC'}});
			return {stats, banks, signUps, tallies};
		};
		const before = await counts();
		const {agent} = await startDemo();
		await changeEverything(agent);
		expect(await counts()).toEqual(before);

		clock.pass(61);
		await runJob(DELETE_UNUSED_DEMOS);
		expect(await demoIds()).toEqual([]);
		expect(await counts()).toEqual({...before, stats: {...before.stats, asOf: expect.any(String)}});
	});
});
