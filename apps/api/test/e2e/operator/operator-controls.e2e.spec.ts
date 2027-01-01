import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {AUTH_ERROR_MESSAGES} from '@wisp/contracts';
import type {OperatorChanges, OperatorStats} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {getApp, webOrigin} from '../../setup/e2e.setup';
import {clearSignUpCounts, expectInvalidField} from '../../utils/auth-utils';
import {signedInOperator} from '../../utils/operator-utils';
import {createAccountCredentials, createOwner} from '../../utils/owner';

const UNCHANGED = {supportBanner: '', signUpDailyLimit: 100, demoOpen: false, demoLimit: 2000, demosAlive: 0};

describe('Operator controls', () => {
	let app: INestApplication;
	let httpServer: Server;
	let accounts: Repository<Account>;
	let operator: TestAgent;
	let operatorEmail: string;

	beforeAll(() => {
		app = getApp();
		httpServer = app.getHttpServer();
		accounts = app.get(getRepositoryToken(Account));
	});

	beforeEach(async () => {
		const signedIn = await signedInOperator(app);
		operator = signedIn.agent;
		operatorEmail = signedIn.credentials.email;
		await clearSignUpCounts();
	});

	afterEach(async () => {
		await operator
			.patch('/operator/settings')
			.send({supportBanner: '', signUpDailyLimit: 100, demoOpen: false, demoLimit: 2000})
			.expect(200);
	});

	function signUp() {
		return request(httpServer).post('/auth/signup').set('Origin', webOrigin()).send(createAccountCredentials());
	}

	async function latestChanges(count: number) {
		const {body} = await operator.get('/operator/changes').expect(200);
		return (body as OperatorChanges).changes.slice(0, count);
	}

	it('refuses every control to an account that is not the operator, and to an operator without two-factor authentication', async () => {
		const {id, agent} = await createOwner();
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
		await operator.get('/operator/settings').expect(200, UNCHANGED);
		const text = 'Imports are slow today. Your data is safe.';
		const before = Date.now();

		await operator
			.patch('/operator/settings')
			.send({supportBanner: `  ${text}\n`})
			.expect(200, {
				...UNCHANGED,
				supportBanner: text,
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

	it.each([
		['a banner over 500 characters', {supportBanner: 'x'.repeat(501)}, 'supportBanner'],
		['a negative daily limit', {signUpDailyLimit: -1}, 'signUpDailyLimit'],
		['a daily limit that is not whole', {signUpDailyLimit: 2.5}, 'signUpDailyLimit'],
		['a daily limit of null', {signUpDailyLimit: null}, 'signUpDailyLimit'],
		['a negative number of demos', {demoLimit: -1}, 'demoLimit'],
		['a demo switch that is neither on nor off', {demoOpen: 'yes'}, 'demoOpen'],
	])('refuses %s, changing nothing', async (_, body, field) => {
		expectInvalidField(await operator.patch('/operator/settings').send(body).expect(400), field);
		await operator.get('/operator/settings').expect(200, UNCHANGED);
	});

	it('pauses sign-up with the pause message once the daily limit is reached, closes it at once with 0, and logs each change', async () => {
		await operator.patch('/operator/settings').send({signUpDailyLimit: 1}).expect(200);
		await signUp().expect(204);
		const paused = await signUp().expect(503);
		expect(paused.body).toMatchObject({code: 'sign_up_paused', message: AUTH_ERROR_MESSAGES.sign_up_paused});

		await operator.patch('/operator/settings').send({signUpDailyLimit: 100}).expect(200);
		await signUp().expect(204);

		await operator.patch('/operator/settings').send({signUpDailyLimit: 0}).expect(200);
		expect((await signUp().expect(503)).body).toMatchObject({
			code: 'sign_up_paused',
			message: AUTH_ERROR_MESSAGES.sign_up_paused,
		});

		await operator.patch('/operator/settings').send({signUpDailyLimit: 100}).expect(200);
		expect((await latestChanges(4)).map(({control, value}) => ({control, value}))).toEqual([
			{control: 'sign_up_daily_limit', value: '100'},
			{control: 'sign_up_daily_limit', value: '0'},
			{control: 'sign_up_daily_limit', value: '100'},
			{control: 'sign_up_daily_limit', value: '1'},
		]);
	});

	it('opens and closes the demo and sets how many may exist at once, logging each change', async () => {
		await operator
			.patch('/operator/settings')
			.send({demoOpen: true, demoLimit: 1500})
			.expect(200, {...UNCHANGED, demoOpen: true, demoLimit: 1500});
		await operator.patch('/operator/settings').send({demoOpen: false}).expect(200);

		expect((await latestChanges(3)).map(({control, value}) => ({control, value}))).toEqual(
			expect.arrayContaining([
				{control: 'demo_open', value: 'closed'},
				{control: 'demo_open', value: 'open'},
				{control: 'demo_limit', value: '1500'},
			]),
		);
	});

	it('marks the account with an email as not counted and counted again, saying only whether the email matched', async () => {
		const ref = `not-counted-${randomUUID().slice(0, 8)}`;
		const {credentials} = await createOwner({signup: {ref}});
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
