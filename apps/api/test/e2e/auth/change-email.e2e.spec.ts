import {AUTH_ERROR_MESSAGES, TOO_MANY_REQUESTS_CODE} from '@wisp/contracts';
import type {PendingEmailChange} from '@wisp/contracts';
import ms from 'ms';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import {DataSource} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {EmailService} from '@core/email/email.service';
import {Account} from '@modules/account/account.entity';
import {emailChangeKey} from '@modules/account/auth-secret-keys';
import {EMAIL_CHANGED_SUBJECT} from '@modules/account/security-email.service';
import {EmailLimitsService} from '@modules/auth/services/email-limits.service';
import {
	EMAIL_CHANGE_ATTEMPT_SUBJECT,
	EMAIL_CHANGE_VERIFICATION_SUBJECT,
} from '@modules/auth/services/email-verifier.service';

import {getApp, loginAgent, webOrigin, withRequestLimitsE2e} from '../../setup/e2e.setup';
import {UUID_REGEX} from '../../types/regex.constants';
import {expectValidationMessage, stopListening, uniqueEmail, uniquePassword} from '../../utils/auth-utils';
import {EmailUtils, FIREFOX_ON_LINUX, MAILPIT_API_URL, SECURITY_EMAIL_TIME_ZONE} from '../../utils/email-utils';
import {holdEmails} from '../../utils/held-emails';
import {listenOnLoopback} from '../../utils/http-server';
import {TestOwner, createOwner} from '../../utils/owner';
import {holdRedisCommand} from '../../utils/redis-hold';
import {waitForLocks} from '../../utils/wait-utils';

const EMAIL_CHANGE_LINK_INVALID = {
	statusCode: 400,
	code: 'email_change_link_invalid',
	message: AUTH_ERROR_MESSAGES.email_change_link_invalid,
};

