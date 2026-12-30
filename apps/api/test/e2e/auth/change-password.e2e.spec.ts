import {AUTH_ERROR_MESSAGES, type PasswordChangeRequest} from '@wisp/contracts';
import {Server} from 'node:net';
import request from 'supertest';

import {ConfigurationService} from '@core/config/config.service';
import {passwordResetAccountKey} from '@modules/account/auth-secret-keys';
import {PASSWORD_CHANGED_SUBJECT} from '@modules/account/security-email.service';

import {getApp, loginAgent, webOrigin} from '../../setup/e2e.setup';
import {
	expectValidationMessage,
	startLoginPausedAfterPasswordCheck,
	stopListening,
	uniquePassword,
} from '../../utils/auth-utils';
import {EmailUtils, FIREFOX_ON_LINUX, MAILPIT_API_URL, SECURITY_EMAIL_TIME_ZONE} from '../../utils/email-utils';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';
import {failRedisWrites} from '../../utils/redis-hold';

describe('AuthController - Change password', () => {
	let httpServer: Server;

	beforeAll(() => {
		httpServer = getApp().getHttpServer();
	});

	afterEach(async () => {
		jest.restoreAllMocks();
		await stopListening(httpServer);
	});

	describe('POST /auth/change-password', () => {
		it('should change password, revoke other sessions, logins in progress and reset links, email the account, and allow login with new password', async () => {
			const {agent, credentials} = await createOwner();
			const {email, password} = credentials;
			await request(httpServer)
				.post('/auth/reset-password/request')
				.set('Origin', webOrigin())
				.send({email})
				.expect(204);
			const resetToken = await EmailUtils.getToken(email, MAILPIT_API_URL);
			const otherAgent = await loginAgent(httpServer, email, password);
			const {body: pat} = await agent
				.post('/personal-access-tokens')
				.set('Origin', ORIGIN)
				.send({name: 'Example password client', password})
				.expect(201);

			const lateLogin = await startLoginPausedAfterPasswordCheck(httpServer, credentials);

			const newPassword = uniquePassword();
			const changePasswordDto: PasswordChangeRequest = {
				currentPassword: password,
				newPassword,
			};
			await agent.patch('/accounts/me').send({timeZone: SECURITY_EMAIL_TIME_ZONE}).expect(200);
			const changedFrom = Date.now();

			await agent
				.post('/auth/change-password')
				.set('User-Agent', FIREFOX_ON_LINUX)
				.send(changePasswordDto)
				.expect(204);

			await request(httpServer).get('/bank-transactions').auth(pat.token, {type: 'bearer'}).expect(401);
			const notice = await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL, PASSWORD_CHANGED_SUBJECT);
			expect(EmailUtils.normalizeEmailText(notice?.Text)).toBe(
				EmailUtils.getPasswordChangedBody(
					email,
					getApp().get(ConfigurationService).get('WEB_BASE_URL'),
					EmailUtils.expectMomentLineSince(notice?.Text, changedFrom, 'Firefox on Linux'),
				),
			);
			const resetResponse = await request(httpServer)
				.post('/auth/reset-password/verify')
				.set('Origin', webOrigin())
				.send({token: resetToken, newPassword: uniquePassword()})
				.expect(400);
			expect(resetResponse.body.message).toBe(AUTH_ERROR_MESSAGES.invalid_token);
			expect(await lateLogin.finish()).toBe(200);
			const {body: me} = await agent.get('/accounts/me').expect(200);
			expect(Date.parse(me.passwordChangedAt)).toBeGreaterThanOrEqual(changedFrom);
			await otherAgent.get('/accounts/me').expect(401);
			await lateLogin.agent.get('/accounts/me').expect(401);
			await agent.post('/auth/logout').expect(204);

			await request(httpServer)
				.post('/auth/login')
				.set('Origin', webOrigin())
				.send({email, password})
				.expect(401);

			await request(httpServer)
				.post('/auth/login')
				.set('Origin', webOrigin())
				.send({email, password: newPassword})
				.expect(200);
		});

		it('ends a reset link sent before, and tells the owner, also when ending the sessions or the link fails', async () => {
			const config = getApp().get(ConfigurationService);
			const isSessionScan = (written: string) =>
				written.includes('MATCH') && written.includes(`${config.get('SESSION_REDIS_KEY')}:*`);
			const isLinkOf = (id: string) => (written: string) =>
				written === passwordResetAccountKey(config.get('PASSWORD_RESET_REDIS_KEY'), id);
			for (const failing of [() => isSessionScan, isLinkOf]) {
				const {agent, id, credentials} = await createOwner();
				const {email, password} = credentials;
				const requestAnonymously = (path: string, body: object) =>
					request(httpServer).post(path).set('Origin', webOrigin()).send(body);
				await requestAnonymously('/auth/reset-password/request', {email}).expect(204);
				const token = await EmailUtils.getToken(email, MAILPIT_API_URL);

				const redis = failRedisWrites(failing(id));
				try {
					await agent
						.post('/auth/change-password')
						.send({currentPassword: password, newPassword: uniquePassword()})
						.expect(500);
				} finally {
					redis.restore();
				}

				const refused = await requestAnonymously('/auth/reset-password/verify', {
					token,
					newPassword: uniquePassword(),
				}).expect(400);
				expect(refused.body.code).toBe('invalid_token');
				expect(
					await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL, PASSWORD_CHANGED_SUBJECT),
				).toBeDefined();
			}
		});

		it('ends the other sessions also when the reset link cannot be revoked', async () => {
			const {agent, id, credentials} = await createOwner();
			const {email, password} = credentials;
			const otherAgent = await loginAgent(httpServer, email, password);
			const prefix = getApp().get(ConfigurationService).get('PASSWORD_RESET_REDIS_KEY');

			const redis = failRedisWrites((written) => written === passwordResetAccountKey(prefix, id));
			try {
				await agent
					.post('/auth/change-password')
					.send({currentPassword: password, newPassword: uniquePassword()})
					.expect(500);
			} finally {
				redis.restore();
			}

			await otherAgent.get('/accounts/me').expect(401);
			await agent.get('/accounts/me').expect(200);
		});

		it('should fail with 401 Unauthorized if current password is incorrect', async () => {
			const {agent, credentials} = await createOwner();
			const otherAgent = await loginAgent(httpServer, credentials.email, credentials.password);

			const changePasswordDto: PasswordChangeRequest = {
				currentPassword: 'wrong-current-password',
				newPassword: uniquePassword(),
			};

			const response = await agent.post('/auth/change-password').send(changePasswordDto).expect(401);
			expect(response.body).toMatchObject({
				code: 'invalid_password',
				message: AUTH_ERROR_MESSAGES.invalid_password,
			});
			await agent.get('/accounts/me').expect(200);
			await otherAgent.get('/accounts/me').expect(200);
		});

		it.each([
			['new password is too short', {newPassword: 'short'}, /newPassword: Must contain 8 to 255 characters/],
			[
				'current password is missing',
				{currentPassword: undefined, newPassword: uniquePassword()},
				/currentPassword: Invalid input: expected string, received undefined/,
			],
			['new password is missing', {}, /newPassword: Invalid input: expected string, received undefined/],
		])('should fail with 400 Bad Request if %s', async (_case, body: Partial<PasswordChangeRequest>, message) => {
			const {agent, credentials} = await createOwner();

			const response = await agent
				.post('/auth/change-password')
				.send({currentPassword: credentials.password, ...body})
				.expect(400);
			expectValidationMessage(response, message);
		});
	});
});
