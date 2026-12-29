import {normalizeIp} from '@nestjs/throttler';
import {AUTH_ERROR_MESSAGES, TOO_MANY_REQUESTS_CODE, type TooManyRequestsError} from '@wisp/contracts';
import Redis from 'ioredis';
import {createHash} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import {DataSource} from 'typeorm';

import {OperatorSettings} from '@core/operator-settings/operator-settings.entity';
import {DEFAULT_WINDOW, SIGN_UP_DAY_WINDOW, SIGN_UP_HOUR_WINDOW} from '@core/rate-limit/rate-limit.module';
import {REDIS} from '@core/redis/redis.constants';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';
import {SIGN_UP_PAUSED_ALERT_SUBJECT} from '@modules/auth/sign-up/sign-up-limits.service';

import {
	OPERATOR_ALERT_E2E_EMAIL,
	enableOperatorAlertsE2e,
	endRequestWindowsE2e,
	getApp,
	webOrigin,
	withRequestLimitsE2e,
} from '../../setup/e2e.setup';
import {clearSignUpCounts, createAccountCredentials, uniqueEmail, uniquePassword} from '../../utils/auth-utils';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {holdEmails} from '../../utils/held-emails';
import {createOwner} from '../../utils/owner';

enableOperatorAlertsE2e();

const HOUR_MS = 60 * 60 * 1000;
const LOOPBACK_ADDRESSES = ['127.0.0.1', '::ffff:127.0.0.1', '::1'];