const TEST_WEB_BASE_URL = 'https://app.example.test';
const TEST_SIBLING_ORIGIN = 'https://evil.example.test';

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
	let webUrl: string;
	let emailVerificationExpiration: string;
	let httpServer: Server;

	beforeAll(() => {
		const config = getApp().get(ConfigurationService);
		webUrl = config.get('WEB_BASE_URL');
		emailVerificationExpiration = config.get('EMAIL_VERIFICATION_EXPIRATION');
		httpServer = getApp().getHttpServer();
	});

	afterEach(async () => {
		jest.restoreAllMocks();
		await stopListening(httpServer);
	});

	function sendWithOrigin(test: request.Test, origin: string | undefined, body: object) {
		if (origin === undefined) test.unset('Origin');
		else test.set('Origin', origin);
		return test.type('form').send(body);
	}

	function requestChange({agent, credentials}: TestOwner, body: object) {
		return agent.post('/auth/change-email/request').send({currentPassword: credentials.password, ...body});
	}

	async function useUpPlaces({id}: TestOwner, newEmail: string, count: number) {
		for (let used = 0; used < count; used++) await getApp().get(EmailLimitsService).takeEmailChange(id, newEmail);
	}

	function verifyChange({agent}: TestOwner, body: object) {
		return agent.post('/auth/change-email/verify').send(body);
	}

	it('has no route that checks whether an address is taken', async () => {
		const {agent, credentials} = await createOwner();

		await agent.head(`/auth/change-email/check?email=${encodeURIComponent(credentials.email)}`).expect(404);
	});

	describe('POST /auth/change-email/request', () => {
		it('should send a verification email to the new email address for a verified account', async () => {
			const owner = await createOwner();
			const newEmail = uniqueEmail();

			await requestChange(owner, {newEmail}).expect(204);

			const verificationEmail = await EmailUtils.findEmailByRecipient(newEmail, MAILPIT_API_URL);
			const body = EmailUtils.normalizeEmailText(verificationEmail?.Text);
			const token = EmailUtils.extractToken(body);

			expect(verificationEmail?.To[0].Address).toEqual(newEmail);
			expect(verificationEmail?.Subject).toBe(EMAIL_CHANGE_VERIFICATION_SUBJECT);
			expect(webUrl).toBe(TEST_WEB_BASE_URL);
			expect(body).toBe(EmailUtils.getVerifyNewEmailBody(newEmail, webUrl, token, emailVerificationExpiration));
			expect(token).toMatch(UUID_REGEX);
		});

		it.each(REJECTED_ORIGINS)(
			'should reject an email change request with a %s Origin before sending email',
			async (_kind, origin) => {
				const {agent, credentials} = await createOwner();
				const attackerEmail = `takeover-${randomUUID()}@attacker.example.test`;

				await sendWithOrigin(agent.post('/auth/change-email/request'), origin, {
					newEmail: attackerEmail,
					currentPassword: credentials.password,
				}).expect(403);

				expect(await EmailUtils.findEmailByRecipient(attackerEmail, MAILPIT_API_URL)).toBeUndefined();
			},
		);

		it('should send the verification link to the normalized new email', async () => {
			const newEmail = uniqueEmail();

			await requestChange(await createOwner(), {newEmail: ` ${newEmail.toUpperCase()} `}).expect(204);

			const verificationEmail = await EmailUtils.findEmailByRecipient(newEmail, MAILPIT_API_URL);
			expect(verificationEmail?.To[0].Address).toBe(newEmail);
		});

		it('answers a taken address like a free one, tells its owner, and sends no link', async () => {
			const owner = await createOwner();
			const {credentials: taken} = await createOwner();
			const existingEmail = taken.email;
			await EmailUtils.clearEmails(MAILPIT_API_URL);
			await requestChange(owner, {newEmail: uniqueEmail()}).expect(204);

			await requestChange(owner, {newEmail: existingEmail.toUpperCase()}).expect(204);

			const emails = await EmailUtils.findEmailsByRecipient(existingEmail, MAILPIT_API_URL);
			expect(emails.map((email) => email.Subject)).toEqual([EMAIL_CHANGE_ATTEMPT_SUBJECT]);
			const notice = await EmailUtils.findEmailByRecipient(existingEmail, MAILPIT_API_URL);
			expect(EmailUtils.normalizeEmailText(notice?.Text)).toBe(
				EmailUtils.getEmailChangeAttemptBody(existingEmail, webUrl),
			);
		});

		it('gives the same replies for a free and a taken address: request, reading, asking again, a wrong link and cancelling', async () => {
			const taken = (await createOwner()).credentials.email;
			const lifetimeMs = ms(emailVerificationExpiration as ms.StringValue);

			async function repliesFor(newEmail: string) {
				const owner = await createOwner();
				await requestChange(owner, {newEmail: uniqueEmail()}).expect(204);
				const cookiesOf = ({headers}: request.Response) =>
					[headers['set-cookie'] ?? []].flat().map((cookie) => cookie.split('=')[0]);
				const replyOf = (response: request.Response) => ({
					status: response.status,
					body: response.body as unknown,
					cookies: cookiesOf(response),
				});
				const read = async () => {
					const response = await owner.agent.get('/auth/change-email').expect(200);
					const {pending} = response.body as PendingEmailChange;
					const endsIn = pending && Date.parse(pending.expiresAt) - Date.now();
					return {
						...replyOf(response),
						body: pending && {
							fields: Object.keys(pending).sort(),
							isForThisAddress: pending.email === newEmail,
							isFresh: endsIn! > lifetimeMs - 60_000 && endsIn! <= lifetimeMs,
						},
					};
				};
				return [
					replyOf(await requestChange(owner, {newEmail})),
					await read(),
					replyOf(await requestChange(owner, {newEmail})),
					await read(),
					replyOf(await verifyChange(owner, {token: randomUUID(), email: newEmail})),
					await read(),
					replyOf(await owner.agent.delete('/auth/change-email').set('Origin', webOrigin())),
					await read(),
				];
			}

			const forFree = await repliesFor(uniqueEmail());
			expect(forFree[1].body).toEqual({
				fields: ['email', 'expiresAt'],
				isForThisAddress: true,
				isFresh: true,
			});
			expect(forFree.at(-1)!.body).toBeNull();
			expect(await repliesFor(taken)).toEqual(forFree);
		});

		it('takes five requests an hour from one account and five in 24 hours for one address, whoever asks and whether it is taken', () =>
			withRequestLimitsE2e(async () => {
				let clockOffsetMs = 0;
				const realNow = Date.now.bind(Date);
				jest.spyOn(Date, 'now').mockImplementation(() => realNow() + clockOffsetMs);
				const owners = [await createOwner(), await createOwner()];
				const free = uniqueEmail();
				const taken = (await createOwner()).credentials.email;
				const ask = (index: number, newEmail: string) => requestChange(owners[index], {newEmail});

				await useUpPlaces(owners[0], free, 2);
				await useUpPlaces(owners[0], taken, 2);
				await ask(0, free).expect(204);
				expect((await ask(0, uniqueEmail()).expect(429)).body).toMatchObject({
					code: TOO_MANY_REQUESTS_CODE,
					message: 'Too many requests. Try again in about 1 hour.',
				});

				clockOffsetMs = 60 * 60_000 + 1000;
				await useUpPlaces(owners[0], free, 1);
				await ask(0, free.toUpperCase()).expect(204);
				await useUpPlaces(owners[1], taken, 2);
				await ask(1, taken).expect(204);
				for (const {body} of [await ask(1, free).expect(429), await ask(0, taken).expect(429)])
					expect(body.message).toBe('Too many requests. Try again in about 23 hours.');
			}));

		it('counts nothing for an address named without a session or with a wrong password, and a refused request uses none of the account’s five', () =>
			withRequestLimitsE2e(async () => {
				const owners = [await createOwner(), await createOwner()];
				const newEmail = uniqueEmail();
				await useUpPlaces(owners[0], newEmail, 4);

				await request(httpServer)
					.post('/auth/change-email/request')
					.set('Origin', webOrigin())
					.send({newEmail, currentPassword: 'example-password'})
					.expect(401);
				await requestChange(owners[1], {newEmail, currentPassword: 'wrong-password'}).expect(401);
				await requestChange(owners[0], {newEmail}).expect(204);

				await useUpPlaces(owners[1], uniqueEmail(), 4);
				await requestChange(owners[1], {newEmail}).expect(429);
				await requestChange(owners[1], {newEmail: uniqueEmail()}).expect(204);
			}));

		it('answers a free and a taken address alike, without waiting for the email', async () => {
			const owner = await createOwner();
			const taken = (await createOwner()).credentials.email;
			const emails = holdEmails();
			try {
				for (const newEmail of [uniqueEmail(), taken]) await requestChange(owner, {newEmail}).expect(204);
			} finally {
				emails.fail();
			}
		});

		it('should refuse a wrong password with 401 before sending email', async () => {
			const owner = await createOwner();
			const newEmail = `takeover-${randomUUID()}@attacker.example.test`;

			const response = await requestChange(owner, {newEmail, currentPassword: 'wrong-password'}).expect(401);
			expect(response.body).toMatchObject({
				code: 'invalid_password',
				message: AUTH_ERROR_MESSAGES.invalid_password,
			});

			expect(await EmailUtils.findEmailByRecipient(newEmail, MAILPIT_API_URL)).toBeUndefined();
			await owner.agent.get('/accounts/me').expect(200);
		});

		it.each([
			['newEmail is not a valid email format', {newEmail: 'not-an-email'}, /newEmail: Must be an email address/],
			['newEmail is missing', {}, /newEmail: Invalid input: expected string, received undefined/],
			[
				'currentPassword is missing',
				{newEmail: 'missing-password@example.test', currentPassword: undefined},
				/currentPassword: Invalid input: expected string, received undefined/,
			],
		])('should fail with 400 Bad Request if %s', async (_case, body, message) => {
			const response = await requestChange(await createOwner(), body).expect(400);
			expectValidationMessage(response, message);
		});
	});

	describe('POST /auth/change-email/verify', () => {
		async function startChange() {
			const owner = await createOwner();
			const newEmail = uniqueEmail();
			return {owner, newEmail, token: await requestLink(owner, newEmail)};
		}

		async function requestLink(owner: TestOwner, newEmail: string) {
			await requestChange(owner, {newEmail}).expect(204);
			return EmailUtils.getToken(newEmail, MAILPIT_API_URL);
		}

		async function expectAccountEmail({agent}: TestOwner, email: string) {
			const meResponse = await agent.get('/accounts/me').expect(200);
			expect(meResponse.body.email).toBe(email);
		}

		async function pendingChange({agent}: TestOwner) {
			return ((await agent.get('/auth/change-email').expect(200)).body as PendingEmailChange).pending;
		}

		async function confirmHeldAtLinkCheck({owner, newEmail, token}: Awaited<ReturnType<typeof startChange>>) {
			await listenOnLoopback();
			const key = emailChangeKey(
				getApp().get(ConfigurationService).get('EMAIL_VERIFICATION_REDIS_KEY'),
				owner.id,
			);
			const check = holdRedisCommand('get', ([read]) => read === key);
			const confirming = verifyChange(owner, {token, email: newEmail}).then(({status}) => status);
			await check.reached;
			return {confirming, release: check.release};
		}

		const requestWaitsOnLock = () => waitForLocks(getApp().get(DataSource), 1);

		it('should change the email with a valid token and end the reset link sent to the old address', async () => {
			const {owner, newEmail, token} = await startChange();
			const previousEmail = owner.credentials.email;
			await owner.agent.patch('/accounts/me').send({timeZone: SECURITY_EMAIL_TIME_ZONE}).expect(200);
			await request(httpServer)
				.post('/auth/reset-password/request')
				.set('Origin', webOrigin())
				.send({email: previousEmail})
				.expect(204);
			const resetToken = await EmailUtils.getToken(previousEmail, MAILPIT_API_URL);

			const pending = await pendingChange(owner);
			expect(pending).toEqual({email: newEmail, expiresAt: expect.any(String)});
			const expiresIn = Date.parse(pending!.expiresAt) - Date.now();
			expect(expiresIn).toBeGreaterThan(0);
			expect(expiresIn).toBeLessThanOrEqual(ms(emailVerificationExpiration as ms.StringValue));

			const changedFrom = Date.now();
			await verifyChange(owner, {token, email: newEmail}).set('User-Agent', FIREFOX_ON_LINUX).expect(204);

			await expectAccountEmail(owner, newEmail);
			expect(await pendingChange(owner)).toBeNull();
			const resetResponse = await request(httpServer)
				.post('/auth/reset-password/verify')
				.set('Origin', webOrigin())
				.send({token: resetToken, newPassword: uniquePassword()})
				.expect(400);
			expect(resetResponse.body.message).toBe(AUTH_ERROR_MESSAGES.invalid_token);

			const notice = await EmailUtils.findEmailByRecipient(previousEmail, MAILPIT_API_URL, EMAIL_CHANGED_SUBJECT);
			expect(EmailUtils.normalizeEmailText(notice?.Text)).toBe(
				EmailUtils.getEmailChangedBody(
					previousEmail,
					newEmail,
					webUrl,
					EmailUtils.expectMomentLineSince(notice?.Text, changedFrom, 'Firefox on Linux'),
				),
			);
		});

		it('should preserve a new request made during an in-flight confirmation', async () => {
			const change = await startChange();
			const {owner} = change;
			const newerEmail = uniqueEmail();
			const confirmation = await confirmHeldAtLinkCheck(change);
			const requesting = requestChange(owner, {newEmail: newerEmail}).then(({status}) => status);
			await requestWaitsOnLock();
			confirmation.release();

			expect(await confirmation.confirming).toBe(204);
			expect(await requesting).toBe(204);
			const newerToken = await EmailUtils.getToken(newerEmail, MAILPIT_API_URL);
			await verifyChange(owner, {token: newerToken, email: newerEmail}).expect(204);
			await expectAccountEmail(owner, newerEmail);
		});

		it('leaves no pending change and sends no email when the address asked for became the account’s own in an in-flight confirmation', async () => {
			const change = await startChange();
			const {owner, newEmail} = change;
			await EmailUtils.clearEmails(MAILPIT_API_URL);
			const {confirming, release} = await confirmHeldAtLinkCheck(change);
			const asking = requestChange(owner, {newEmail}).then(({status}) => status);
			await requestWaitsOnLock();
			release();

			expect(await Promise.all([confirming, asking])).toEqual([204, 204]);
			expect(await pendingChange(owner)).toBeNull();
			expect(await EmailUtils.findEmailsByRecipient(newEmail, MAILPIT_API_URL)).toEqual([]);
		});

		it('should consume a token only once under concurrent confirmations', async () => {
			const {owner, newEmail, token} = await startChange();
			await listenOnLoopback();
			const responses = await Promise.all([
				verifyChange(owner, {token, email: newEmail}),
				verifyChange(owner, {token, email: newEmail}),
			]);
			expect(responses.map((response) => response.status).sort()).toEqual([204, 400]);
			await expectAccountEmail(owner, newEmail);
		});

		it('should report success if the old-address notice cannot be queued after the change', async () => {
			const {owner, newEmail, token} = await startChange();
			jest.spyOn(getApp().get(EmailService), 'send').mockRejectedValueOnce(new Error('Queue unavailable'));

			await verifyChange(owner, {token, email: newEmail}).expect(204);

			await expectAccountEmail(owner, newEmail);
		});

		it('should not notify the old address when verification fails', async () => {
			const {owner, newEmail} = await startChange();
			await verifyChange(owner, {token: randomUUID(), email: newEmail}).expect(400);

			expect(
				await EmailUtils.findEmailByRecipient(owner.credentials.email, MAILPIT_API_URL, EMAIL_CHANGED_SUBJECT),
			).toBeUndefined();
		});

		it.each(REJECTED_ORIGINS)(
			'should reject email verification with a %s Origin without changing the email or consuming its token',
			async (_kind, origin) => {
				const {owner, newEmail, token} = await startChange();
				await sendWithOrigin(owner.agent.post('/auth/change-email/verify'), origin, {
					token,
					email: newEmail,
				}).expect(403);
				await expectAccountEmail(owner, owner.credentials.email);

				await verifyChange(owner, {token, email: newEmail}).expect(204);
				await expectAccountEmail(owner, newEmail);
			},
		);

		it('cancels a change waiting for confirmation, shown only to its owner: its link stops working and the address stays', async () => {
			const {owner, newEmail, token} = await startChange();
			const otherAccount = await createOwner();
			expect(await pendingChange(otherAccount)).toBeNull();
			await otherAccount.agent.delete('/auth/change-email').set('Origin', webOrigin()).expect(204);
			expect(await pendingChange(owner)).toMatchObject({email: newEmail});

			await owner.agent.delete('/auth/change-email').set('Origin', webOrigin()).expect(204);

			expect(await pendingChange(owner)).toBeNull();
			const response = await verifyChange(owner, {token, email: newEmail}).expect(400);
			expect(response.body).toEqual(EMAIL_CHANGE_LINK_INVALID);
			await expectAccountEmail(owner, owner.credentials.email);
			await owner.agent.delete('/auth/change-email').set('Origin', webOrigin()).expect(204);
		});

		it('answers a cancel sent while a confirmation is checking the link once the change is made', async () => {
			const change = await startChange();
			const {owner, newEmail} = change;
			const accounts = getApp().get(DataSource).getRepository(Account);
			const confirmation = await confirmHeldAtLinkCheck(change);
			const cancelling = owner.agent
				.delete('/auth/change-email')
				.then(async ({status}) => ({status, changed: await accounts.existsBy({email: newEmail})}));
			await requestWaitsOnLock();
			confirmation.release();

			expect(await confirmation.confirming).toBe(204);
			expect(await cancelling).toEqual({status: 204, changed: true});
			expect(await pendingChange(owner)).toBeNull();
		});

		it.each(REJECTED_ORIGINS)(
			'refuses to cancel the change with a %s Origin and keeps its link',
			async (_kind, origin) => {
				const {owner, newEmail, token} = await startChange();
				const cancel = owner.agent.delete('/auth/change-email');
				if (origin === undefined) cancel.unset('Origin');
				else cancel.set('Origin', origin);
				await cancel.expect(403);

				expect(await pendingChange(owner)).toMatchObject({email: newEmail});
				await verifyChange(owner, {token, email: newEmail}).expect(204);
			},
		);

		it('should fail with 400 Bad Request for an invalid token', async () => {
			const {owner, newEmail} = await startChange();
			const response = await verifyChange(owner, {token: randomUUID(), email: newEmail}).expect(400);
			expect(response.body).toEqual(EMAIL_CHANGE_LINK_INVALID);
		});

		it('should fail with 400 Bad Request if the token has already been used', async () => {
			const {owner, newEmail, token} = await startChange();
			const dto = {token, email: newEmail};
			await verifyChange(owner, dto).expect(204);

			const agent = await loginAgent(httpServer, newEmail, owner.credentials.password);
			const response = await verifyChange({...owner, agent}, dto).expect(400);
			expect(response.body).toEqual(EMAIL_CHANGE_LINK_INVALID);
		});

		it.each([
			['an invalid token (not UUID)', {token: '12345'}, /token: Invalid UUID/],
			['a missing token', {}, /token: Invalid input: expected string, received undefined/],
		])('should fail with 400 Bad Request for %s', async (_case, body, message) => {
			const response = await verifyChange(await createOwner(), body).expect(400);
			expectValidationMessage(response, message);
		});

		it('should reject an older link once a newer change has been requested', async () => {
			const {owner, newEmail, token} = await startChange();
			const newerEmail = uniqueEmail();
			const newerToken = await requestLink(owner, newerEmail);

			const response = await verifyChange(owner, {token, email: newEmail}).expect(400);
			expect(response.body).toEqual(EMAIL_CHANGE_LINK_INVALID);
			await expectAccountEmail(owner, owner.credentials.email);

			await verifyChange(owner, {token: newerToken, email: newerEmail}).expect(204);
			await expectAccountEmail(owner, newerEmail);
		});

		it("should not let another account redeem this account's link", async () => {
			const {owner, newEmail, token} = await startChange();
			const otherAccount = await createOwner();

			const response = await verifyChange(otherAccount, {token, email: newEmail}).expect(400);
			expect(response.body).toEqual(EMAIL_CHANGE_LINK_INVALID);
			const otherMe = await otherAccount.agent.get('/accounts/me').expect(200);
			expect(otherMe.body.email).toBe(otherAccount.credentials.email);

			await verifyChange(owner, {token, email: newEmail}).expect(204);
			await expectAccountEmail(owner, newEmail);
		});

		it('should reject a link whose email does not match the requested one', async () => {
			const {owner, token} = await startChange();
			const response = await verifyChange(owner, {token, email: uniqueEmail()}).expect(400);
			expect(response.body).toEqual(EMAIL_CHANGE_LINK_INVALID);
			await expectAccountEmail(owner, owner.credentials.email);
		});

		it('lets one of two accounts confirming the same address at once take it, and refuses the other', async () => {
			const {owner, newEmail, token} = await startChange();
			const otherAccount = await createOwner();
			const otherToken = await requestLink(otherAccount, newEmail);
			await listenOnLoopback();

			const responses = await Promise.all([
				verifyChange(owner, {token, email: newEmail}),
				verifyChange(otherAccount, {token: otherToken, email: newEmail}),
			]);

			expect(responses.map((response) => response.status).sort()).toEqual([204, 400]);
			const refused = responses.find((response) => response.status === 400);
			expect(refused?.body).toEqual(EMAIL_CHANGE_LINK_INVALID);
		});

		it('refuses a link whose address another account has taken since', async () => {
			const {owner, newEmail, token} = await startChange();
			const otherAccount = await createOwner();
			const otherToken = await requestLink(otherAccount, newEmail);
			expect(otherToken).not.toEqual(token);
			await verifyChange(otherAccount, {token: otherToken, email: newEmail}).expect(204);

			const response = await verifyChange(owner, {token, email: newEmail}).expect(400);
			expect(response.body).toEqual(EMAIL_CHANGE_LINK_INVALID);
			await expectAccountEmail(owner, owner.credentials.email);
		});
	});
});
