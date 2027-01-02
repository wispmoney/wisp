import {type SignUpRequest, TOO_MANY_REQUESTS_CODE, type TooManyRequestsError} from '@wisp/contracts';
import Redis from 'ioredis';
import {Server} from 'node:net';
import request from 'supertest';
import {DataSource} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {DEFAULT_WINDOW} from '@core/rate-limit/rate-limit.module';
import {REDIS} from '@core/redis/redis.constants';
import {sessionGenerationKey} from '@core/session/session.service';
import {ACCOUNT_CLEANUP_QUEUE, DELETE_UNCONFIRMED_ACCOUNTS_JOB} from '@modules/account/account-cleanup-queue.constants';
import {Account} from '@modules/account/account.entity';
import {hashSecret} from '@modules/account/auth-secret-keys';
import {SIGNUP_CODE_MAX_ATTEMPTS, SIGN_UP_ATTEMPT_SUBJECT} from '@modules/auth/services/email-verifier.service';

import {UNVERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_EMAIL} from '../../../scripts/seed-data/seed.constants';
import {
	EMAIL_FROM_E2E,
	EMAIL_REPLY_TO_E2E,
	configureEmailSenderE2e,
	endRequestWindowsE2e,
	getApp,
	getSessionCookie,
	loginAgent,
	webOrigin,
	withRequestLimitsE2e,
} from '../../setup/e2e.setup';
import {
	createAccountCredentials,
	expectValidationMessage,
	startLoginPausedAfterPasswordCheck,
	stopListening,
	uniqueEmail,
	uniquePassword,
} from '../../utils/auth-utils';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {holdEmails} from '../../utils/held-emails';
import {listenOnLoopback} from '../../utils/http-server';
import {runJob} from '../../utils/job-utils';
import {createOwner} from '../../utils/owner';
import {failRedisWrites, holdRedisCommand, sessionKeyPrefix} from '../../utils/redis-hold';
import {waitFor, waitForLocks} from '../../utils/wait-utils';

const VERIFICATION_CODE_INVALID = {
	statusCode: 400,
	code: 'verification_code_invalid',
	message: 'The code or password is wrong, or the code has expired. Check both, or ask for a new code.',
};

configureEmailSenderE2e();

