import {INestApplication} from '@nestjs/common';
import {Server} from 'node:net';
import request from 'supertest';
import {DataSource} from 'typeorm';

import {supportedTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';

import {getApp, loginAgent, webOrigin} from '../../setup/e2e.setup';
import {createAccountCredentials, expectValidationMessage} from '../../utils/auth-utils';
import {createOwner} from '../../utils/owner';

describe('Account controller - /me', () => {
	let httpServer: Server;
	let app: INestApplication;

	beforeAll(async () => {
		app = getApp();
		httpServer = app.getHttpServer();
	});

	describe('GET /accounts/me', () => {
		it('should return the current VERIFIED authenticated account', async () => {
			const {agent, credentials} = await createOwner({signup: {timeZone: 'Europe/Lisbon'}});
			const response = await agent.get('/accounts/me').expect(200);

			const account: Account = response.body;
			expect(account).toBeDefined();
			expect(account.id).toBeDefined();
			expect(account.email).toEqual(credentials.email);
			expect(account.isEmailVerified).toBe(true);
			expect(account.timeZone).toBe('Europe/Lisbon');
			expect(account.bankSyncEnabled).toBe(true);
			expect(account.createdAt).toBeDefined();
			expect(account.password).toBeUndefined();
		});

		it('should return the current UNVERIFIED authenticated account', async () => {
			const credentials = createAccountCredentials();
			await request(httpServer).post('/auth/signup').set('Origin', webOrigin()).send(credentials).expect(204);
			const agent = await loginAgent(httpServer, credentials.email, credentials.password);

			const response = await agent.get('/accounts/me').expect(200);

			const account: Account = response.body;
			expect(account).toBeDefined();
			expect(account.id).toBeDefined();
			expect(account.email).toEqual(credentials.email);
			expect(account.isEmailVerified).toBe(false);
			expect(account.createdAt).toBeDefined();
			expect(account.password).toBeUndefined();
		});
	});

	describe('PATCH /accounts/me', () => {
		it('ignores a sent name, and answers an empty one even while another is stored', async () => {
			const {id, agent, credentials} = await createOwner();
			const storeName = 'UPDATE "accounts" SET "name" = $1 WHERE "id" = $2';
			await app.get(DataSource).query(storeName, ['Example Name', id]);

			const {body: before} = await agent.get('/accounts/me').expect(200);
			const {body: nameAlone} = await agent.patch('/accounts/me').send({name: 'Another Name'}).expect(200);
			const {body: withDay} = await agent
				.patch('/accounts/me')
				.send({name: 'Another Name', monthStartDay: 25})
				.expect(200);

			expect(before).toMatchObject({name: '', email: credentials.email, monthStartDay: 1});
			expect(nameAlone).toEqual(before);
			expect(withDay).toEqual({...before, monthStartDay: 25, updatedAt: expect.any(String)});
			expect(await app.get(DataSource).query('SELECT "name" FROM "accounts" WHERE "id" = $1', [id])).toEqual([
				{name: 'Example Name'},
			]);
		});

		it('should strip disallowed fields and update the rest', async () => {
			const {agent, credentials} = await createOwner();
			await agent
				.patch('/accounts/me')
				.send({monthStartDay: 25, email: 'takeover@example.test', isEmailVerified: false})
				.expect(200)
				.expect((res) => {
					expect(res.body.monthStartDay).toBe(25);
					expect(res.body.email).toEqual(credentials.email);
					expect(res.body.isEmailVerified).toBe(true);
				});
		});

		it('should update the time zone alone, keeping the month start day', async () => {
			const owner = await createOwner();
			await owner.agent.patch('/accounts/me').send({monthStartDay: 25}).expect(200);

			const {body: updated} = await owner.agent
				.patch('/accounts/me')
				.send({timeZone: 'Europe/Helsinki'})
				.expect(200);
			expect(updated).toMatchObject({monthStartDay: 25, timeZone: 'Europe/Helsinki'});

			await owner.agent.patch('/accounts/me').send({timeZone: 'europe/lisbon'}).expect(200);
			const {body: read} = await owner.agent.get('/accounts/me').expect(200);
			expect(read).toMatchObject({monthStartDay: 25, timeZone: 'Europe/Lisbon'});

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
			const owner = await createOwner({signup: {timeZone: 'Europe/Lisbon'}});

			const response = await owner.agent.patch('/accounts/me').send(body).expect(400);
			expectValidationMessage(response, message);
			expect((await owner.agent.get('/accounts/me').expect(200)).body.timeZone).toBe('Europe/Lisbon');
		});

		it('should update the month start day alone, keeping the time zone', async () => {
			const owner = await createOwner({signup: {timeZone: 'Europe/Lisbon'}});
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
				const owner = await createOwner();
				await owner.agent.patch('/accounts/me').send({monthStartDay: 25}).expect(200);

				const response = await owner.agent.patch('/accounts/me').send({monthStartDay}).expect(400);
				expectValidationMessage(response, message);
				expect((await owner.agent.get('/accounts/me').expect(200)).body.monthStartDay).toBe(25);
			},
		);
	});
});
