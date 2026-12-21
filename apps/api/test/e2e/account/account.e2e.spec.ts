import {INestApplication} from '@nestjs/common';
import type {AccountUpdateRequest} from '@wisp/contracts';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {supportedTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';

import {
	UNVERIFIED_ACCOUNT_EMAIL,
	UNVERIFIED_ACCOUNT_PASSWORD,
	VERIFIED_ACCOUNT_EMAIL,
	VERIFIED_ACCOUNT_PASSWORD,
} from '../../../scripts/seed-data/seed.constants';
import {getApp, loginAgent} from '../../setup/e2e.setup';
import {createVerifiedAccount, expectValidationMessage, uniqueName} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';

describe('Account controller - /me', () => {
	let httpServer: Server;
	let app: INestApplication;

	beforeAll(async () => {
		app = getApp();
		httpServer = app.getHttpServer();
	});

	describe('GET /accounts/me', () => {
		it('should return the current VERIFIED authenticated account', async () => {
			const agent = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);

			const response = await agent.get('/accounts/me').expect(200);

			const account: Account = response.body;
			expect(account).toBeDefined();
			expect(account.id).toBeDefined();
			expect(account.email).toEqual(VERIFIED_ACCOUNT_EMAIL);
			expect(account.name).toEqual('Verified Account');
			expect(account.isEmailVerified).toBe(true);
			expect(account.timeZone).toBe('Europe/Amsterdam');
			expect(account.bankSyncEnabled).toBe(true);
			expect(account.createdAt).toBeDefined();
			expect(account.password).toBeUndefined();
		});

		it('should return the current UNVERIFIED authenticated account', async () => {
			const agent = await loginAgent(httpServer, UNVERIFIED_ACCOUNT_EMAIL, UNVERIFIED_ACCOUNT_PASSWORD);

			const response = await agent.get('/accounts/me').expect(200);

			const account: Account = response.body;
			expect(account).toBeDefined();
			expect(account.id).toBeDefined();
			expect(account.email).toEqual(UNVERIFIED_ACCOUNT_EMAIL);
			expect(account.name).toEqual('Unverified Account');
			expect(account.isEmailVerified).toBe(false);
			expect(account.createdAt).toBeDefined();
			expect(account.password).toBeUndefined();
		});
	});

	describe('PATCH /accounts/me', () => {
		let verifiedAgent: TestAgent;

		beforeAll(async () => {
			verifiedAgent = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
		});

		it('should update the name for an authenticated VERIFIED account', async () => {
			const newName = uniqueName();
			const updateDto: AccountUpdateRequest = {name: newName};

			const patchResponse = await verifiedAgent.patch('/accounts/me').send(updateDto).expect(200);

			const updatedAccount: Account = patchResponse.body;
			expect(updatedAccount).toBeDefined();
			expect(updatedAccount.name).toEqual(newName);
			expect(updatedAccount.email).toEqual(VERIFIED_ACCOUNT_EMAIL);
			expect(updatedAccount.isEmailVerified).toBe(true);
			expect(updatedAccount.password).toBeUndefined();

			const getResponse = await verifiedAgent.get('/accounts/me').expect(200);
			expect(getResponse.body.name).toEqual(newName);
		});

		it('should strip disallowed fields and update the name for an authenticated VERIFIED account', async () => {
			await verifiedAgent
				.patch('/accounts/me')
				.send({name: 'Valid name Again', email: 'takeover@example.test', isEmailVerified: false})
				.expect(200)
				.expect((res) => {
					expect(res.body.name).toEqual('Valid name Again');
					expect(res.body.email).toEqual(VERIFIED_ACCOUNT_EMAIL);
					expect(res.body.isEmailVerified).toBe(true);
				});
		});

		it('should update the time zone alone, keeping the name', async () => {
			const owner = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
			await owner.agent.patch('/accounts/me').send({name: 'Example Name'}).expect(200);

			const {body: updated} = await owner.agent
				.patch('/accounts/me')
				.send({timeZone: 'Europe/Helsinki'})
				.expect(200);
			expect(updated).toMatchObject({name: 'Example Name', timeZone: 'Europe/Helsinki'});

			await owner.agent.patch('/accounts/me').send({timeZone: 'europe/lisbon'}).expect(200);
			const {body: read} = await owner.agent.get('/accounts/me').expect(200);
			expect(read).toMatchObject({name: 'Example Name', timeZone: 'Europe/Lisbon'});

			const {body: savedAsOldName} = await owner.agent
				.patch('/accounts/me')
				.send({timeZone: 'Asia/Calcutta'})
				.expect(200);
			expect(savedAsOldName).toMatchObject({timeZone: 'Asia/Kolkata'});
		});

		it('normalizes every time zone Node.js knows to a name Postgres recognises', async () => {
			const normalized = [...Intl.supportedValuesOf('timeZone'), 'UTC'].map((timeZone) =>
				supportedTimeZone(timeZone),
			);

			const unknownToPostgres = await app
				.get(DataSource)
				.query('SELECT unnest($1::text[]) AS name EXCEPT SELECT name FROM pg_timezone_names', [normalized]);
			expect(unknownToPostgres).toEqual([]);
		});

		it.each([
			[
				'the time zone is unknown',
				{timeZone: 'Mars/Olympus_Mons'},
				/timeZone: Must be a supported IANA time zone/,
			],
			['the time zone is empty', {timeZone: ''}, /timeZone: Must be a supported IANA time zone/],
			['the time zone is null', {timeZone: null}, /timeZone: Invalid input: expected string/],
			['the time zone is not a string', {timeZone: 12345}, /timeZone: Invalid input: expected string/],
		])('should return 400 Bad Request and keep the time zone if %s', async (_case, body, message) => {
			const owner = await createVerifiedAccount(httpServer, MAILPIT_API_URL, {timeZone: 'Europe/Lisbon'});

			const response = await owner.agent.patch('/accounts/me').send(body).expect(400);
			expectValidationMessage(response, message);
			expect((await owner.agent.get('/accounts/me').expect(200)).body.timeZone).toBe('Europe/Lisbon');
		});

		it('should update the month start day alone, keeping the time zone', async () => {
			const owner = await createVerifiedAccount(httpServer, MAILPIT_API_URL, {timeZone: 'Europe/Lisbon'});
			expect((await owner.agent.get('/accounts/me').expect(200)).body.monthStartDay).toBe(1);

			const {body: updated} = await owner.agent.patch('/accounts/me').send({monthStartDay: 31}).expect(200);
			expect(updated).toMatchObject({monthStartDay: 31, timeZone: 'Europe/Lisbon'});
			expect((await owner.agent.get('/accounts/me').expect(200)).body.monthStartDay).toBe(31);
		});

		it.each([
			['is 0', 0, /monthStartDay: Too small: expected number to be >=1/],
			['is 32', 32, /monthStartDay: Too big: expected number to be <=31/],
			['is not whole', 1.5, /monthStartDay: Invalid input: expected (int|number)/],
			['is text', '5', /monthStartDay: Invalid input: expected (int|number)/],
			['is null', null, /monthStartDay: Invalid input: expected (int|number)/],
		])(
			'should return 400 Bad Request and keep the month start day if it %s',
			async (_case, monthStartDay, message) => {
				const owner = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
				await owner.agent.patch('/accounts/me').send({monthStartDay: 25}).expect(200);

				const response = await owner.agent.patch('/accounts/me').send({monthStartDay}).expect(400);
				expectValidationMessage(response, message);
				expect((await owner.agent.get('/accounts/me').expect(200)).body.monthStartDay).toBe(25);
			},
		);

		it.each([
			['name is null', {name: null}, /name: Invalid input: expected string/],
			['name is empty', {name: ''}, /name: Must contain 1 to 100 characters/],
			['name is too long', {name: 'a'.repeat(101)}, /name: Must contain 1 to 100 characters/],
			['name is not a string', {name: 12345}, /name: Invalid input: expected string/],
		])('should return 400 Bad Request if %s', async (_case, body, message) => {
			const response = await verifiedAgent.patch('/accounts/me').send(body).expect(400);
			expectValidationMessage(response, message);
		});
	});
});