describe('AuthController - Signup', () => {
	let mailpitApiUrl: string;
	let webUrl: string;
	let emailVerificationExpiration: string;
	let httpServer: Server;
	let storedAccount: (email: string) => Promise<Account>;

	beforeAll(async () => {
		const app = getApp();
		const config = app.get(ConfigurationService);
		mailpitApiUrl = MAILPIT_API_URL;
		webUrl = config.get('WEB_BASE_URL');
		emailVerificationExpiration = config.get('EMAIL_VERIFICATION_EXPIRATION');

		httpServer = app.getHttpServer();
		const accounts = app.get(DataSource).getRepository(Account);
		storedAccount = (email) => accounts.findOneByOrFail({email: email.toLowerCase()});
	});

	function signUp(body: object) {
		return request(httpServer).post('/auth/signup').set('Origin', webOrigin()).send(body);
	}

	beforeEach(async () => {
		await EmailUtils.clearEmails(mailpitApiUrl);
	});

	async function expectWelcomeEmail(email: string) {
		const welcomeEmail = await EmailUtils.findEmailByRecipient(email, mailpitApiUrl);
		expect(welcomeEmail).toBeDefined();

		const body = EmailUtils.normalizeEmailText(welcomeEmail?.Text);
		const code = EmailUtils.extractCode(body);

		expect(welcomeEmail?.To[0].Address).toEqual(email);
		expect(welcomeEmail?.From).toEqual({Name: EMAIL_FROM_E2E.name, Address: EMAIL_FROM_E2E.address});
		expect(welcomeEmail?.ReplyTo).toEqual([{Name: '', Address: EMAIL_REPLY_TO_E2E}]);
		expect(welcomeEmail?.Subject).toBe('Confirm your email for Wisp');
		const images = welcomeEmail?.HTML.match(/<img\b[^>]*>/g) ?? [];
		expect(images).toHaveLength(1);
		expect(images[0]).toContain(`src="${webUrl}/email-header.png"`);
		expect(images[0]).toContain('alt="Wisp"');
		expect(images[0]).toMatch(/width="\d+"[^>]*height="\d+"|height="\d+"[^>]*width="\d+"/);
		expect(welcomeEmail?.HTML).toContain(`href="${webUrl}/help#official-addresses"`);
		expect(body).toEqual(EmailUtils.getWelcomeEmailBody(email, webUrl, code, emailVerificationExpiration));
	}

	describe('POST /auth/signup', () => {
		it('answers a new, an unconfirmed and a confirmed address alike, without a session', async () => {
			const unconfirmed = createAccountCredentials();
			await signUp(unconfirmed);
			const confirmed = await createOwner();
			await EmailUtils.clearEmails(mailpitApiUrl);

			const replies = await Promise.all(
				[createAccountCredentials().email, unconfirmed.email, confirmed.credentials.email.toUpperCase()].map(
					(email) => signUp({email, password: uniquePassword()}),
				),
			);

			for (const reply of replies) {
				expect(reply.status).toBe(204);
				expect(reply.headers['set-cookie']).toBeUndefined();
			}
			await loginAgent(httpServer, confirmed.credentials.email, confirmed.credentials.password);
			await confirmed.agent.get('/accounts/me').expect(200);
			const emails = await EmailUtils.findEmailsByRecipient(confirmed.credentials.email, mailpitApiUrl);
			expect(emails.map((email) => email.Subject)).toEqual([SIGN_UP_ATTEMPT_SUBJECT]);
			const notice = await EmailUtils.findEmailByRecipient(confirmed.credentials.email, mailpitApiUrl);
			expect(EmailUtils.normalizeEmailText(notice?.Text)).toEqual(
				EmailUtils.getSignUpAttemptBody(confirmed.credentials.email, webUrl),
			);
		});

		it('sends each email as a conversation of its own that asks for no automatic reply', async () => {
			const {email, password} = createAccountCredentials();
			await signUp({email, password}).expect(204);
			await signUp({email, password}).expect(204);

			const emails = await EmailUtils.findEmailsByRecipient(email, mailpitApiUrl);
			expect(emails).toHaveLength(2);
			await EmailUtils.expectSeparateConversationsWithoutAutoReplies(emails, mailpitApiUrl);
		});

		it("answers alike when an address turns out to be taken only as its account is saved, and uses one of the day's sign-ups", async () => {
			const email = uniqueEmail();
			const dataSource = getApp().get(DataSource);
			const signUpsToday = async () =>
				Number(
					(
						await dataSource.query<{total: number}[]>(
							'SELECT COALESCE(SUM(count), 0) AS total FROM sign_up_days',
						)
					)[0].total,
				);
			const before = await signUpsToday();
			await listenOnLoopback();
			const saves = dataSource.createQueryRunner();
			try {
				await saves.startTransaction();
				await saves.query('LOCK TABLE "accounts" IN SHARE MODE');
				const replies = [1, 2].map(() =>
					signUp({email, password: uniquePassword()}).then(({status}) => status),
				);
				await waitForLocks(dataSource, replies.length);
				expect(await signUpsToday()).toBe(before + 2);
				await saves.commitTransaction();
				expect(await Promise.all(replies)).toEqual([204, 204]);
			} finally {
				if (saves.isTransactionActive) await saves.rollbackTransaction();
				await saves.release();
				await stopListening(httpServer);
			}

			expect(await dataSource.getRepository(Account).countBy({email})).toBe(1);
			expect(await signUpsToday()).toBe(before + 1);
		});

		it("creates an account from an email and password alone, in the browser's time zone, and sends the welcome email", async () => {
			const signUpDto = {...createAccountCredentials(), timeZone: 'Europe/Lisbon'};
			const signedUpFrom = Date.now();

			await signUp(signUpDto).expect(204);

			const account = await storedAccount(signUpDto.email);
			expect(account.isEmailVerified).toBe(false);
			expect(account.baseCurrency).toBeNull();
			expect(account.timeZone).toBe('Europe/Lisbon');
			expect(account.passwordChangedAt!.getTime()).toBeGreaterThanOrEqual(signedUpFrom);
			expect(account.bankSyncEnabled).toBe(true);
			await expectWelcomeEmail(signUpDto.email);
		});

		it.each<[string, unknown, string]>([
			['no time zone', undefined, 'Europe/Amsterdam'],
			['an unknown time zone', 'Mars/Olympus_Mons', 'Europe/Amsterdam'],
			['a time zone that is not a string', 12345, 'Europe/Amsterdam'],
			['an empty time zone', '', 'Europe/Amsterdam'],
			['a time zone in other casing', 'europe/helsinki', 'Europe/Helsinki'],
			['UTC', 'UTC', 'UTC'],
			["India's time zone", 'Asia/Kolkata', 'Asia/Kolkata'],
			["the old name of Nepal's time zone", 'Asia/Katmandu', 'Asia/Kathmandu'],
		])('should store a supported time zone, or the default, for %s', async (_case, timeZone, expected) => {
			const credentials = createAccountCredentials();
			await signUp({...credentials, timeZone}).expect(204);

			expect((await storedAccount(credentials.email)).timeZone).toBe(expected);
		});

		it.each<[string, Record<string, unknown>, {signUpRef: string | null; signUpReferrer: string | null}]>([
			[
				'a ref and the referring page',
				{ref: 'Example-Newsletter', referrer: 'https://News.Example.com/issue/12?utm=1'},
				{signUpRef: 'example-newsletter', signUpReferrer: 'news.example.com'},
			],
			[
				'a referring host alone',
				{referrer: 'forum.example.org'},
				{signUpRef: null, signUpReferrer: 'forum.example.org'},
			],
			['no tag', {}, {signUpRef: null, signUpReferrer: null}],
			[
				'a ref too long and a referrer that is no address',
				{ref: 'x'.repeat(65), referrer: 'not a host'},
				{signUpRef: null, signUpReferrer: null},
			],
			['tags that are not text', {ref: 42, referrer: ['example.com']}, {signUpRef: null, signUpReferrer: null}],
		])('stores the source tag on the account for %s', async (_case, tag, stored) => {
			const credentials = createAccountCredentials();
			await signUp({...credentials, ...tag}).expect(204);

			expect(await storedAccount(credentials.email)).toMatchObject(stored);
		});

		it('should store the email trimmed and lowercased', async () => {
			const signUpDto = createAccountCredentials();
			await signUp({...signUpDto, email: `  ${signUpDto.email.toUpperCase()} `}).expect(204);

			expect((await storedAccount(signUpDto.email)).email).toBe(signUpDto.email.toLowerCase());
		});

		it.each<[string, Partial<SignUpRequest>, RegExp]>([
			['password is too short', {password: '123'}, /password: Must contain 8 to 255 characters/],
			['email is missing', {email: undefined}, /email: Invalid input: expected string, received undefined/],
			['email is empty', {email: ''}, /email: Must be an email address/],
			['email is not a valid email format', {email: 'not-a-valid-email'}, /email: Must be an email address/],
		])('should fail with 400 Bad Request if %s', async (_case, overrides, message) => {
			const response = await request(httpServer)
				.post('/auth/signup')
				.set('Origin', webOrigin())
				.send({...createAccountCredentials(), ...overrides})
				.expect(400);
			expectValidationMessage(response, message);
		});
	});

	function confirm(email: string, code: string, password: string, verifier = request(httpServer)) {
		return verifier.post('/auth/signup/verify').set('Origin', webOrigin()).send({code, email, password});
	}

	function resend(email: string) {
		return request(httpServer).post('/auth/signup/resend').set('Origin', webOrigin()).send({email});
	}

	describe('POST /auth/signup/resend', () => {
		it('answers every address alike without a session, and sends a code only to an unconfirmed one', async () => {
			const stranger = uniqueEmail();

			for (const email of [stranger, UNVERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_EMAIL]) {
				const reply = await resend(email).expect(204);
				expect(reply.headers['set-cookie']).toBeUndefined();
			}

			await expectWelcomeEmail(UNVERIFIED_ACCOUNT_EMAIL);
			expect(await EmailUtils.findEmailByRecipient(VERIFIED_ACCOUNT_EMAIL, mailpitApiUrl)).toBeUndefined();
			expect(await EmailUtils.findEmailByRecipient(stranger, mailpitApiUrl)).toBeUndefined();
		});
	});

	it("has no route that changes a sign-up's address", async () => {
		await request(httpServer)
			.post('/auth/signup/change-email')
			.set('Origin', webOrigin())
			.send({email: uniqueEmail()})
			.expect(404);
	});

	describe('POST /auth/signup/verify', () => {
		let verificationCode: string;
		let accountCredentials: SignUpRequest;

		beforeEach(async () => {
			accountCredentials = createAccountCredentials();
			await signUp(accountCredentials).expect(204);
			verificationCode = await EmailUtils.getVerificationCode(accountCredentials.email, mailpitApiUrl);
			await EmailUtils.clearEmails(mailpitApiUrl);
		});

		function verify(code: string, password = accountCredentials.password, verifier = request(httpServer)) {
			return confirm(accountCredentials.email, code, password, verifier);
		}

		it('confirms the address with the code and the sign-up password, and signs in', async () => {
			const agent = request.agent(httpServer);

			const response = await verify(verificationCode, accountCredentials.password, agent).expect(200);

			expect(response.body).toMatchObject({email: accountCredentials.email, isEmailVerified: true});
			expect(response.body.password).toBeUndefined();
			expect(getSessionCookie(response)).toBeDefined();
			const me = await agent.get('/accounts/me').set('Origin', webOrigin()).expect(200);
			expect(me.body).toMatchObject({id: response.body.id, isEmailVerified: true});
		});

		it('verifies with a resent code once the earlier code has stopped working', async () => {
			await resend(accountCredentials.email).expect(204);

			const resendCode = await EmailUtils.getVerificationCode(accountCredentials.email, mailpitApiUrl);
			expect(resendCode).not.toEqual(verificationCode);
			const oldCodeResponse = await verify(verificationCode).expect(400);
			expect(oldCodeResponse.body).toEqual(VERIFICATION_CODE_INVALID);

			await verify(resendCode).expect(200);
		});

		it.each<[string, () => [string, string]]>([
			['a wrong code', () => ['000000', accountCredentials.password]],
			['a wrong password', () => [verificationCode, uniquePassword()]],
		])('refuses %s without signing in', async (_case, attempt) => {
			const response = await verify(...attempt()).expect(400);

			expect(response.body).toEqual(VERIFICATION_CODE_INVALID);
			expect(getSessionCookie(response)).toBeUndefined();
		});

		it(`locks the code after ${SIGNUP_CODE_MAX_ATTEMPTS} wrong codes or passwords until a new one is sent`, async () => {
			const wrongCode = verificationCode === '000000' ? '111111' : '000000';
			for (let attempt = 0; attempt < SIGNUP_CODE_MAX_ATTEMPTS; attempt++) {
				if (attempt % 2 === 0) await verify(wrongCode).expect(400);
				else await verify(verificationCode, uniquePassword()).expect(400);
			}

			const lockedResponse = await verify(verificationCode).expect(400);
			expect(lockedResponse.body).toEqual(VERIFICATION_CODE_INVALID);

			await resend(accountCredentials.email).expect(204);
			await verify(await EmailUtils.getVerificationCode(accountCredentials.email, mailpitApiUrl)).expect(200);
		});

		it('refuses a code once the address is confirmed', async () => {
			await verify(verificationCode).expect(200);

			const response = await verify(verificationCode).expect(400);
			expect(response.body).toEqual(VERIFICATION_CODE_INVALID);
		});
	});

	describe('Repeated sign-ups and codes', () => {
		let clockOffsetMs = 0;
		let credentials: SignUpRequest;

		beforeEach(async () => {
			clockOffsetMs = 0;
			const realNow = Date.now.bind(Date);
			jest.spyOn(Date, 'now').mockImplementation(() => realNow() + clockOffsetMs);

			credentials = createAccountCredentials();
			await signUp(credentials).expect(204);
		});

		afterEach(async () => {
			jest.restoreAllMocks();
			await stopListening(httpServer);
		});

		function verify(code: string, password: string) {
			return confirm(credentials.email, code, password);
		}

		function generationKeyOf(accountId: string) {
			return sessionGenerationKey(getApp().get(ConfigurationService).get('SESSION_REDIS_KEY'), accountId);
		}

		async function storedSessionKeys(accountId: string) {
			const redis = getApp().get<Redis>(REDIS);
			const keys = await redis.keys(`${sessionKeyPrefix()}*`);
			const sessions = keys.length === 0 ? [] : await redis.mget(keys);
			return keys.filter((_key, index) => sessions[index]?.includes(accountId));
		}

		it('a second sign-up with an unconfirmed address replaces its password and code, and ends the sessions and logins in progress with the old password before its reply', async () => {
			const firstCode = await EmailUtils.getVerificationCode(credentials.email, mailpitApiUrl);
			const firstSession = await loginAgent(httpServer, credentials.email, credentials.password);
			await loginAgent(httpServer, credentials.email, credentials.password);
			const lateLogin = await startLoginPausedAfterPasswordCheck(httpServer, credentials);
			await EmailUtils.clearEmails(mailpitApiUrl);
			const newPassword = uniquePassword();
			const account = await storedAccount(credentials.email);
			const oldSessionKeys = await storedSessionKeys(account.id);
			expect(oldSessionKeys).toHaveLength(3);
			const generationKey = generationKeyOf(account.id);
			const endingSessions = holdRedisCommand('eval', (args) => args.includes(generationKey));
			const cleanup = holdRedisCommand('scan', (args) => args.includes(`${sessionKeyPrefix()}*`));

			const replacedFrom = Date.now();
			const replacing = signUp({email: credentials.email, password: newPassword}).then(({status}) => status);
			await endingSessions.reached;
			expect((await storedAccount(credentials.email)).password).not.toBe(account.password);
			await verify(firstCode, newPassword).expect(400);
			endingSessions.release();

			expect(await replacing).toBe(204);
			expect((await storedAccount(credentials.email)).passwordChangedAt!.getTime()).toBeGreaterThanOrEqual(
				replacedFrom,
			);
			expect(await lateLogin.finish()).toBe(200);
			await firstSession.get('/accounts/me').expect(401);
			await lateLogin.agent.get('/accounts/me').expect(401);
			const laterSession = await loginAgent(httpServer, credentials.email, newPassword);
			await cleanup.reached;
			cleanup.release();
			await waitFor(
				() =>
					getApp()
						.get<Redis>(REDIS)
						.exists(...oldSessionKeys),
				(kept) => kept === 0,
			);
			await laterSession.get('/accounts/me').expect(200);
			const newCode = await EmailUtils.getVerificationCode(credentials.email, mailpitApiUrl);
			expect((await verify(firstCode, newPassword).expect(400)).body).toEqual(VERIFICATION_CODE_INVALID);
			await verify(newCode, credentials.password).expect(400);
			const confirmedSession = request.agent(httpServer);
			await confirm(credentials.email, newCode, newPassword, confirmedSession).expect(200);
			await confirmedSession.get('/accounts/me').expect(200);
			await laterSession.get('/accounts/me').expect(401);
			await request(httpServer)
				.post('/auth/login')
				.set('Origin', webOrigin())
				.send({email: credentials.email, password: credentials.password})
				.expect(401);
		});

		it('sends no code after a repeated sign-up that could not end the old sessions, and confirms with a later code only once they are ended', async () => {
			const oldSession = await loginAgent(httpServer, credentials.email, credentials.password);
			await EmailUtils.clearEmails(mailpitApiUrl);
			const password = uniquePassword();
			const {id} = await storedAccount(credentials.email);
			const failEndingOnce = () =>
				failRedisWrites((written) => written.includes(` 1 ${generationKeyOf(id)} `), {times: 1});

			const endingAfterSignUp = failEndingOnce();
			await signUp({email: credentials.email, password}).expect(204);
			expect(await EmailUtils.findEmailsByRecipient(credentials.email, mailpitApiUrl)).toEqual([]);
			endingAfterSignUp.restore();

			await resend(credentials.email).expect(204);
			const code = await EmailUtils.getVerificationCode(credentials.email, mailpitApiUrl);
			const endingAtConfirmation = failEndingOnce();
			await verify(code, password).expect(500);
			endingAtConfirmation.restore();
			expect((await storedAccount(credentials.email)).isEmailVerified).toBe(false);

			await EmailUtils.clearEmails(mailpitApiUrl);
			await resend(credentials.email).expect(204);
			const laterCode = await EmailUtils.getVerificationCode(credentials.email, mailpitApiUrl);
			const confirmedSession = request.agent(httpServer);
			await confirm(credentials.email, laterCode, password, confirmedSession).expect(200);
			await oldSession.get('/accounts/me').expect(401);
			await confirmedSession.get('/accounts/me').expect(200);
		});

		it('deletes accounts still unconfirmed seven days after the first sign-up', async () => {
			const accounts = getApp().get(DataSource).getRepository(Account);
			const confirmed = await createOwner();
			const recent = createAccountCredentials();
			await signUp(recent).expect(204);
			const signedUpAt = (daysAgo: number) => new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000 - 60_000);
			await accounts.update({email: credentials.email}, {createdAt: signedUpAt(7)});
			await accounts.update({id: confirmed.id}, {createdAt: signedUpAt(30)});
			await accounts.update({email: recent.email}, {createdAt: signedUpAt(6)});
			await signUp({email: credentials.email, password: uniquePassword()}).expect(204);
			await EmailUtils.findEmailsByRecipient(credentials.email, mailpitApiUrl);
			await EmailUtils.clearEmails(mailpitApiUrl);

			await runJob({queue: ACCOUNT_CLEANUP_QUEUE, job: DELETE_UNCONFIRMED_ACCOUNTS_JOB});

			expect(await accounts.existsBy({email: credentials.email})).toBe(false);
			expect(await EmailUtils.findEmailByRecipient(credentials.email, mailpitApiUrl)).toBeUndefined();
			await confirmed.agent.get('/accounts/me').expect(200);
			expect(await accounts.existsBy({email: recent.email})).toBe(true);
		});

		it('keeps an account whose address is confirmed while the deletion of unconfirmed accounts waits for it', async () => {
			const dataSource = getApp().get(DataSource);
			const accounts = dataSource.getRepository(Account);
			const {id} = await storedAccount(credentials.email);
			await accounts.update({id}, {createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000)});
			const confirming = dataSource.createQueryRunner();
			try {
				await confirming.startTransaction();
				await confirming.manager.update(Account, {id}, {isEmailVerified: true});
				const cleanup = runJob({queue: ACCOUNT_CLEANUP_QUEUE, job: DELETE_UNCONFIRMED_ACCOUNTS_JOB});
				await waitForLocks(dataSource, 1);
				await confirming.commitTransaction();
				await cleanup;
			} finally {
				if (confirming.isTransactionActive) await confirming.rollbackTransaction();
				await confirming.release();
			}

			expect(await accounts.existsBy({id, isEmailVerified: true})).toBe(true);
		});

		it('sends a new code at most once a minute and five times a day per address, refusing new, unconfirmed and confirmed addresses alike', () =>
			withRequestLimitsE2e(async () => {
				const tooSoon = [];
				for (const email of [uniqueEmail(), credentials.email, VERIFIED_ACCOUNT_EMAIL]) {
					await endRequestWindowsE2e(DEFAULT_WINDOW);
					for (let sent = 0; sent < 3; sent++) await resend(email).unset('Origin').expect(403);
					await resend(email).expect(204);
					tooSoon.push((await resend(email).expect(429)).body);
				}
				for (const body of tooSoon)
					expect(body).toEqual({
						statusCode: 429,
						code: TOO_MANY_REQUESTS_CODE,
						message: 'Too many requests. Try again in 1 minute.',
						retryAfterSeconds: expect.any(Number),
					} satisfies TooManyRequestsError);

				for (let sent = 1; sent < 5; sent++) {
					clockOffsetMs = sent * 60_000;
					await endRequestWindowsE2e(DEFAULT_WINDOW);
					await resend(credentials.email.toUpperCase()).expect(204);
				}

				for (let refused = 0; refused < 2; refused++)
					expect((await resend(credentials.email).expect(429)).body.message).toBe(
						'Too many requests. Try again in 24 hours.',
					);

				await EmailUtils.clearEmails(mailpitApiUrl);
				clockOffsetMs = 24 * 60 * 60_000 + 1000;
				await endRequestWindowsE2e(DEFAULT_WINDOW);
				await resend(credentials.email).expect(204);
				expect(await EmailUtils.getVerificationCode(credentials.email, mailpitApiUrl)).toMatch(/^\d{6}$/);
			}));

		it('answers a sign-up and a new code alike for new, unconfirmed and confirmed addresses, without waiting for the email', async () => {
			const confirmed = (await createOwner()).credentials.email;
			const emails = holdEmails();
			try {
				for (const email of [uniqueEmail(), credentials.email, confirmed]) {
					await signUp({email, password: uniquePassword()}).expect(204);
					await resend(email).expect(204);
				}
			} finally {
				emails.fail();
			}
		});

		it("tells a confirmed address's owner of sign-up attempts at most once an hour and three times a day", async () => {
			const confirmed = await createOwner();
			const noticesAfter = async (offsetsMinutes: number[]) => {
				for (const minutes of offsetsMinutes) {
					clockOffsetMs = minutes * 60_000;
					await signUp({email: confirmed.credentials.email, password: uniquePassword()}).expect(204);
				}
				return (await EmailUtils.findEmailsByRecipient(confirmed.credentials.email, mailpitApiUrl)).filter(
					(email) => email.Subject === SIGN_UP_ATTEMPT_SUBJECT,
				).length;
			};

			expect(await noticesAfter([0, 1, 59])).toBe(1);
			const noticeKeys = await getApp().get<Redis>(REDIS).keys('*address-in-use-notices*');
			expect(noticeKeys.length).toBeGreaterThan(0);
			expect(noticeKeys.filter((key) => key.endsWith(hashSecret(confirmed.credentials.email)))).toEqual([]);
			expect(await noticesAfter([61, 122, 183])).toBe(3);
			expect(await noticesAfter([24 * 60 + 1])).toBe(4);
		});
	});

	describe('POST /auth/signup/verify validation', () => {
		it.each([
			['malformed code (too short)', {code: '12345'}, /code: Must be six digits/],
			['malformed code (non-digit)', {code: 'abcdef'}, /code: Must be six digits/],
			['missing code', {}, /code: Invalid input: expected string, received undefined/],
			['missing email', {code: '123456'}, /email: Invalid input: expected string, received undefined/],
			['invalid email format', {code: '123456', email: 'not-an-email'}, /email: Must be an email address/],
		])('should fail with 400 Bad Request for %s', async (_case, body, message) => {
			const response = await request(httpServer)
				.post('/auth/signup/verify')
				.set('Origin', webOrigin())
				.send(body)
				.expect(400);
			expectValidationMessage(response, message);
		});
	});
});
