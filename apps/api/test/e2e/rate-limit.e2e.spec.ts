import {INestApplication, Logger} from '@nestjs/common';
import {Throttle, seconds} from '@nestjs/throttler';
import {TOO_MANY_REQUESTS_CODE, type TooManyRequestsError} from '@wisp/contracts';
import Redis from 'ioredis';
import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';

import {ConfigurationService} from '@core/config/config.service';
import {HealthController} from '@core/health/health.controller';
import {
	ADDRESS_TOTAL_LIMIT,
	ADDRESS_TOTAL_WINDOW,
	DEFAULT_WINDOW,
	SIGN_UP_HOUR_WINDOW,
} from '@core/rate-limit/rate-limit.module';
import {REDIS} from '@core/redis/redis.constants';

import {endRequestWindowsE2e, getApp, webOrigin, withRequestLimitsE2e} from '../setup/e2e.setup';
import {readForwardedAddressesE2e, sentFrom} from '../utils/client-address';
import {createOwner} from '../utils/owner';

const THROTTLED_LIMIT = 3;
const THROTTLE_TEST_TRACKER = 'rate-limit-e2e';
const SHARED_ADDRESS = '192.0.2.10';
const OTHER_ADDRESS = '192.0.2.20';

describe('Request limits (e2e)', () => {
	let app: INestApplication<Server>;
	let httpServer: Server;

	beforeAll(async () => {
		app = getApp();
		httpServer = app.getHttpServer();
		readForwardedAddressesE2e();
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	const remaining = ({headers}: request.Response) => Number(headers['x-ratelimit-remaining']);

	function limitHealthRouteTo(limit: number) {
		const descriptor = Object.getOwnPropertyDescriptor(HealthController.prototype, 'check');
		if (!descriptor) throw new Error('HealthController.check descriptor not found');
		Throttle({default: {limit, ttl: seconds(30), getTracker: () => THROTTLE_TEST_TRACKER}})(
			HealthController.prototype,
			'check',
			descriptor,
		);
	}

	it('counts every route against the configured default window, and a named window only where a route declares it', () =>
		withRequestLimitsE2e(async () => {
			const throttleLimit = app.get(ConfigurationService).get('THROTTLE_LIMIT');

			const first = await request(httpServer).get('/accounts/me').expect(401);
			expect(first.headers['x-ratelimit-limit']).toBe(String(throttleLimit));
			expect(first.headers['x-ratelimit-remaining']).toBe(String(throttleLimit - 1));
			expect(first.headers[`x-ratelimit-limit-${SIGN_UP_HOUR_WINDOW}`]).toBeUndefined();

			const second = await request(httpServer).get('/accounts/me').expect(401);
			expect(second.headers['x-ratelimit-remaining']).toBe(String(throttleLimit - 2));
		}));

	it("refuses requests past a route's own limit with the one 429 body", () =>
		withRequestLimitsE2e(async () => {
			limitHealthRouteTo(THROTTLED_LIMIT);
			const getHealth = () => request(httpServer).get('/health');

			await getHealth().expect(200);
			await getHealth().expect(200);
			await getHealth().expect(200);

			const throttled = await getHealth().expect(429);
			expect(throttled.body).toEqual({
				statusCode: 429,
				code: TOO_MANY_REQUESTS_CODE,
				message: 'Too many requests. Try again in about 30 seconds.',
				retryAfterSeconds: 30,
			} satisfies TooManyRequestsError);
			expect(throttled.headers['retry-after']).toBe('30');

			await getHealth().expect(429);
		}));

	it('counts a signed-in account by itself from any address, and everyone without a checked session by address', () =>
		withRequestLimitsE2e(async () => {
			const limit = app.get(ConfigurationService).get('THROTTLE_LIMIT');
			const [first, second] = [await createOwner(), await createOwner()];
			const readAccount = async (agent: TestAgent, address: string) =>
				remaining(await sentFrom(agent.get('/accounts/me'), address).expect(200));

			expect(await readAccount(first.agent, SHARED_ADDRESS)).toBe(limit - 1);
			expect(await readAccount(first.agent, OTHER_ADDRESS)).toBe(limit - 2);
			expect(await readAccount(second.agent, SHARED_ADDRESS)).toBe(limit - 1);

			const transactions = await sentFrom(first.agent.get('/bank-transactions'), SHARED_ADDRESS).expect(200);
			expect(transactions.headers['x-ratelimit-limit']).toBe('600');

			await request(httpServer).post('/auth/logout').set('Origin', webOrigin()).expect(401);
			const strangers = [
				{},
				{Cookie: 'session=s%3Amade-up.signature'},
				{'X-Account-Id': second.id},
				{Authorization: `Bearer ${second.id}`},
			];
			for (const [index, headers] of strangers.entries()) {
				const refused = await sentFrom(request(httpServer).get('/accounts/me'), SHARED_ADDRESS)
					.set(headers)
					.expect(401);
				expect(remaining(refused)).toBe(limit - 1 - index);
			}
			expect(await readAccount(second.agent, SHARED_ADDRESS)).toBe(limit - 2);
		}));

	it('counts a route that needs no session by address, so an account brings no second count to it', () =>
		withRequestLimitsE2e(async () => {
			const {agent} = await createOwner();
			const logIn = (sender: TestAgent, address: string) =>
				sentFrom(sender.post('/auth/login').set('Origin', webOrigin()).send({}), address).expect(400);
			const stranger = request.agent(httpServer);

			const first = remaining(await logIn(stranger, SHARED_ADDRESS));
			expect(remaining(await logIn(agent, SHARED_ADDRESS))).toBe(first - 1);
			expect(remaining(await logIn(stranger, OTHER_ADDRESS))).toBe(first);
		}));

	it('leaves an email that is no text to the validation, counting it for the sender only', () =>
		withRequestLimitsE2e(async () => {
			const {agent} = await createOwner();
			await endRequestWindowsE2e(DEFAULT_WINDOW);
			for (const [path, field] of [
				['/auth/signup', 'email'],
				['/auth/signup/resend', 'email'],
				['/auth/reset-password/request', 'email'],
				['/auth/change-email/request', 'newEmail'],
			])
				for (let sent = 1; sent <= 6; sent++) {
					const refused = await agent
						.post(path)
						.send({[field]: {toString: null}})
						.expect(400);
					expect(remaining(refused)).toBe(6 - sent);
				}
		}));

	it('logs once a minute that an address went over the total for all routes, and answers it as before', () =>
		withRequestLimitsE2e(async () => {
			const redis = app.get<Redis>(REDIS);
			const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
			const warnings = () =>
				warn.mock.calls.map(([message]) => String(message)).filter((m) => m.includes('One address'));
			const {agent} = await createOwner();
			await sentFrom(agent.get('/accounts/me'), OTHER_ADDRESS).expect(200);
			const before = await redis.keys(`{*:${ADDRESS_TOTAL_WINDOW}}:hits`);
			await sentFrom(agent.get('/accounts/me'), SHARED_ADDRESS).expect(200);
			await sentFrom(request(httpServer).get('/health'), SHARED_ADDRESS).expect(200);
			const [shared] = (await redis.keys(`{*:${ADDRESS_TOTAL_WINDOW}}:hits`)).filter(
				(key) => !before.includes(key),
			);
			expect(await redis.get(shared)).toBe('2');

			await redis.set(shared, ADDRESS_TOTAL_LIMIT - 1, 'KEEPTTL');
			await sentFrom(agent.get('/accounts/me'), SHARED_ADDRESS).expect(200);
			expect(warnings()).toEqual([]);
			await sentFrom(agent.get('/accounts/me'), SHARED_ADDRESS).expect(200);
			await sentFrom(request(httpServer).get('/health'), SHARED_ADDRESS).expect(200);
			expect(warnings()).toHaveLength(1);
			expect(warnings()[0]).toContain(String(ADDRESS_TOTAL_LIMIT));
			expect(warnings()[0]).not.toContain(SHARED_ADDRESS);
		}));
});
