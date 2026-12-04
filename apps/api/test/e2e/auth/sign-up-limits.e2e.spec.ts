import {createHash} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import {DataSource} from 'typeorm';

import {OperatorSettings} from '@core/operator-settings/operator-settings.entity';
import {TOO_MANY_REQUESTS} from '@core/rate-limit/api-messages.constants';
import {REDIS} from '@core/redis/redis.constants';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';
import {
	DISPOSABLE_EMAIL_REFUSED,
	SIGN_UP_PAUSED,
	SIGN_UP_PAUSED_ALERT_SUBJECT,
} from '@modules/auth/api/constants/api-messages.constants';
import {SIGN_UP_IP_KEY_PREFIX} from '@modules/auth/sign-up/sign-up-limits.service';

import {
	OPERATOR_ALERT_E2E_EMAIL,
	enableOperatorAlertsE2e,
	getApp,
	limitSignUpsPerIpE2e,
	webOrigin,
} from '../../setup/e2e.setup';
import {createAccountCredentials, uniquePassword} from '../../utils/auth-utils';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';

limitSignUpsPerIpE2e();
enableOperatorAlertsE2e();

const HOUR_MS = 60 * 60 * 1000;

describe('Sign-up limits', () => {
	jest.setTimeout(60_000);

	let httpServer: Server;
	let dataSource: DataSource;
	/** How far the app's clock runs ahead of the real one. */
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

		// Earlier spec files in this run signed up from the same address under the test stack's high limits.
		const redis = getApp().get(REDIS);
		const keys = await redis.keys(`${SIGN_UP_IP_KEY_PREFIX}*`);
		if (keys.length > 0) await redis.del(...keys);
		await dataSource.query('DELETE FROM sign_up_days');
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
		for (let index = 0; index < count; index++) await signUp().expect(202);
	}

	it('refuses a sixth sign-up from one address within an hour and a twenty-first within a day', async () => {
		await signUpTimes(5);
		// The counter's key can't be traced back to the address without the server's secret.
		const keys = await getApp().get(REDIS).keys(`${SIGN_UP_IP_KEY_PREFIX}*`);
		expect(keys.length).toBeGreaterThan(0);
		const plainHashes = ['127.0.0.1', '::ffff:127.0.0.1', '::1'].map(
			(ip) => `${SIGN_UP_IP_KEY_PREFIX}${createHash('sha256').update(ip).digest('hex')}`,
		);
		for (const key of keys) expect(plainHashes).not.toContain(key);

		const credentials = createAccountCredentials();
		const hourly = await signUp(credentials).expect(429);
		expect(hourly.body.message).toBe(TOO_MANY_REQUESTS);
		expect(hourly.body.retryAfterSeconds).toBeGreaterThan(HOUR_MS / 1000 - 60);
		expect(hourly.body.retryAfterSeconds).toBeLessThanOrEqual(HOUR_MS / 1000);
		expect(await accountExists(credentials.email)).toBe(false);

		for (let hour = 1; hour <= 3; hour++) {
			clockOffsetMs = hour * HOUR_MS + 1000;
			await signUpTimes(5);
		}

		clockOffsetMs = 4 * HOUR_MS + 2000;
		const daily = await signUp().expect(429);
		expect(daily.body.message).toBe(TOO_MANY_REQUESTS);
		// The first of the twenty leaves the day's window 24 hours after it was made, 20 hours from now.
		expect(daily.body.retryAfterSeconds).toBeGreaterThan(20 * 60 * 60 - 60);
		expect(daily.body.retryAfterSeconds).toBeLessThanOrEqual(20 * 60 * 60);

		clockOffsetMs = 24 * HOUR_MS + 2000;
		await signUp().expect(202);
	});

	it.each(['someone@mailinator.com', 'someone@inbox.Mailinator.com'])(
		'refuses the disposable address %s with its own message and creates no account',
		async (email) => {
			const response = await signUp({...createAccountCredentials(), email}).expect(400);

			expect(response.body).toMatchObject({code: 'disposable_email', message: DISPOSABLE_EMAIL_REFUSED});
			expect(await accountExists(email.toLowerCase())).toBe(false);
			expect(await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL)).toBeUndefined();
		},
	);

	it('pauses sign-up for the rest of the day at the threshold, for every address, and emails the operator once', async () => {
		await setDailyThreshold(2);
		const first = createAccountCredentials();
		await signUp(first).expect(202);
		// Signing up again with an address that has an account takes none of the day's sign-ups.
		await signUp({...first, password: uniquePassword()}).expect(202);
		await signUpTimes(1);

		const refused = createAccountCredentials();
		const paused = await signUp(refused).expect(503);
		expect(paused.body).toMatchObject({code: 'sign_up_paused', message: SIGN_UP_PAUSED});
		expect(await accountExists(refused.email)).toBe(false);
		expect((await signUp({...first, password: uniquePassword()}).expect(503)).body).toEqual(paused.body);

		const alerts = await EmailUtils.findEmailsByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL);
		expect(alerts.map((alert) => alert.Subject)).toEqual([SIGN_UP_PAUSED_ALERT_SUBJECT]);

		// Midnight in Amsterdam starts a new day's count. The jump is at least an hour, so the address's hourly limit,
		// already used up above, has passed too.
		clockOffsetMs = Math.max(msUntilNextAmsterdamDay(), HOUR_MS) + 1000;
		await signUp().expect(202);
	});

	it('refuses every sign-up while the threshold is 0, without alerting the operator', async () => {
		await setDailyThreshold(0);

		const paused = await signUp().expect(503);
		expect(paused.body).toMatchObject({code: 'sign_up_paused', message: SIGN_UP_PAUSED});
		expect(await EmailUtils.findEmailsByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL)).toEqual([]);
	});
});

/** From the real now to the next midnight in Amsterdam, to the minute. */
function msUntilNextAmsterdamDay(): number {
	const now = Date.now();
	const today = dateInAppTimeZone(new Date(now));
	let ms = 0;
	while (dateInAppTimeZone(new Date(now + ms)) === today) ms += 60_000;
	return ms;
}
