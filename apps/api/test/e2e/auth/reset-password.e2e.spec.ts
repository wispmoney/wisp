import {AUTH_ERROR_MESSAGES, type PasswordResetVerifyRequest, TOO_MANY_REQUESTS_CODE} from '@wisp/contracts';
import Redis from 'ioredis';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';

import {ConfigurationService} from '@core/config/config.service';
import {DEFAULT_WINDOW} from '@core/rate-limit/rate-limit.module';
import {REDIS} from '@core/redis/redis.constants';
import {passwordResetAccountKey} from '@modules/account/auth-secret-keys';
import {PASSWORD_CHANGED_SUBJECT} from '@modules/account/security-email.service';

import {endRequestWindowsE2e, getApp, loginAgent, webOrigin, withRequestLimitsE2e} from '../../setup/e2e.setup';
import {UUID_VALIDATION_REGEX} from '../../types/regex.constants';
import {
	createAccountCredentials,
	expectValidationMessage,
	startLoginPausedAfterPasswordCheck,
	stopListening,
	uniqueEmail,
	uniquePassword,
} from '../../utils/auth-utils';
import {
	CHROME_ON_WINDOWS,
	EmailUtils,
	FIREFOX_ON_LINUX,
	MAILPIT_API_URL,
	SECURITY_EMAIL_TIME_ZONE,
} from '../../utils/email-utils';
import {holdEmails} from '../../utils/held-emails';
import {listenOnLoopback} from '../../utils/http-server';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';
import {failRedisWrites} from '../../utils/redis-hold';

