import {INestApplication} from '@nestjs/common';
import {Throttle, seconds} from '@nestjs/throttler';
import {TOO_MANY_REQUESTS_CODE, type TooManyRequestsError} from '@wisp/contracts';
import {Server} from 'node:net';
import request from 'supertest';

import {ConfigurationService} from '@core/config/config.service';
import {HealthController} from '@core/health/health.controller';
import {SIGN_UP_HOUR_WINDOW} from '@core/rate-limit/rate-limit.module';

import {getApp, withRequestLimitsE2e} from '../setup/e2e.setup';

const THROTTLED_LIMIT = 3;
const THROTTLE_TEST_TRACKER = 'rate-limit-e2e';

describe('Request limits (e2e)', () => {
	let app: INestApplication<Server>;
	let httpServer: Server;

	beforeAll(async () => {
		app = getApp();
		httpServer = app.getHttpServer();
	});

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
});
