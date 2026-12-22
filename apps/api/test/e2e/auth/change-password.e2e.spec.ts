import {AUTH_ERROR_MESSAGES, type PasswordChangeRequest} from '@wisp/contracts';
import {Server} from 'node:net';
import request from 'supertest';

import {ConfigurationService} from '@core/config/config.service';
import {PASSWORD_CHANGED_SUBJECT} from '@modules/account/security-email.service';

import {
	PW_CHANGE_ACCOUNT_EMAIL,
	PW_CHANGE_ACCOUNT_PASSWORD,
	VERIFIED_ACCOUNT_EMAIL,
	VERIFIED_ACCOUNT_PASSWORD,
} from '../../../scripts/seed-data/seed.constants';
import {getApp, loginAgent, webOrigin} from '../../setup/e2e.setup';
import {
	expectValidationMessage,
	startLoginPausedAfterPasswordCheck,
	stopListening,
	uniquePassword,
} from '../../utils/auth-utils';
import {EmailUtils, FIREFOX_ON_LINUX, MAILPIT_API_URL, SECURITY_EMAIL_TIME_ZONE} from '../../utils/email-utils';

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
			const mailpitApiUrl = MAILPIT_API_URL;
			await EmailUtils.clearEmails(mailpitApiUrl);
			await request(httpServer)
				.post('/auth/reset-password/request')
				.set('Origin', webOrigin())
				.send({email: PW_CHANGE_ACCOUNT_EMAIL})
				.expect(204);
			const resetToken = await EmailUtils.getToken(PW_CHANGE_ACCOUNT_EMAIL, mailpitApiUrl);
			const agent = await loginAgent(httpServer, PW_CHANGE_ACCOUNT_EMAIL, PW_CHANGE_ACCOUNT_PASSWORD);
			const otherAgent = await loginAgent(httpServer, PW_CHANGE_ACCOUNT_EMAIL, PW_CHANGE_ACCOUNT_PASSWORD);
			const {body: pat} = await agent
				.post('/personal-access-tokens')
				.set('Origin', 'http://localhost:5173')
				.send({name: 'Example password client', password: PW_CHANGE_ACCOUNT_PASSWORD})
				.expect(201);

			const lateLogin = await startLoginPausedAfterPasswordCheck(httpServer, {
				email: PW_CHANGE_ACCOUNT_EMAIL,
				password: PW_CHANGE_ACCOUNT_PASSWORD,
			});

			const newPassword = uniquePassword();
			const changePasswordDto: PasswordChangeRequest = {
				currentPassword: PW_CHANGE_ACCOUNT_PASSWORD,
				newPassword: newPassword,
			};
			await agent.patch('/accounts/me').send({timeZone: SECURITY_EMAIL_TIME_ZONE}).expect(200);
			const changedFrom = Date.now();

			await agent
				.post('/auth/change-password')
				.set('User-Agent', FIREFOX_ON_LINUX)
				.send(changePasswordDto)
				.expect(204);

			await request(httpServer).get('/bank-transactions').auth(pat.token, {type: 'bearer'}).expect(401);
			const notice = await EmailUtils.findEmailByRecipient(
				PW_CHANGE_ACCOUNT_EMAIL,
				mailpitApiUrl,
				PASSWORD_CHANGED_SUBJECT,
			);
			expect(EmailUtils.normalizeEmailText(notice?.Text)).toBe(
				EmailUtils.getPasswordChangedBody(
					PW_CHANGE_ACCOUNT_EMAIL,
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
				.send({email: PW_CHANGE_ACCOUNT_EMAIL, password: PW_CHANGE_ACCOUNT_PASSWORD})
				.expect(401);

			await request(httpServer)
				.post('/auth/login')
				.set('Origin', webOrigin())
				.send({email: PW_CHANGE_ACCOUNT_EMAIL, password: newPassword})
				.expect(200);
		});

		it('should fail with 401 Unauthorized if current password is incorrect', async () => {
			const agent = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
			const otherAgent = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);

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
			[
				'new password is too short',
				{currentPassword: VERIFIED_ACCOUNT_PASSWORD, newPassword: 'short'},
				/newPassword: Must contain 8 to 255 characters/,
			],
			[
				'current password is missing',
				{newPassword: uniquePassword()},
				/currentPassword: Invalid input: expected string, received undefined/,
			],
			[
				'new password is missing',
				{currentPassword: VERIFIED_ACCOUNT_PASSWORD},
				/newPassword: Invalid input: expected string, received undefined/,
			],
		])('should fail with 400 Bad Request if %s', async (_case, body: Partial<PasswordChangeRequest>, message) => {
			const agent = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);

			const response = await agent.post('/auth/change-password').send(body).expect(400);
			expectValidationMessage(response, message);
		});
	});
});
