import {AUTH_ERROR_MESSAGES} from '@wisp/contracts';
import {randomBytes} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import {DataSource} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {encryptAes256Gcm} from '@core/crypto/aes-256-gcm';
import {EmailService} from '@core/email/email.service';
import {TWO_FACTOR_TURNED_OFF_SUBJECT, TWO_FACTOR_TURNED_ON_SUBJECT} from '@modules/account/security-email.service';

import {getApp, getSessionCookie, loginAgent, webOrigin} from '../../setup/e2e.setup';
import {createVerifiedAccount, expectInvalidField, uniqueEmail, uniquePassword} from '../../utils/auth-utils';
import {EmailUtils, FIREFOX_ON_LINUX, MAILPIT_API_URL, SECURITY_EMAIL_TIME_ZONE} from '../../utils/email-utils';
import {refusal} from '../../utils/refusal';
import {authenticatorCode, enableTwoFactor} from '../../utils/two-factor-utils';

describe('Two-factor authentication', () => {
	let httpServer: Server;

	beforeAll(() => {
		httpServer = getApp().getHttpServer();
	});

	const webUrl = () => getApp().get(ConfigurationService).get('WEB_BASE_URL');

	function logIn(email: string, password: string, twoFactorCode?: string) {
		return request(httpServer)
			.post('/auth/login')
			.set('Origin', webOrigin())
			.send({email, password, ...(twoFactorCode !== undefined && {twoFactorCode})});
	}

	it('turns on with the password and a code from the app, then login takes an app code or each backup code once, and the account is emailed', async () => {
		const {credentials, agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL, {
			timeZone: SECURITY_EMAIL_TIME_ZONE,
		});
		expect((await agent.get('/accounts/me').expect(200)).body.twoFactorEnabled).toBe(false);

		expectInvalidField(await agent.post('/auth/two-factor/setup').send({}).expect(400), 'password');
		await agent
			.post('/auth/two-factor/enable')
			.send({code: '000000'})
			.expect(400, refusal(400, 'two_factor_setup_expired'));
		const wrongSetupPassword = await agent
			.post('/auth/two-factor/setup')
			.send({password: 'example-wrong-password'})
			.expect(401);
		expect(wrongSetupPassword.body).toMatchObject({
			code: 'invalid_password',
			message: AUTH_ERROR_MESSAGES.invalid_password,
		});
		const {body: setup} = await agent
			.post('/auth/two-factor/setup')
			.send({password: credentials.password})
			.expect(201);
		expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/);
		const [label, query] = setup.otpauthUrl.split('?');
		expect(label).toBe(`otpauth://totp/Wisp:${encodeURIComponent(credentials.email)}`);
		const params = new URLSearchParams(query);
		expect(params.get('secret')).toBe(setup.secret);
		expect(params.get('issuer')).toBe('Wisp');

		expectInvalidField(await agent.post('/auth/two-factor/enable').send({code: '12345'}).expect(400), 'code');
		const wrong = await agent.post('/auth/two-factor/enable').send({code: '000000'}).expect(400);
		expect(wrong.body.code).toBe('two_factor_invalid');
		expect((await agent.get('/accounts/me').expect(200)).body.twoFactorEnabled).toBe(false);

		const notice = () =>
			EmailUtils.findEmailByRecipient(credentials.email, MAILPIT_API_URL, TWO_FACTOR_TURNED_ON_SUBJECT);
		expect(await notice()).toBeUndefined();

		const enableCode = authenticatorCode(setup.secret);
		const enabledFrom = Date.now();
		const {body: enabled} = await agent
			.post('/auth/two-factor/enable')
			.set('User-Agent', FIREFOX_ON_LINUX)
			.send({code: enableCode})
			.expect(200);
		const turnedOn = await notice();
		expect(EmailUtils.normalizeEmailText(turnedOn?.Text)).toBe(
			EmailUtils.getTwoFactorTurnedOnBody(
				credentials.email,
				webUrl(),
				EmailUtils.expectMomentLineSince(turnedOn?.Text, enabledFrom, 'Firefox on Linux'),
			),
		);
		expect(enabled.backupCodes).toHaveLength(10);
		expect(new Set(enabled.backupCodes).size).toBe(10);
		enabled.backupCodes.forEach((code: string) => expect(code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/));
		expect((await agent.get('/accounts/me').expect(200)).body.twoFactorEnabled).toBe(true);
		const alreadyOn = await agent.post('/auth/two-factor/setup').send({password: credentials.password}).expect(409);
		expect(alreadyOn.body).toEqual({
			statusCode: 409,
			code: 'two_factor_already_on',
			message: AUTH_ERROR_MESSAGES.two_factor_already_on,
		});

		const missing = await logIn(credentials.email, credentials.password).expect(401);
		expect(missing.body.code).toBe('two_factor_required');
		expect(getSessionCookie(missing)).toBeUndefined();
		const wrongCode = await logIn(credentials.email, credentials.password, '000000').expect(401);
		expect(wrongCode.body.code).toBe('two_factor_invalid');
		expect(getSessionCookie(wrongCode)).toBeUndefined();
		const replayed = await logIn(credentials.email, credentials.password, enableCode).expect(401);
		expect(replayed.body.code).toBe('two_factor_invalid');
		const wrongPassword = await logIn(
			credentials.email,
			'example-wrong-password',
			authenticatorCode(setup.secret, 1),
		);
		expect(wrongPassword.status).toBe(401);
		expect(wrongPassword.body).toEqual({
			statusCode: 401,
			code: 'invalid_credentials',
			message: AUTH_ERROR_MESSAGES.invalid_credentials,
		});

		const withApp = request.agent(httpServer).set('Origin', webOrigin());
		await withApp
			.post('/auth/login')
			.send({
				email: credentials.email,
				password: credentials.password,
				twoFactorCode: authenticatorCode(setup.secret, 1),
			})
			.expect(200);
		await withApp.get('/accounts/me').expect(200);

		const [backupCode] = enabled.backupCodes;
		await logIn(credentials.email, credentials.password, ` ${backupCode.toUpperCase().replace('-', '')} `).expect(
			200,
		);
		const usedBackup = await logIn(credentials.email, credentials.password, backupCode).expect(401);
		expect(usedBackup.body.code).toBe('two_factor_invalid');
		await logIn(credentials.email, credentials.password, enabled.backupCodes[1]).expect(200);
	});

	it('turns on and shows the backup codes when its email can’t be queued', async () => {
		const {credentials, agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		const send = jest
			.spyOn(getApp().get(EmailService), 'send')
			.mockRejectedValueOnce(new Error('Queue unavailable'));
		try {
			const {backupCodes} = await enableTwoFactor(agent, credentials.password);
			expect(backupCodes).toHaveLength(10);
			expect((await agent.get('/accounts/me').expect(200)).body.twoFactorEnabled).toBe(true);
		} finally {
			send.mockRestore();
		}
	});

	it('refuses app codes for a secret another server’s key encrypted, and signs in with a backup code', async () => {
		const {credentials, agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		const {secret, backupCodes} = await enableTwoFactor(agent, credentials.password);
		await getApp()
			.get(DataSource)
			.query(`UPDATE "accounts" SET "twoFactorSecret" = $1 WHERE "email" = $2`, [
				encryptAes256Gcm(randomBytes(32), secret),
				credentials.email,
			]);

		const appCode = await logIn(credentials.email, credentials.password, authenticatorCode(secret, 1)).expect(401);
		expect(appCode.body.code).toBe('two_factor_invalid');
		expect(getSessionCookie(appCode)).toBeUndefined();
		await logIn(credentials.email, credentials.password, backupCodes[0]).expect(200);
	});

	it('turns off only with the password and a code, then login takes the password alone and the account is emailed', async () => {
		const {credentials, agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL, {
			timeZone: SECURITY_EMAIL_TIME_ZONE,
		});
		const {secret, backupCodes} = await enableTwoFactor(agent, credentials.password);

		const wrongPassword = await agent
			.post('/auth/two-factor/disable')
			.send({password: 'example-wrong-password', twoFactorCode: backupCodes[0]})
			.expect(401);
		expect(wrongPassword.body).toMatchObject({
			code: 'invalid_password',
			message: AUTH_ERROR_MESSAGES.invalid_password,
		});
		const noCode = await agent.post('/auth/two-factor/disable').send({password: credentials.password}).expect(401);
		expect(noCode.body.code).toBe('two_factor_required');
		const wrongCode = await agent
			.post('/auth/two-factor/disable')
			.send({password: credentials.password, twoFactorCode: '000000'})
			.expect(401);
		expect(wrongCode.body.code).toBe('two_factor_invalid');
		expect((await agent.get('/accounts/me').expect(200)).body.twoFactorEnabled).toBe(true);

		const disabledFrom = Date.now();
		await agent
			.post('/auth/two-factor/disable')
			.set('User-Agent', FIREFOX_ON_LINUX)
			.send({password: credentials.password, twoFactorCode: authenticatorCode(secret, 1)})
			.expect(204);
		expect((await agent.get('/accounts/me').expect(200)).body.twoFactorEnabled).toBe(false);
		await loginAgent(httpServer, credentials.email, credentials.password);

		const notice = await EmailUtils.findEmailByRecipient(
			credentials.email,
			MAILPIT_API_URL,
			TWO_FACTOR_TURNED_OFF_SUBJECT,
		);
		expect(EmailUtils.normalizeEmailText(notice?.Text)).toBe(
			EmailUtils.getTwoFactorTurnedOffBody(
				credentials.email,
				webUrl(),
				EmailUtils.expectMomentLineSince(notice?.Text, disabledFrom, 'Firefox on Linux'),
			),
		);
	});

	type GuardedAction = {
		method: 'post' | 'delete';
		path: string;
		status: number;
		body: (password: string, twoFactorCode?: string) => object;
	};
	const withCode = (twoFactorCode?: string) => (twoFactorCode === undefined ? {} : {twoFactorCode});

	it.each<[string, GuardedAction]>([
		[
			'changing the email',
			{
				method: 'post',
				path: '/auth/change-email/request',
				status: 204,
				body: (currentPassword, code) => ({newEmail: uniqueEmail(), currentPassword, ...withCode(code)}),
			},
		],
		[
			'changing the password',
			{
				method: 'post',
				path: '/auth/change-password',
				status: 204,
				body: (currentPassword, code) => ({currentPassword, newPassword: uniquePassword(), ...withCode(code)}),
			},
		],
		[
			'creating an access token',
			{
				method: 'post',
				path: '/personal-access-tokens',
				status: 201,
				body: (password, code) => ({name: 'Example two-factor client', password, ...withCode(code)}),
			},
		],
		[
			'exporting all data',
			{
				method: 'post',
				path: '/data-exports',
				status: 202,
				body: (password, code) => ({password, ...withCode(code)}),
			},
		],
		[
			'deleting the account',
			{
				method: 'delete',
				path: '/accounts/me',
				status: 204,
				body: (password, code) => ({password, ...withCode(code)}),
			},
		],
	])('asks for the password and a code again before %s', async (_action, {method, path, status, body}) => {
		const {credentials, agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		const {secret} = await enableTwoFactor(agent, credentials.password);
		const code = authenticatorCode(secret, 1);

		const wrongPassword = await agent[method](path).send(body('example-wrong-password', code)).expect(401);
		expect(wrongPassword.body).toMatchObject({
			code: 'invalid_password',
			message: AUTH_ERROR_MESSAGES.invalid_password,
		});
		const noCode = await agent[method](path).send(body(credentials.password)).expect(401);
		expect(noCode.body.code).toBe('two_factor_required');
		const wrongCode = await agent[method](path).send(body(credentials.password, '000000')).expect(401);
		expect(wrongCode.body.code).toBe('two_factor_invalid');
		await agent.get('/accounts/me').expect(200);

		await agent[method](path).send(body(credentials.password, code)).expect(status);
	});
});
