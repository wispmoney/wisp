import type {PendingEmailChange} from '@wisp/contracts';
import ms from 'ms';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {EmailService} from '@core/email/email.service';
import {AccountService} from '@modules/account/account.service';
import {
	EMAIL_CHANGE_SUCCESS,
	EMAIL_INVALID_TOKEN,
	EMAIL_VERIFICATION_SENT,
	INVALID_PASSWORD,
	PASSWORD_RESET_INVALID_TOKEN,
} from '@modules/auth/api/constants/api-messages.constants';
import {
	EMAIL_CHANGED_SUBJECT,
	EMAIL_CHANGE_ATTEMPT_SUBJECT,
	EMAIL_CHANGE_VERIFICATION_SUBJECT,
	EmailVerifierService,
} from '@modules/auth/services/email-verifier.service';

import {
	EMAIL_CHANGE_ACCOUNT_EMAIL,
	EMAIL_CHANGE_ACCOUNT_NAME,
	EMAIL_CHANGE_ACCOUNT_PASSWORD,
	VERIFIED_ACCOUNT_EMAIL,
	VERIFIED_ACCOUNT_PASSWORD,
} from '../../../scripts/seed-data/seed.constants';
import {getApp, loginAgent} from '../../setup/e2e.setup';
import {UUID_REGEX} from '../../types/regex.constants';
import {createVerifiedAccount, expectValidationMessage, uniqueEmail, uniquePassword} from '../../utils/auth-utils';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {lockWaits, waitFor} from '../../utils/wait-utils';

const TEST_WEB_BASE_URL = 'https://app.example.test';
const TEST_SIBLING_ORIGIN = 'https://evil.example.test';

// Use a reserved same-site pair so the regression models a sibling subdomain, not just a cross-site Origin.
process.env.WEB_BASE_URL = TEST_WEB_BASE_URL;

const REJECTED_ORIGINS: [kind: string, origin: string | undefined][] = [
	['sibling', TEST_SIBLING_ORIGIN],
	['missing', undefined],
	['opaque', 'null'],
	['malformed', 'not-an-origin'],
	['non-canonical trailing slash', `${TEST_WEB_BASE_URL}/`],
	['non-canonical explicit default port', `${TEST_WEB_BASE_URL}:443`],
];