describe('Sign-up limits', () => {
	jest.setTimeout(60_000);

	let httpServer: Server;
	let dataSource: DataSource;
	let clockOffsetMs = 0;

	beforeAll(() => {
		const app = getApp();
		httpServer = app.getHttpServer();
		dataSource = app.get(DataSource);
	});

	beforeEach(async () => {
		clockOffsetMs = 0;
		const realNow = Date.now.bind(Date);
		jest.spyOn(Date, 'now').mockImplementation(() => realNow() + clockOffsetMs);

		await clearSignUpCounts();
		await setDailyThreshold(100);
		await EmailUtils.clearEmails(MAILPIT_API_URL);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	async function setDailyThreshold(signUpDailyLimit: number) {
		await dataSource.getRepository(OperatorSettings).save({id: 1, signUpDailyLimit});
	}

	function signUp(credentials = createAccountCredentials()) {
		return request(httpServer).post('/auth/signup').set('Origin', webOrigin()).send(credentials);
	}

	async function accountExists(email: string) {
		return dataSource.getRepository(Account).existsBy({email});
	}

	async function signUpTimes(count: number) {
		for (let index = 0; index < count; index++) await signUp().expect(204);
	}

	async function signUpTimesEachMinute(count: number) {
		for (let sent = 0; sent < count; sent += 5) {
			await endRequestWindowsE2e(DEFAULT_WINDOW);
			await signUpTimes(5);
		}
	}

	it('refuses a sixth sign-up with one email address within 24 hours, alike with and without an account, counting only those that send an email', async () => {
		const {credentials: owner} = await createOwner();
		await clearSignUpCounts();
		await withRequestLimitsE2e(async () => {
			const refusals = [];
			for (const email of [uniqueEmail(), owner.email]) {
				await endRequestWindowsE2e(DEFAULT_WINDOW, SIGN_UP_HOUR_WINDOW);
				for (let sent = 0; sent < 5; sent++) await signUp({email, password: 'short'}).expect(400);
				await setDailyThreshold(0);
				await endRequestWindowsE2e(DEFAULT_WINDOW, SIGN_UP_HOUR_WINDOW);
				for (let sent = 0; sent < 5; sent++) await signUp({email, password: uniquePassword()}).expect(503);
				await setDailyThreshold(100);
				await endRequestWindowsE2e(DEFAULT_WINDOW, SIGN_UP_HOUR_WINDOW);
				for (let sent = 0; sent < 5; sent++) await signUp({email, password: uniquePassword()}).expect(204);
				await endRequestWindowsE2e(DEFAULT_WINDOW);
				const {body} = await signUp({email: email.toUpperCase(), password: uniquePassword()}).expect(429);
				refusals.push(body.message);
			}
			expect(refusals).toEqual(Array(2).fill('Too many requests. Try again in about 24 hours.'));

			clockOffsetMs = 24 * HOUR_MS + 1000;
			await endRequestWindowsE2e(DEFAULT_WINDOW);
			await signUp({email: owner.email, password: uniquePassword()}).expect(204);
		});
	});

	it('gives the place of an email address back when the day fills up during its sign-up', async () => {
		clockOffsetMs = 3 * 24 * HOUR_MS;
		await setDailyThreshold(1);
		await withRequestLimitsE2e(async () => {
			const both = [createAccountCredentials(), createAccountCredentials()];
			const answers = await Promise.all(both.map((credentials) => signUp(credentials)));
			expect(answers.map(({status}) => status).sort()).toEqual([204, 503]);
			const refused = both[answers.findIndex(({status}) => status === 503)];

			await setDailyThreshold(100);
			await endRequestWindowsE2e(DEFAULT_WINDOW);
			for (let sent = 0; sent < 5; sent++) await signUp(refused).expect(204);
		});
	});

	it('refuses an eleventh sign-up from one address within an hour and a fifty-first within a day, counting the address only under a keyed hash', () =>
		withRequestLimitsE2e(async () => {
			await signUpTimesEachMinute(10);

			const credentials = createAccountCredentials();
			const hourly = await signUp(credentials).expect(429);
			expect(hourly.body).toEqual({
				statusCode: 429,
				code: TOO_MANY_REQUESTS_CODE,
				message: 'Too many requests. Try again in about 1 hour.',
				retryAfterSeconds: HOUR_MS / 1000,
			} satisfies TooManyRequestsError);
			expect(hourly.headers['retry-after']).toBe(String(HOUR_MS / 1000));
			expect(await accountExists(credentials.email)).toBe(false);

			const keys = await getApp().get<Redis>(REDIS).keys('{*}:*');
			expect(keys.filter((key) => key.includes(`:${SIGN_UP_HOUR_WINDOW}}`)).length).toBeGreaterThan(0);
			for (const plainForm of plainAddressForms()) {
				expect(keys.filter((key) => key.includes(plainForm))).toEqual([]);
			}

			for (let hour = 1; hour <= 4; hour++) {
				await endRequestWindowsE2e(DEFAULT_WINDOW, SIGN_UP_HOUR_WINDOW);
				await signUpTimesEachMinute(10);
			}

			await endRequestWindowsE2e(DEFAULT_WINDOW, SIGN_UP_HOUR_WINDOW);
			const daily = await signUp().expect(429);
			expect(daily.body).toEqual({
				statusCode: 429,
				code: TOO_MANY_REQUESTS_CODE,
				message: 'Too many requests. Try again in about 24 hours.',
				retryAfterSeconds: (24 * HOUR_MS) / 1000,
			} satisfies TooManyRequestsError);
			expect(daily.headers['retry-after']).toBe(String((24 * HOUR_MS) / 1000));

			await endRequestWindowsE2e(DEFAULT_WINDOW, SIGN_UP_HOUR_WINDOW, SIGN_UP_DAY_WINDOW);
			await signUp().expect(204);
		}));

	it.each(['someone@mailinator.com', 'someone@inbox.Mailinator.com'])(
		'refuses the disposable address %s with its own message and creates no account',
		async (email) => {
			const response = await signUp({...createAccountCredentials(), email}).expect(400);

			expect(response.body).toEqual({
				statusCode: 400,
				code: 'disposable_email',
				message: AUTH_ERROR_MESSAGES.disposable_email,
			});
			expect(await accountExists(email.toLowerCase())).toBe(false);
			expect(await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL)).toBeUndefined();
		},
	);

	it('pauses sign-up for the rest of the day at the threshold, for every address, and emails the operator once', async () => {
		await setDailyThreshold(2);
		const first = createAccountCredentials();
		await signUp(first).expect(204);
		await signUp({...first, password: uniquePassword()}).expect(204);
		await signUpTimes(1);

		const refused = createAccountCredentials();
		const paused = await signUp(refused).expect(503);
		expect(paused.body).toEqual({
			statusCode: 503,
			code: 'sign_up_paused',
			message: AUTH_ERROR_MESSAGES.sign_up_paused,
		});
		expect(await accountExists(refused.email)).toBe(false);
		expect((await signUp({...first, password: uniquePassword()}).expect(503)).body).toEqual(paused.body);

		const alerts = await EmailUtils.findEmailsByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL);
		expect(alerts.map((alert) => alert.Subject)).toEqual([SIGN_UP_PAUSED_ALERT_SUBJECT]);

		clockOffsetMs = msUntilNextAmsterdamDay() + 1000;
		await signUp().expect(204);
	});

	it("answers the day's last sign-up without waiting for the email to the operator", async () => {
		await setDailyThreshold(1);
		const emails = holdEmails();
		try {
			await signUp().expect(204);
		} finally {
			emails.fail();
		}
	});

	it('refuses every sign-up while the threshold is 0, without alerting the operator', async () => {
		await setDailyThreshold(0);

		const paused = await signUp().expect(503);
		expect(paused.body).toMatchObject({code: 'sign_up_paused', message: AUTH_ERROR_MESSAGES.sign_up_paused});
		expect(await EmailUtils.findEmailsByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL)).toEqual([]);
	});
});

function plainAddressForms(): string[] {
	const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
	return LOOPBACK_ADDRESSES.flatMap((address) => {
		const tracker = normalizeIp(address);
		return [
			address,
			sha256(address),
			sha256(tracker),
			...[DEFAULT_WINDOW, SIGN_UP_HOUR_WINDOW, SIGN_UP_DAY_WINDOW].map((window) =>
				sha256(`AuthController-signUp-${window}-${tracker}`),
			),
		];
	});
}

function msUntilNextAmsterdamDay(): number {
	const now = Date.now();
	const today = dateInAppTimeZone(new Date(now));
	let ms = 0;
	while (dateInAppTimeZone(new Date(now + ms)) === today) ms += 60_000;
	return ms;
}
