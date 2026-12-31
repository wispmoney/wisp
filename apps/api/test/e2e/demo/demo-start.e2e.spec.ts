import type {Account as AccountResponse, ScopedBankTransactionsResponse} from '@wisp/contracts';
import Redis from 'ioredis';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';

import {REDIS} from '@core/redis/redis.constants';
import {Clock} from '@core/time/clock';

import {getApp, getSessionCookie, webOrigin} from '../../setup/e2e.setup';
import {closeDemo, demoIds, openDemo, removeDemos, startDemo, visitor} from '../../utils/demo-utils';
import {createOwner} from '../../utils/owner';
import {sessionKeyPrefix} from '../../utils/redis-hold';
import {LIST, reportReader} from '../../utils/report-utils';

const TODAY = '2027-05-19';

describe('Starting a demo', () => {
	beforeEach(async () => {
		jest.spyOn(getApp().get(Clock), 'now').mockReturnValue(new Date(`${TODAY}T12:00:00.000Z`));
		await openDemo();
	});

	afterEach(async () => {
		jest.restoreAllMocks();
		await removeDemos();
		await closeDemo();
	});

	const newestRows = async (agent: TestAgent, asOf = TODAY) =>
		(
			await reportReader(agent).get<ScopedBankTransactionsResponse>(LIST, {
				asOf,
				pagination: {pageIndex: 0, pageSize: 5},
			})
		).transactions;

	it('gives a visitor without sign-up a filled account ending today, past its first setup, whose edits no other demo sees', async () => {
		const [{agent: first}, {agent: second}] = [await startDemo(), await startDemo()];

		const me = (await first.get('/accounts/me').expect(200)).body as AccountResponse;
		expect(me).toMatchObject({isDemo: true, email: null, setupDoneAt: expect.any(String)});
		const [row] = await newestRows(first);
		expect(row.date).toBe(TODAY);

		await first.patch(`/bank-transactions/${row.id}/note`).send({note: 'Only in this demo'}).expect(200);
		expect((await newestRows(first)).map(({note}) => note)).toContain('Only in this demo');
		expect((await newestRows(second)).map(({note}) => note)).not.toContain('Only in this demo');
		await second.patch(`/bank-transactions/${row.id}/note`).send({note: 'Not mine'}).expect(404);
		expect((await first.get('/accounts/me').expect(200)).body.setupDoneAt).toBe(me.setupDoneAt);
	});

	it.each([
		['Pacific/Auckland', '2027-05-20'],
		['Not/A_Zone', TODAY],
	])('ends the data on the visitor’s own day, with the time zone %s', async (timeZone, lastDay) => {
		jest.spyOn(getApp().get(Clock), 'now').mockReturnValue(new Date(`${TODAY}T13:00:00.000Z`));
		const {agent} = await startDemo({timeZone});
		expect((await newestRows(agent, lastDay))[0].date).toBe(lastDay);
	});

	it('keeps the login until the browser closes, and stores it with an end', async () => {
		const agent = visitor();
		const cookie = getSessionCookie(await agent.post('/demo').send({}).expect(200, {outcome: 'started'}));
		expect(cookie).toBeDefined();
		expect(cookie).not.toMatch(/expires|max-age/i);

		const redis = getApp().get<Redis>(REDIS);
		const sessionId = decodeURIComponent(cookie!).match(/s:([^.]+)/)![1];
		const secondsLeft = () => redis.ttl(`${sessionKeyPrefix()}${sessionId}`);
		expect(await secondsLeft()).toBeGreaterThan(3600);
		await agent.get('/accounts/me').expect(200);
		expect(await secondsLeft()).toBeGreaterThan(3600);
	});

	it('starts only from a request the web app sends', async () => {
		const server = getApp().getHttpServer();
		await request(server).get('/demo').set('Origin', webOrigin()).expect(404);
		await request(server).post('/demo').send({}).expect(403);
		await request(server).post('/demo').set('Origin', webOrigin()).type('form').send({}).expect(415);
		expect(await demoIds()).toEqual([]);
	});

	it('leaves a logged-in person where they are until the request says they agreed', async () => {
		const owner = await createOwner();
		const signedInAs = async () => (await owner.agent.get('/accounts/me').expect(200)).body as AccountResponse;

		await owner.agent.post('/demo').send({}).expect(200, {outcome: 'logged_in'});
		expect((await signedInAs()).id).toBe(owner.id);
		expect(await demoIds()).toEqual([]);

		await owner.agent.post('/demo').send({leavesAccount: true}).expect(200, {outcome: 'started'});
		const demo = await signedInAs();
		expect(demo).toMatchObject({isDemo: true});
		await owner.agent.post('/demo').send({}).expect(200, {outcome: 'logged_in'});
		expect((await signedInAs()).id).toBe(demo.id);
	});
});
