import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {OperatorChanges, OperatorStats} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource, Repository} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {Account} from '@modules/account/account.entity';
import {SIGN_UP_PAUSED} from '@modules/auth/api/constants/api-messages.constants';
import {SIGN_UP_IP_KEY_PREFIX} from '@modules/auth/sign-up/sign-up-limits.service';

import {getApp, webOrigin} from '../../setup/e2e.setup';
import {createAccountCredentials, createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {signedInOperator} from '../../utils/operator-utils';

describe('Operator controls', () => {
	jest.setTimeout(60_000);

	let app: INestApplication;
	let httpServer: Server;
	let dataSource: DataSource;
	let accounts: Repository<Account>;
	let operator: TestAgent;
	let operatorEmail: string;

	beforeAll(async () => {
		app = getApp();
		httpServer = app.getHttpServer();
		dataSource = app.get(DataSource);
		accounts = app.get(getRepositoryToken(Account));
		const signedIn = await signedInOperator(app);
		operator = signedIn.agent;
		operatorEmail = signedIn.credentials.email;
	});

	beforeEach(async () => {
		// Earlier spec files in this run signed up from the same address under the test stack's high limits.
		const redis = app.get(REDIS);
		const keys = await redis.keys(`${SIGN_UP_IP_KEY_PREFIX}*`);
		if (keys.length > 0) await redis.del(...keys);
		await dataSource.query('DELETE FROM sign_up_days');
	});

	afterAll(async () => {
		await operator.patch('/operator/settings').send({supportBanner: '', signUpDailyLimit: 100}).expect(200);
	});

	function signUp() {
		return request(httpServer).post('/auth/signup').set('Origin', webOrigin()).send(createAccountCredentials());
	}

	async function latestChanges(count: number) {
		const {body} = await operator.get('/operator/changes').expect(200);
		return (body as OperatorChanges).changes.slice(0, count);
	}

	it('refuses every control to an account that is not the operator, and to an operator without two-factor authentication', async () => {
		const {id, agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		const calls = [
			() => agent.get('/operator/settings'),
			() => agent.patch('/operator/settings').send({supportBanner: 'Example takeover'}),
			() => agent.put('/operator/not-counted').send({email: operatorEmail, notCounted: false}),
			() => agent.get('/operator/changes'),
		];
		for (const call of calls) expect((await call().expect(403)).body.code).toBe('not_operator');

		await accounts.update({id}, {isOperator: true});
		for (const call of calls) expect((await call().expect(403)).body.code).toBe('operator_two_factor_off');

		await request(httpServer).get('/support-banner').expect(200, {text: null});
		expect(await accounts.findOneByOrFail({email: operatorEmail})).toMatchObject({notCounted: true});
	});

	it('sets the banner every owner sees on Help, clears it with an empty text, and logs each change', async () => {
		await operator.get('/operator/settings').expect(200, {supportBanner: '', signUpDailyLimit: 100});
		const text = 'Imports are slow today. Your data is safe.';
		const before = Date.now();

		await operator
			.patch('/operator/settings')
			.send({supportBanner: `  ${text}\n`})
			.expect(200, {
				supportBanner: text,
				signUpDailyLimit: 100,
			});
		await request(httpServer).get('/support-banner').expect(200, {text});

		await operator.patch('/operator/settings').send({supportBanner: ''}).expect(200);
		await request(httpServer).get('/support-banner').expect(200, {text: null});

		const changes = await latestChanges(2);
		expect(changes).toEqual([
			{control: 'support_banner', value: '', operator: operatorEmail, at: expect.any(String)},
			{control: 'support_banner', value: text, operator: operatorEmail, at: expect.any(String)},
		]);
		for (const change of changes) expect(Date.parse(change.at)).toBeGreaterThanOrEqual(before - 1000);
	});

	it('refuses a banner over 500 characters and a daily limit that is not a whole number from 0, changing nothing', async () => {
		await operator
			.patch('/operator/settings')
			.send({supportBanner: 'x'.repeat(501)})
			.expect(400);
		await operator.patch('/operator/settings').send({signUpDailyLimit: -1}).expect(400);
		await operator.patch('/operator/settings').send({signUpDailyLimit: 2.5}).expect(400);
		await operator.get('/operator/settings').expect(200, {supportBanner: '', signUpDailyLimit: 100});
	});

	it('pauses sign-up with the pause message once the daily limit is reached, closes it at once with 0, and logs each change', async () => {
		await operator.patch('/operator/settings').send({signUpDailyLimit: 1}).expect(200);
		await signUp().expect(202);
		const paused = await signUp().expect(503);
		expect(paused.body).toMatchObject({code: 'sign_up_paused', message: SIGN_UP_PAUSED});

		await operator.patch('/operator/settings').send({signUpDailyLimit: 100}).expect(200);
		await signUp().expect(202);

		await operator.patch('/operator/settings').send({signUpDailyLimit: 0}).expect(200);
		expect((await signUp().expect(503)).body).toMatchObject({code: 'sign_up_paused', message: SIGN_UP_PAUSED});

		await operator.patch('/operator/settings').send({signUpDailyLimit: 100}).expect(200);
		expect((await latestChanges(4)).map(({control, value}) => ({control, value}))).toEqual([
			{control: 'sign_up_daily_limit', value: '100'},
			{control: 'sign_up_daily_limit', value: '0'},
			{control: 'sign_up_daily_limit', value: '100'},
			{control: 'sign_up_daily_limit', value: '1'},
		]);
	});

	it('marks the account with an email as not counted and counted again, saying only whether the email matched', async () => {
		const ref = `not-counted-${randomUUID().slice(0, 8)}`;
		const {credentials} = await createVerifiedAccount(httpServer, MAILPIT_API_URL, {ref});
		const sourceCounts = async () => {
			const {body} = await operator.get('/operator/stats').expect(200);
			return (body as OperatorStats).sources.find(({source}) => source === ref);
		};
		expect(await sourceCounts()).toMatchObject({signUps: 1});

		const set = await operator
			.put('/operator/not-counted')
			.send({email: credentials.email.toUpperCase(), notCounted: true})
			.expect(200);
		expect(set.body).toEqual({matched: true});
		expect(await sourceCounts()).toBeUndefined();

		await operator.put('/operator/not-counted').send({email: credentials.email, notCounted: false}).expect(200, {
			matched: true,
		});
		expect(await sourceCounts()).toMatchObject({signUps: 1});

		await operator
			.put('/operator/not-counted')
			.send({email: `nobody-${randomUUID()}@example.com`, notCounted: true})
			.expect(200, {matched: false});

		expect(await latestChanges(2)).toEqual([
			{control: 'not_counted', value: 'cleared', operator: operatorEmail, at: expect.any(String)},
			{control: 'not_counted', value: 'set', operator: operatorEmail, at: expect.any(String)},
		]);
	});
});