describe('AuthController - Change email', () => {
	let mailpitApiUrl: string;
	let webUrl: string;
	let webOrigin: string;
	let emailVerificationExpiration: string;
	let httpServer: Server;
	let verifiedAgent: TestAgent;
	let existingEmail: string;

	beforeAll(async () => {
		const app = getApp();

		const config = app.get(ConfigurationService);
		mailpitApiUrl = MAILPIT_API_URL;
		webUrl = config.get('WEB_BASE_URL');
		webOrigin = new URL(webUrl).origin;
		expect(webOrigin).toBe(TEST_WEB_BASE_URL);
		emailVerificationExpiration = config.get('EMAIL_VERIFICATION_EXPIRATION');
		httpServer = app.getHttpServer();

		existingEmail = (await createVerifiedAccount(httpServer, mailpitApiUrl)).credentials.email;

		verifiedAgent = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
	});

	beforeEach(async () => {
		await EmailUtils.clearEmails(mailpitApiUrl);
	});

	/** Sends a form-encoded (CORS-simple) request, which is what the Origin check has to stop. */
	function sendWithOrigin(test: request.Test, origin: string | undefined, body: object) {
		if (origin === undefined) test.unset('Origin');
		else test.set('Origin', origin);
		return test.type('form').send(body);
	}

	function requestChange(agent: TestAgent, body: object) {
		return agent.post('/auth/change-email/request').set('Origin', webOrigin).send(body);
	}

	function requestVerifiedChange(body: object) {
		return requestChange(verifiedAgent, {currentPassword: VERIFIED_ACCOUNT_PASSWORD, ...body});
	}

	function verifyChange(agent: TestAgent, body: object) {
		return agent.post('/auth/change-email/verify').set('Origin', webOrigin).send(body);
	}

	it('has no route that checks whether an address is taken', async () => {
		await verifiedAgent.head(`/auth/change-email/check?email=${encodeURIComponent(existingEmail)}`).expect(404);
	});

	describe('POST /auth/change-email/request', () => {
		it('should send a verification email to the new email address for a verified account', async () => {
			const newEmail = uniqueEmail();

			const response = await requestVerifiedChange({newEmail}).expect(200);
			expect(response.body.message).toBe(EMAIL_VERIFICATION_SENT);

			const verificationEmail = await EmailUtils.findEmailByRecipient(newEmail, mailpitApiUrl);
			const body = EmailUtils.normalizeEmailText(verificationEmail?.Text);
			const token = EmailUtils.extractToken(body);

			expect(verificationEmail?.To[0].Address).toEqual(newEmail);
			expect(verificationEmail?.Subject).toBe(EMAIL_CHANGE_VERIFICATION_SUBJECT);
			expect(body).toBe(EmailUtils.getVerifyNewEmailBody(newEmail, webUrl, token, emailVerificationExpiration));
			expect(token).toMatch(UUID_REGEX);
		});

		it.each(REJECTED_ORIGINS)(
			'should reject an email change request with a %s Origin before sending email',
			async (_kind, origin) => {
				const attackerEmail = `takeover-${randomUUID()}@attacker.example.test`;

				await sendWithOrigin(verifiedAgent.post('/auth/change-email/request'), origin, {
					newEmail: attackerEmail,
					currentPassword: VERIFIED_ACCOUNT_PASSWORD,
				}).expect(403);

				expect(await EmailUtils.findEmailByRecipient(attackerEmail, mailpitApiUrl)).toBeUndefined();
			},
		);

		it('should send the verification link to the normalized new email', async () => {
			const newEmail = uniqueEmail();

			await requestVerifiedChange({newEmail: ` ${newEmail.toUpperCase()} `}).expect(200);

			const verificationEmail = await EmailUtils.findEmailByRecipient(newEmail, mailpitApiUrl);
			expect(verificationEmail?.To[0].Address).toBe(newEmail);
		});

		it('answers a taken address like a free one, tells its owner, and sends no link', async () => {
			const free = await requestVerifiedChange({newEmail: uniqueEmail()}).expect(200);
			await EmailUtils.clearEmails(mailpitApiUrl);

			const taken = await requestVerifiedChange({newEmail: existingEmail.toUpperCase()}).expect(200);

			expect(taken.body).toEqual(free.body);
			const emails = await EmailUtils.findEmailsByRecipient(existingEmail, mailpitApiUrl);
			expect(emails.map((email) => email.Subject)).toEqual([EMAIL_CHANGE_ATTEMPT_SUBJECT]);
			const notice = await EmailUtils.findEmailByRecipient(existingEmail, mailpitApiUrl);
			expect(EmailUtils.normalizeEmailText(notice?.Text)).toBe(
				EmailUtils.getEmailChangeAttemptBody(existingEmail, webUrl),
			);
		});

		it('should refuse a wrong password with 401 before sending email', async () => {
			const newEmail = `takeover-${randomUUID()}@attacker.example.test`;

			const response = await requestChange(verifiedAgent, {newEmail, currentPassword: 'wrong-password'}).expect(
				401,
			);
			expect(response.body).toMatchObject({code: 'invalid_password', message: INVALID_PASSWORD});

			expect(await EmailUtils.findEmailByRecipient(newEmail, mailpitApiUrl)).toBeUndefined();
			await verifiedAgent.get('/accounts/me').expect(200);
		});

		it.each([
			[
				'newEmail is not a valid email format',
				{newEmail: 'not-an-email', currentPassword: VERIFIED_ACCOUNT_PASSWORD},
				/newEmail must be an email/i,
			],
			['newEmail is missing', {currentPassword: VERIFIED_ACCOUNT_PASSWORD}, /newEmail should not be empty/i],
			[
				'currentPassword is missing',
				{newEmail: 'missing-password@example.test'},
				/currentPassword should not be empty/i,
			],
		])('should fail with 400 Bad Request if %s', async (_case, body, message) => {
			const response = await requestChange(verifiedAgent, body).expect(400);
			expectValidationMessage(response, message);
		});
	});

	describe('POST /auth/change-email/verify', () => {
		// Successful verifications change the seeded account's email; track it so each test can log in.
		let accountEmail = EMAIL_CHANGE_ACCOUNT_EMAIL;
		let agent: TestAgent;
		let token: string;
		let newEmailAddress: string;

		beforeEach(async () => {
			agent = await loginAgent(httpServer, accountEmail, EMAIL_CHANGE_ACCOUNT_PASSWORD);

			newEmailAddress = uniqueEmail();
			await requestChange(agent, {
				newEmail: newEmailAddress,
				currentPassword: EMAIL_CHANGE_ACCOUNT_PASSWORD,
			}).expect(200);
			token = await EmailUtils.getToken(newEmailAddress, mailpitApiUrl);

			await EmailUtils.clearEmails(mailpitApiUrl);
		});

		async function expectAccountEmail(email: string) {
			const meResponse = await agent.get('/accounts/me').expect(200);
			expect(meResponse.body.email).toBe(email);
		}

		async function pendingChange(person: TestAgent) {
			return ((await person.get('/auth/change-email').expect(200)).body as PendingEmailChange).pending;
		}

		it('should change the email with a valid token and end the reset link sent to the old address', async () => {
			const previousEmail = accountEmail;
			await request(httpServer)
				.post('/auth/reset-password/request')
				.set('Origin', webOrigin)
				.send({email: previousEmail})
				.expect(200);
			const resetToken = await EmailUtils.getToken(previousEmail, mailpitApiUrl);
			await EmailUtils.clearEmails(mailpitApiUrl);

			const pending = await pendingChange(agent);
			expect(pending).toEqual({email: newEmailAddress, expiresAt: expect.any(String)});
			const expiresIn = Date.parse(pending!.expiresAt) - Date.now();
			expect(expiresIn).toBeGreaterThan(0);
			expect(expiresIn).toBeLessThanOrEqual(ms(emailVerificationExpiration as ms.StringValue));

			const response = await verifyChange(agent, {token, email: newEmailAddress}).expect(200);
			expect(response.body.message).toBe(EMAIL_CHANGE_SUCCESS);

			await expectAccountEmail(newEmailAddress);
			accountEmail = newEmailAddress;
			expect(await pendingChange(agent)).toBeNull();
			const resetResponse = await request(httpServer)
				.post('/auth/reset-password/verify')
				.set('Origin', webOrigin)
				.send({token: resetToken, newPassword: uniquePassword()})
				.expect(400);
			expect(resetResponse.body.message).toBe(PASSWORD_RESET_INVALID_TOKEN);

			const notice = await EmailUtils.findEmailByRecipient(previousEmail, mailpitApiUrl, EMAIL_CHANGED_SUBJECT);
			expect(EmailUtils.normalizeEmailText(notice?.Text)).toBe(
				EmailUtils.getEmailChangedBody(EMAIL_CHANGE_ACCOUNT_NAME, previousEmail, newEmailAddress, webUrl),
			);
		});

		it('should preserve a new request made during an in-flight confirmation', async () => {
			const app = getApp();
			const accounts = app.get(AccountService);
			const verifier = app.get(EmailVerifierService);
			const account = await accounts.findByEmail(accountEmail);
			expect(account).not.toBeNull();
			const newerEmail = uniqueEmail();
			let release!: () => void;
			let entered!: () => void;
			const enteredValidation = new Promise<void>((resolve) => {
				entered = resolve;
			});
			const continueValidation = new Promise<void>((resolve) => {
				release = resolve;
			});
			const emailExists = accounts.emailExists.bind(accounts);
			const spy = jest.spyOn(accounts, 'emailExists').mockImplementationOnce(async (email) => {
				const exists = await emailExists(email);
				entered();
				await continueValidation;
				return exists;
			});
			try {
				const confirming = verifier.verifyEmailChange(account!, token, newEmailAddress);
				await enteredValidation;
				let requestCompleted = false;
				const requesting = verifier
					.requestEmailChange(account!, newerEmail, EMAIL_CHANGE_ACCOUNT_PASSWORD, undefined)
					.then(() => {
						requestCompleted = true;
					});

				// Wait until the request either completes without waiting or waits on the account row lock.
				let waitingOnLock = false;
				for (let attempt = 0; attempt < 100 && !requestCompleted && !waitingOnLock; attempt++) {
					const [result] = await app
						.get(DataSource)
						.query(
							"SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock') AS waiting",
						);
					waitingOnLock = result.waiting;
					if (!requestCompleted && !waitingOnLock) await new Promise((resolve) => setTimeout(resolve, 10));
				}
				expect(requestCompleted || waitingOnLock).toBe(true);
				release();
				await Promise.all([confirming, requesting]);
				accountEmail = newEmailAddress;
				const newerToken = await EmailUtils.getToken(newerEmail, mailpitApiUrl);
				await verifyChange(agent, {token: newerToken, email: newerEmail}).expect(200);
				await expectAccountEmail(newerEmail);
				accountEmail = newerEmail;
			} finally {
				release();
				spy.mockRestore();
			}
		});

		it('should consume a token only once under concurrent confirmations', async () => {
			const responses = await Promise.all([
				verifyChange(agent, {token, email: newEmailAddress}),
				verifyChange(agent, {token, email: newEmailAddress}),
			]);
			expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
			await expectAccountEmail(newEmailAddress);
			accountEmail = newEmailAddress;
		});

		it('should report success if the old-address notice cannot be queued after the change', async () => {
			const send = jest
				.spyOn(getApp().get(EmailService), 'send')
				.mockRejectedValueOnce(new Error('Queue unavailable'));
			try {
				await verifyChange(agent, {token, email: newEmailAddress}).expect(200);
				await expectAccountEmail(newEmailAddress);
				accountEmail = newEmailAddress;
			} finally {
				send.mockRestore();
			}
		});

		it('should not notify the old address when verification fails', async () => {
			await verifyChange(agent, {token: randomUUID(), email: newEmailAddress}).expect(400);

			expect(
				await EmailUtils.findEmailByRecipient(accountEmail, mailpitApiUrl, EMAIL_CHANGED_SUBJECT),
			).toBeUndefined();
		});

		it.each(REJECTED_ORIGINS)(
			'should reject email verification with a %s Origin without changing the email or consuming its token',
			async (_kind, origin) => {
				await sendWithOrigin(agent.post('/auth/change-email/verify'), origin, {
					token,
					email: newEmailAddress,
				}).expect(403);
				await expectAccountEmail(accountEmail);

				await verifyChange(agent, {token, email: newEmailAddress}).expect(200);
				await expectAccountEmail(newEmailAddress);
				accountEmail = newEmailAddress;
			},
		);

		it('cancels a change waiting for confirmation, shown only to its owner: its link stops working and the address stays', async () => {
			const otherAccount = await createVerifiedAccount(httpServer, mailpitApiUrl);
			expect(await pendingChange(otherAccount.agent)).toBeNull();
			await otherAccount.agent.delete('/auth/change-email').set('Origin', webOrigin).expect(204);
			expect(await pendingChange(agent)).toMatchObject({email: newEmailAddress});

			await agent.delete('/auth/change-email').set('Origin', webOrigin).expect(204);

			expect(await pendingChange(agent)).toBeNull();
			const response = await verifyChange(agent, {token, email: newEmailAddress}).expect(400);
			expect(response.body.message).toBe(EMAIL_INVALID_TOKEN);
			await expectAccountEmail(accountEmail);
			await agent.delete('/auth/change-email').set('Origin', webOrigin).expect(204);
		});

		it('answers a cancel sent while a confirmation is checking the link once the change is made', async () => {
			const app = getApp();
			const accounts = app.get(AccountService);
			const account = await accounts.findByEmail(accountEmail);
			let release!: () => void;
			let entered!: () => void;
			const enteredValidation = new Promise<void>((resolve) => {
				entered = resolve;
			});
			const continueValidation = new Promise<void>((resolve) => {
				release = resolve;
			});
			const emailExists = accounts.emailExists.bind(accounts);
			const spy = jest.spyOn(accounts, 'emailExists').mockImplementationOnce(async (email) => {
				const exists = await emailExists(email);
				entered();
				await continueValidation;
				return exists;
			});
			try {
				const confirming = app.get(EmailVerifierService).verifyEmailChange(account!, token, newEmailAddress);
				await enteredValidation;
				const cancelling = agent
					.delete('/auth/change-email')
					.set('Origin', webOrigin)
					.then(({status}) => status);

				expect(
					await waitFor(
						() => lockWaits(app.get(DataSource)),
						(waiting) => waiting === 1,
					),
				).toBe(1);
				release();
				await confirming;
				expect(await cancelling).toBe(204);
				accountEmail = newEmailAddress;
				await expectAccountEmail(newEmailAddress);
				expect(await pendingChange(agent)).toBeNull();
			} finally {
				release();
				spy.mockRestore();
			}
		});

		it.each(REJECTED_ORIGINS)(
			'refuses to cancel the change with a %s Origin and keeps its link',
			async (_kind, origin) => {
				const cancel = agent.delete('/auth/change-email');
				if (origin === undefined) cancel.unset('Origin');
				else cancel.set('Origin', origin);
				await cancel.expect(403);

				expect(await pendingChange(agent)).toMatchObject({email: newEmailAddress});
				await verifyChange(agent, {token, email: newEmailAddress}).expect(200);
				accountEmail = newEmailAddress;
			},
		);

		it('should fail with 400 Bad Request for an invalid token', async () => {
			const response = await verifyChange(agent, {token: randomUUID(), email: newEmailAddress}).expect(400);
			expect(response.body.message).toBe(EMAIL_INVALID_TOKEN);
		});

		it('should fail with 400 Bad Request if the token has already been used', async () => {
			const dto = {token, email: newEmailAddress};
			await verifyChange(agent, dto).expect(200);
			accountEmail = newEmailAddress;

			const agentWithNewEmail = await loginAgent(httpServer, newEmailAddress, EMAIL_CHANGE_ACCOUNT_PASSWORD);
			const response = await verifyChange(agentWithNewEmail, dto).expect(400);
			expect(response.body.message).toBe(EMAIL_INVALID_TOKEN);
		});

		it.each([
			['an invalid token (not UUID)', {token: '12345'}],
			['a missing token', {}],
		])('should fail with 400 Bad Request for %s', async (_case, body) => {
			const response = await verifyChange(agent, body).expect(400);
			expectValidationMessage(response, /token must be a UUID/i);
		});

		it('should reject an older link once a newer change has been requested', async () => {
			const newerEmail = uniqueEmail();
			await requestChange(agent, {newEmail: newerEmail, currentPassword: EMAIL_CHANGE_ACCOUNT_PASSWORD}).expect(
				200,
			);
			const newerToken = await EmailUtils.getToken(newerEmail, mailpitApiUrl);

			const response = await verifyChange(agent, {token, email: newEmailAddress}).expect(400);
			expect(response.body.message).toBe(EMAIL_INVALID_TOKEN);
			await expectAccountEmail(accountEmail);

			await verifyChange(agent, {token: newerToken, email: newerEmail}).expect(200);
			await expectAccountEmail(newerEmail);
			accountEmail = newerEmail;
		});

		it("should not let another account redeem this account's link", async () => {
			const otherAccount = await createVerifiedAccount(httpServer, mailpitApiUrl);

			const response = await verifyChange(otherAccount.agent, {token, email: newEmailAddress}).expect(400);
			expect(response.body.message).toBe(EMAIL_INVALID_TOKEN);
			const otherMe = await otherAccount.agent.get('/accounts/me').expect(200);
			expect(otherMe.body.email).toBe(otherAccount.credentials.email);

			await verifyChange(agent, {token, email: newEmailAddress}).expect(200);
			await expectAccountEmail(newEmailAddress);
			accountEmail = newEmailAddress;
		});

		it('should reject a link whose email does not match the requested one', async () => {
			const response = await verifyChange(agent, {
				token,
				email: uniqueEmail(),
			}).expect(400);
			expect(response.body.message).toBe(EMAIL_INVALID_TOKEN);
			await expectAccountEmail(accountEmail);
		});

		it('lets one of two accounts confirming the same address at once take it, and refuses the other', async () => {
			const otherAccount = await createVerifiedAccount(httpServer, mailpitApiUrl);
			await requestChange(otherAccount.agent, {
				newEmail: newEmailAddress,
				currentPassword: otherAccount.credentials.password,
			}).expect(200);
			const otherToken = await EmailUtils.getToken(newEmailAddress, mailpitApiUrl);

			const responses = await Promise.all([
				verifyChange(agent, {token, email: newEmailAddress}),
				verifyChange(otherAccount.agent, {token: otherToken, email: newEmailAddress}),
			]);

			expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
			const refused = responses.find((response) => response.status === 400);
			expect(refused?.body.message).toBe(EMAIL_INVALID_TOKEN);
			if (responses[0].status === 200) accountEmail = newEmailAddress;
		});

		it('refuses a link whose address another account has taken since', async () => {
			// Another verified account requests the same target email and verifies it first.
			const otherAccount = await createVerifiedAccount(httpServer, mailpitApiUrl);
			await requestChange(otherAccount.agent, {
				newEmail: newEmailAddress,
				currentPassword: otherAccount.credentials.password,
			}).expect(200);
			const otherToken = await EmailUtils.getToken(newEmailAddress, mailpitApiUrl);
			expect(otherToken).not.toEqual(token);
			await verifyChange(otherAccount.agent, {token: otherToken, email: newEmailAddress}).expect(200);

			const response = await verifyChange(agent, {token, email: newEmailAddress}).expect(400);
			expect(response.body.message).toBe(EMAIL_INVALID_TOKEN);
			await expectAccountEmail(accountEmail);
		});
	});
});