describe('AuthController - Reset Password', () => {
	let passwordResetExpiration: string;
	let webUrl: string;
	let httpServer: Server;

	beforeAll(async () => {
		const app = getApp();
		const config = app.get(ConfigurationService);
		passwordResetExpiration = config.get('PASSWORD_RESET_EXPIRATION');
		webUrl = config.get('WEB_BASE_URL');
		httpServer = app.getHttpServer();
	});

	function requestReset(email: string) {
		return request(httpServer).post('/auth/reset-password/request').set('Origin', webOrigin()).send({email});
	}

	function verifyReset(body: Partial<PasswordResetVerifyRequest>) {
		return request(httpServer).post('/auth/reset-password/verify').set('Origin', webOrigin()).send(body);
	}

	function login(email: string, password: string) {
		return request(httpServer).post('/auth/login').set('Origin', webOrigin()).send({email, password});
	}

	async function ownerWithResetLink() {
		const {agent, id, credentials} = await createOwner();
		return {agent, id, credentials, token: await requestLink(credentials.email)};
	}

	async function requestLink(email: string) {
		await requestReset(email).expect(204);
		return EmailUtils.getToken(email, MAILPIT_API_URL);
	}

	describe('POST /auth/reset-password/request', () => {
		afterEach(() => {
			jest.restoreAllMocks();
		});

		it('should send a password reset email for an existing account', async () => {
			const {email} = (await createOwner()).credentials;
			await requestReset(email).expect(204);

			const resetEmail = await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL);
			const body = EmailUtils.normalizeEmailText(resetEmail?.Text);
			const token = EmailUtils.extractToken(body);

			expect(resetEmail?.To[0].Address).toEqual(email);
			expect(token).toMatch(UUID_VALIDATION_REGEX);
			expect(resetEmail?.Subject).toBe('Reset your Wisp password');
			expect(body).toBe(EmailUtils.getPasswordResetEmailBody(email, webUrl, token, passwordResetExpiration));
		});

		it('answers every address alike without a session, and sends a link only to one with an account', async () => {
			const stranger = uniqueEmail();
			const confirmed = (await createOwner()).credentials.email;
			const unconfirmed = createAccountCredentials();
			await request(httpServer).post('/auth/signup').set('Origin', webOrigin()).send(unconfirmed).expect(204);

			for (const email of [stranger, unconfirmed.email, confirmed]) {
				const reply = await requestReset(email).expect(204);
				expect(reply.headers['set-cookie']).toBeUndefined();
			}

			for (const email of [unconfirmed.email, confirmed])
				expect(
					await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL, 'Reset your Wisp password'),
				).toBeDefined();
			expect(await EmailUtils.findEmailByRecipient(stranger, MAILPIT_API_URL)).toBeUndefined();
		});

		it('sends one address a link at most once a minute and five times in 24 hours, alike with and without an account, and a refused request leaves the last link working', () =>
			withRequestLimitsE2e(async () => {
				let clockOffsetMs = 0;
				const realNow = Date.now.bind(Date);
				jest.spyOn(Date, 'now').mockImplementation(() => realNow() + clockOffsetMs);
				const {email} = (await createOwner()).credentials;
				const stranger = uniqueEmail();
				const refusals = [];
				let token = '';

				for (let sent = 0; sent < 5; sent++) {
					clockOffsetMs = sent * 60_000;
					await endRequestWindowsE2e(DEFAULT_WINDOW);
					await requestReset(stranger).expect(204);
					token = await requestLink(email);
					refusals.push((await requestReset(email.toUpperCase()).expect(429)).body);
					refusals.push((await requestReset(stranger).expect(429)).body);
				}
				for (const refusal of refusals.slice(0, -2))
					expect(refusal).toMatchObject({
						code: TOO_MANY_REQUESTS_CODE,
						message: 'Too many requests. Try again in about 1 minute.',
					});

				clockOffsetMs = 5 * 60_000;
				await endRequestWindowsE2e(DEFAULT_WINDOW);
				for (const address of [email, stranger, email, stranger])
					expect((await requestReset(address).expect(429)).body.message).toBe(
						'Too many requests. Try again in about 24 hours.',
					);
				await endRequestWindowsE2e(DEFAULT_WINDOW);
				await verifyReset({token, newPassword: uniquePassword()}).expect(204);

				clockOffsetMs = 24 * 60 * 60_000 + 1000;
				await endRequestWindowsE2e(DEFAULT_WINDOW);
				await requestReset(email).expect(204);
				await requestReset(stranger).expect(204);
			}));

		it('answers alike, without waiting for the email, whether or not there is an account', async () => {
			const {credentials} = await createOwner();
			const emails = holdEmails();
			try {
				for (const email of [credentials.email, uniqueEmail()]) await requestReset(email).expect(204);
			} finally {
				emails.fail();
			}

			const prefix = getApp().get(ConfigurationService).get('PASSWORD_RESET_REDIS_KEY');
			const other = await createOwner();
			const redis = failRedisWrites((written) => written.startsWith(`${prefix}:`));
			try {
				await requestReset(other.credentials.email).expect(204);
			} finally {
				redis.restore();
			}
		});

		it.each([
			['email format is invalid', {email: 'not-a-valid-email'}, /email: Must be an email address/],
			['email is missing', {}, /email: Invalid input: expected string, received undefined/],
		])('should fail with 400 Bad Request if %s', async (_case, body, message) => {
			const response = await request(httpServer)
				.post('/auth/reset-password/request')
				.set('Origin', webOrigin())
				.send(body)
				.expect(400);
			expectValidationMessage(response, message);
		});
	});

	describe('POST /auth/reset-password/verify', () => {
		afterEach(async () => {
			jest.restoreAllMocks();
			await stopListening(httpServer);
		});

		it('ends the sessions and access tokens also when the login tries cannot be cleared', async () => {
			const {agent, credentials, token} = await ownerWithResetLink();
			const {email, password} = credentials;
			const {body: pat} = await agent
				.post('/personal-access-tokens')
				.set('Origin', ORIGIN)
				.send({name: 'Example reset client', password})
				.expect(201);
			const newPassword = uniquePassword();

			const redis = failRedisWrites((written) => written.startsWith('log-in-tries:'));
			try {
				await verifyReset({token, newPassword}).expect(204);
			} finally {
				redis.restore();
			}

			await agent.get('/accounts/me').expect(401);
			await request(httpServer).get('/bank-transactions').auth(pat.token, {type: 'bearer'}).expect(401);
			await login(email, newPassword).expect(200);
		});

		it('ends the sessions and tells the owner also when the last link cannot be revoked', async () => {
			const {agent, id, credentials, token} = await ownerWithResetLink();
			const prefix = getApp().get(ConfigurationService).get('PASSWORD_RESET_REDIS_KEY');

			const redis = failRedisWrites((written) => written === passwordResetAccountKey(prefix, id));
			try {
				await verifyReset({token, newPassword: uniquePassword()}).expect(500);
			} finally {
				redis.restore();
			}

			await agent.get('/accounts/me').expect(401);
			expect(
				await EmailUtils.findEmailByRecipient(credentials.email, MAILPIT_API_URL, PASSWORD_CHANGED_SUBJECT),
			).toBeDefined();
		});

		it('refuses the current password and keeps the link usable for a new one', async () => {
			const {credentials, token} = await ownerWithResetLink();
			const {email, password} = credentials;
			const response = await verifyReset({token, newPassword: password}).expect(400);
			expect(response.body).toMatchObject({
				message: AUTH_ERROR_MESSAGES.password_unchanged,
				code: 'password_unchanged',
			});
			await login(email, password).expect(200);

			const newPassword = uniquePassword();
			await verifyReset({token, newPassword}).expect(204);
			await login(email, newPassword).expect(200);
		});

		it('resets the password, ends sessions, logins in progress and personal access tokens, and emails the account with a valid reset token', async () => {
			const {agent, credentials} = await createOwner({signup: {timeZone: SECURITY_EMAIL_TIME_ZONE}});
			const {email, password} = credentials;
			await requestReset(email).set('User-Agent', FIREFOX_ON_LINUX).expect(204);
			const token = await EmailUtils.getToken(email, MAILPIT_API_URL);
			const {body: pat} = await agent
				.post('/personal-access-tokens')
				.set('Origin', ORIGIN)
				.send({name: 'Example reset client', password})
				.expect(201);
			const lateLogin = await startLoginPausedAfterPasswordCheck(httpServer, credentials);
			const newPassword = uniquePassword();
			const resetFrom = Date.now();

			await verifyReset({token, newPassword}).set('User-Agent', CHROME_ON_WINDOWS).expect(204);
			expect(await lateLogin.finish()).toBe(200);
			await agent.get('/accounts/me').expect(401);
			await lateLogin.agent.get('/accounts/me').expect(401);
			await request(httpServer).get('/bank-transactions').auth(pat.token, {type: 'bearer'}).expect(401);
			const notice = await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL, PASSWORD_CHANGED_SUBJECT);
			expect(EmailUtils.normalizeEmailText(notice?.Text)).toBe(
				EmailUtils.getPasswordChangedBody(
					email,
					webUrl,
					EmailUtils.expectMomentLineSince(notice?.Text, resetFrom, 'Chrome on Windows 10'),
				),
			);

			await login(email, password).expect(401);
			const {body: me} = await (await loginAgent(httpServer, email, newPassword)).get('/accounts/me').expect(200);
			expect(Date.parse(me.passwordChangedAt)).toBeGreaterThanOrEqual(resetFrom);
		});

		it('should fail with 400 Bad Request for a non-existent token', async () => {
			const response = await verifyReset({
				token: randomUUID(),
				newPassword: uniquePassword(),
			}).expect(400);
			expect(response.body).toEqual({
				statusCode: 400,
				code: 'invalid_token',
				message: AUTH_ERROR_MESSAGES.invalid_token,
			});
		});

		it('accepts one of two concurrent submissions of the same link', async () => {
			const {credentials, token} = await ownerWithResetLink();
			const passwords = [uniquePassword(), uniquePassword()];
			await listenOnLoopback();

			const responses = await Promise.all(passwords.map((newPassword) => verifyReset({token, newPassword})));

			expect(responses.map((response) => response.status).sort()).toEqual([204, 400]);
			const winner = passwords[responses.findIndex((response) => response.status === 204)];
			await login(credentials.email, winner).expect(200);
		});

		it('ends the earlier link when a newer one is requested', async () => {
			const {credentials, token} = await ownerWithResetLink();
			const newerToken = await requestLink(credentials.email);
			expect(newerToken).not.toBe(token);

			const response = await verifyReset({token, newPassword: uniquePassword()}).expect(400);
			expect(response.body).toMatchObject({message: AUTH_ERROR_MESSAGES.invalid_token, code: 'invalid_token'});

			const newPassword = uniquePassword();
			await verifyReset({token: newerToken, newPassword}).expect(204);
		});

		it('stores only a hash of the emailed token', async () => {
			const {token} = await ownerWithResetLink();
			const redis = getApp().get<Redis>(REDIS);
			const resetKeys = await redis.keys(
				`${getApp().get(ConfigurationService).get('PASSWORD_RESET_REDIS_KEY')}:*`,
			);
			expect(resetKeys.length).toBeGreaterThan(0);
			expect(resetKeys.join(' ')).not.toContain(token);
			expect(await redis.mget(resetKeys)).not.toContain(token);
		});

		it('should fail with 400 Bad Request if the token has already been used', async () => {
			const {token} = await ownerWithResetLink();
			const verifyDto = {token, newPassword: uniquePassword()};

			await verifyReset(verifyDto).expect(204);

			const response = await verifyReset(verifyDto).expect(400);
			expect(response.body).toMatchObject({message: AUTH_ERROR_MESSAGES.invalid_token, code: 'invalid_token'});
		});

		it.each<[string, (token: string) => Partial<PasswordResetVerifyRequest>, RegExp]>([
			[
				'new password is too short',
				(token) => ({token, newPassword: 'short'}),
				/newPassword: Must contain 8 to 255 characters/,
			],
			[
				'new password exceeds maximum length (255)',
				(token) => ({token, newPassword: 'a'.repeat(256)}),
				/newPassword: Must contain 8 to 255 characters/,
			],
			[
				'token is missing',
				() => ({newPassword: uniquePassword()}),
				/token: Invalid input: expected string, received undefined/,
			],
			[
				'newPassword is missing',
				(token) => ({token}),
				/newPassword: Invalid input: expected string, received undefined/,
			],
		])('should fail with 400 Bad Request if %s', async (_case, buildBody, message) => {
			const response = await verifyReset(buildBody((await ownerWithResetLink()).token)).expect(400);
			expectValidationMessage(response, message);
		});
	});
});
