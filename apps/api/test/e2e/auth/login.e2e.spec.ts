import {AUTH_ERROR_MESSAGES, TOO_MANY_REQUESTS_CODE, type TooManyRequestsError} from '@wisp/contracts';
import Redis from 'ioredis';
import {Server} from 'node:net';
import request from 'supertest';
import {DataSource} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';
import {LogInTriesService} from '@modules/auth/services/log-in-tries.service';

import {
	VERIFIED_ACCOUNT_EMAIL,
	VERIFIED_ACCOUNT_NAME,
	VERIFIED_ACCOUNT_PASSWORD,
} from '../../../scripts/seed-data/seed.constants';
import {getApp, getSessionCookie, loginAgent, webOrigin, withRequestLimitsE2e} from '../../setup/e2e.setup';
import {uniqueEmail, uniquePassword} from '../../utils/auth-utils';
import {readForwardedAddressesE2e, sentFrom} from '../../utils/client-address';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {createOwner} from '../../utils/owner';
import {failRedisWrites} from '../../utils/redis-hold';
import {authenticatorCode, enableTwoFactor} from '../../utils/two-factor-utils';

const TRIES_PER_QUARTER = 10;
const TRIES_PER_DAY = 50;
const MINUTE_MS = 60_000;

describe('AuthController - Login', () => {
	let httpServer: Server;

	beforeAll(async () => {
		httpServer = getApp().getHttpServer();
	});

	describe('POST /auth/login', () => {
		it('should log in with correct credentials and establish session', async () => {
			const agent = request.agent(httpServer);
			const loginResponse = await agent
				.post('/auth/login')
				.set('Origin', webOrigin())
				.send({email: VERIFIED_ACCOUNT_EMAIL, password: VERIFIED_ACCOUNT_PASSWORD})
				.expect(200);
			const response = await agent.get('/accounts/me').expect(200);

			const account: Account = response.body;
			expect(account.id).toBeDefined();
			expect(account.email).toEqual(VERIFIED_ACCOUNT_EMAIL);
			expect(account.name).toEqual(VERIFIED_ACCOUNT_NAME);
			expect(account.password).toBeUndefined();

			const sessionCookie = getSessionCookie(loginResponse);
			expect(sessionCookie).toMatch(/HttpOnly/);
			expect(sessionCookie).toMatch(/Path=\//);
			expect(sessionCookie).toMatch(/SameSite=Strict/);
			expect(sessionCookie).toMatch(/Expires=/);
		});

		it('should log in regardless of email casing and surrounding whitespace', async () => {
			const agent = await loginAgent(
				httpServer,
				` ${VERIFIED_ACCOUNT_EMAIL.toUpperCase()} `,
				VERIFIED_ACCOUNT_PASSWORD,
			);

			const {body} = await agent.get('/accounts/me').expect(200);
			expect(body.email).toBe(VERIFIED_ACCOUNT_EMAIL);
		});

		it.each([
			['an incorrect password', {email: VERIFIED_ACCOUNT_EMAIL, password: 'incorrect-password'}],
			['an unknown email', {email: 'incorrect@email.com', password: VERIFIED_ACCOUNT_PASSWORD}],
		])('should fail to log in with %s without setting a session', async (_case, credentials) => {
			const response = await request(httpServer)
				.post('/auth/login')
				.set('Origin', webOrigin())
				.send(credentials)
				.expect(401);
			expect(response.body).toEqual({
				statusCode: 401,
				code: 'invalid_credentials',
				message: AUTH_ERROR_MESSAGES.invalid_credentials,
			});
			expect(response.headers['set-cookie']).toBeUndefined();
		});

		it('counts as a visit on its own', async () => {
			const {id, credentials} = await createOwner();
			const accounts = getApp().get(DataSource).getRepository(Account);
			await accounts.update({id}, {lastVisitOn: '2026-01-05'});

			await loginAgent(httpServer, credentials.email, credentials.password);

			expect((await accounts.findOneByOrFail({id})).lastVisitOn).toBe(dateInAppTimeZone(new Date()));
		});

		it('reads no credentials from the web address: right or wrong, it refuses them alike, also while login is paused', async () => {
			const {credentials} = await createOwner();
			const {email, password} = credentials;
			const logInWith = (query: object, body: object) =>
				request(httpServer).post('/auth/login').set('Origin', webOrigin()).query(query).send(body);
			const refusals = async () => [
				await logInWith({email, password}, {}),
				await logInWith({email, password: 'wrong-password'}, {}),
				await logInWith({email: uniqueEmail(), password}, {}),
			];

			const answers = await refusals();
			for (let taken = 0; taken < TRIES_PER_QUARTER; taken++) await getApp().get(LogInTriesService).take(email);
			await logInWith({}, {email, password}).expect(429);
			answers.push(...(await refusals()));

			expect(answers.map(({status}) => status)).toEqual(Array(6).fill(400));
			expect(new Set(answers.map(({text}) => text)).size).toBe(1);
			for (const {headers} of answers) expect(headers['set-cookie']).toBeUndefined();
			await logInWith({password}, {email}).expect(400);
		});

		it.each([
			['email is missing', {password: 'password123'}],
			['email is empty', {email: '', password: 'password123'}],
			['password is missing', {email: VERIFIED_ACCOUNT_EMAIL}],
			['password is empty', {email: VERIFIED_ACCOUNT_EMAIL, password: ''}],
		])('should fail with 400 Bad Request if %s', async (_case, body) => {
			await request(httpServer).post('/auth/login').set('Origin', webOrigin()).send(body).expect(400);
		});

		it.each([
			[
				'email is not a valid email format',
				{email: 'not-a-valid-email', password: 'password123'},
				'email',
				'Must be an email address.',
			],
			[
				'email holds a character the database refuses',
				{email: 'user\u0000@example.test', password: 'password123'},
				'email',
				'Must be an email address.',
			],
			[
				'password is too short',
				{email: VERIFIED_ACCOUNT_EMAIL, password: '123'},
				'password',
				'Must contain 8 to 255 characters.',
			],
		])('should fail with 400 Bad Request if %s', async (_case, body, field, rule) => {
			const response = await request(httpServer)
				.post('/auth/login')
				.set('Origin', webOrigin())
				.send(body)
				.expect(400);
			expect(response.body).toEqual({
				statusCode: 400,
				code: 'invalid_request',
				message: "Can't accept this request. Each entry in fields names a field and the rule it breaks.",
				fields: [{field, rule}],
			});
		});
	});

	describe('tries for one email address', () => {
		let clockOffsetMs = 0;

		beforeAll(() => readForwardedAddressesE2e());

		beforeEach(() => {
			clockOffsetMs = 0;
			const realNow = Date.now.bind(Date);
			jest.spyOn(Date, 'now').mockImplementation(() => realNow() + clockOffsetMs);
		});

		afterEach(() => {
			jest.restoreAllMocks();
		});

		let sender = 0;
		function logIn(email: string, password: string, twoFactorCode?: string) {
			sender = (sender % 250) + 1;
			return sentFrom(request(httpServer).post('/auth/login'), `198.51.100.${sender}`)
				.set('Origin', webOrigin())
				.send({email, password, twoFactorCode});
		}

		async function failToLogIn(email: string, times: number) {
			for (let index = 0; index < times; index++) await logIn(email, 'wrong-password').expect(401);
		}

		async function useUpTries(email: string, count: number) {
			for (let index = 0; index < count; index++) await getApp().get(LogInTriesService).take(email);
		}

		it('stop after ten in 15 minutes from any addresses, alike with and without an account, and go on as time passes', async () => {
			const {credentials} = await createOwner();
			const {email, password} = credentials;
			const stranger = uniqueEmail();
			const refusals = [];
			for (const address of [email, stranger]) {
				await useUpTries(address, TRIES_PER_QUARTER - 3);
				await failToLogIn(address, 2);
				await failToLogIn(` ${address.toUpperCase()} `, 1);
				const {body, headers} = await logIn(address, password).expect(429);
				expect(headers['set-cookie']).toBeUndefined();
				expect(headers['retry-after']).toBe(String(body.retryAfterSeconds));
				expect(body.retryAfterSeconds).toBeGreaterThan(14 * 60);
				expect(body.retryAfterSeconds).toBeLessThanOrEqual(15 * 60);
				refusals.push({...body, retryAfterSeconds: 0});
			}
			expect(refusals).toEqual(
				Array(2).fill({
					statusCode: 429,
					code: TOO_MANY_REQUESTS_CODE,
					message: 'Too many requests. Try again in about 15 minutes.',
					retryAfterSeconds: 0,
				} satisfies TooManyRequestsError),
			);

			const stored = await getApp().get<Redis>(REDIS).keys('*log-in-tries*');
			expect(stored.length).toBeGreaterThan(0);
			expect(stored.filter((key) => key.includes('@'))).toEqual([]);

			clockOffsetMs = 15 * MINUTE_MS;
			await logIn(email, password).expect(200);
		});

		it('stop after fifty in a day, and the wait is until the first of them is a day old', async () => {
			const email = uniqueEmail();
			for (let quarter = 0; quarter < TRIES_PER_DAY / TRIES_PER_QUARTER; quarter++) {
				clockOffsetMs = quarter * 15 * MINUTE_MS;
				await useUpTries(email, TRIES_PER_QUARTER);
			}
			clockOffsetMs = 2 * 60 * MINUTE_MS;

			const {body} = await logIn(email, 'wrong-password').expect(429);

			expect(body.message).toBe('Too many requests. Try again in about 22 hours.');
			clockOffsetMs = (24 * 60 + 1) * MINUTE_MS;
			await failToLogIn(email, 1);
		});

		it('sent at the same moment take the last try once', async () => {
			const email = uniqueEmail();
			await useUpTries(email, TRIES_PER_QUARTER - 1);

			const answers = await Promise.all([1, 2, 3].map(() => logIn(email, 'wrong-password')));

			expect(answers.map(({status}) => status).sort()).toEqual([401, 429, 429]);
		});

		it('start over with a correct login', async () => {
			const {email, password} = (await createOwner()).credentials;
			await useUpTries(email, TRIES_PER_QUARTER - 1);

			await logIn(email, password).expect(200);

			await useUpTries(email, TRIES_PER_QUARTER - 1);
			await failToLogIn(email, 1);
			await logIn(email, password).expect(429);
		});

		it('count wrong two-factor codes, start over with a right one, and leave out the step that asks for the code', async () => {
			const {agent, credentials} = await createOwner();
			const {email, password} = credentials;
			const {secret} = await enableTwoFactor(agent, password);
			await useUpTries(email, TRIES_PER_QUARTER - 2);
			for (let index = 0; index < 3; index++) {
				const {body} = await logIn(email, password).expect(401);
				expect(body.code).toBe('two_factor_required');
			}
			await logIn(email, password, 'abcdefghij').expect(401);

			await logIn(email, password, authenticatorCode(secret, 1)).expect(200);

			await useUpTries(email, TRIES_PER_QUARTER - 1);
			await logIn(email, password, 'abcdefghij').expect(401);
			await logIn(email, password).expect(429);
		});

		it('that cannot be cleared or given back let the login go on', async () => {
			const {agent, credentials} = await createOwner();
			const {email, password} = credentials;
			const redis = failRedisWrites((written) => written.startsWith('log-in-tries:'));
			try {
				await logIn(email, password).expect(200);
				await enableTwoFactor(agent, password);
				expect((await logIn(email, password).expect(401)).body.code).toBe('two_factor_required');
			} finally {
				redis.restore();
			}
		});

		it('used up by someone else keep a signed-in device working, also where it asks for the password, and a password reset ends the pause', () =>
			withRequestLimitsE2e(async () => {
				const {agent, credentials} = await createOwner();
				const {email, password} = credentials;
				const {agent: neighbour, credentials: neighbourCredentials} = await createOwner();
				await useUpTries(email, TRIES_PER_QUARTER);
				await logIn(email, password).expect(429);

				await agent.get('/accounts/me').expect(200);
				const changed = uniquePassword();
				await agent
					.post('/auth/change-password')
					.send({currentPassword: password, newPassword: changed})
					.expect(204);
				const confirm = (sender: typeof agent, currentPassword: string) =>
					sender.post('/auth/change-password').send({currentPassword, newPassword: uniquePassword()});
				for (let index = 0; index < 5; index++) await confirm(agent, 'wrong-password').expect(401);
				await confirm(agent, 'wrong-password').expect(429);
				await confirm(neighbour, neighbourCredentials.password).expect(204);

				await sentFrom(request(httpServer).post('/auth/reset-password/request'), '203.0.113.5')
					.set('Origin', webOrigin())
					.send({email})
					.expect(204);
				const token = await EmailUtils.getToken(email, MAILPIT_API_URL);
				const newPassword = uniquePassword();
				await sentFrom(request(httpServer).post('/auth/reset-password/verify'), '203.0.113.5')
					.set('Origin', webOrigin())
					.send({token, newPassword})
					.expect(204);
				await logIn(email, newPassword).expect(200);
			}));
	});

	it('takes twenty tries a minute from one client address', () =>
		withRequestLimitsE2e(async () => {
			const logIn = () => request(httpServer).post('/auth/login').set('Origin', webOrigin()).send({});
			for (let index = 0; index < 20; index++) await logIn().expect(400);

			await logIn().expect(429);
		}));
});
