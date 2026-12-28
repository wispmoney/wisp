import {ThrottlerStorageRedisService} from '@nest-lab/throttler-storage-redis';
import {ExecutionContext, Module} from '@nestjs/common';
import {ThrottlerModule, ThrottlerModuleOptions, ThrottlerOptions, days, hours, minutes} from '@nestjs/throttler';
import type {Request} from 'express';
import Redis from 'ioredis';
import ms from 'ms';

import {ConfigurationService} from '@core/config/config.service';
import {keyedHash} from '@core/crypto/keyed-hash';
import {REDIS} from '@core/redis/redis.constants';
import {RedisModule} from '@core/redis/redis.module';

import {countedClient} from './counted-client';
import {SlidingWindowLimiter} from './sliding-window-limiter';

export const DEFAULT_WINDOW = 'default';
export const SIGN_UP_HOUR_WINDOW = 'sign-up-hour';
export const SIGN_UP_DAY_WINDOW = 'sign-up-day';
export const COMPUTER_LINK_WINDOW = 'computer-link';
export const ADDRESS_TOTAL_WINDOW = 'address-total';
export const ADDRESS_TOTAL_LIMIT = 3000;

export const LIMITS_ENABLED = Symbol('LIMITS_ENABLED');

export function throttlerOptions(
	config: Pick<ConfigurationService, 'get'>,
	redisClient: Redis,
): Extract<ThrottlerModuleOptions, {throttlers: ThrottlerOptions[]}> {
	const secret = config.get('SESSION_SECRET');
	return {
		throttlers: [
			{name: ADDRESS_TOTAL_WINDOW, ttl: minutes(1), limit: ADDRESS_TOTAL_LIMIT},
			{
				name: DEFAULT_WINDOW,
				ttl: ms(config.get('THROTTLE_TTL') as ms.StringValue),
				limit: config.get('THROTTLE_LIMIT'),
			},
			{name: SIGN_UP_HOUR_WINDOW, ttl: hours(1), limit: config.get('SIGN_UP_LIMIT_PER_IP_HOUR')},
			{name: SIGN_UP_DAY_WINDOW, ttl: days(1), limit: config.get('SIGN_UP_LIMIT_PER_IP_DAY')},
			{name: COMPUTER_LINK_WINDOW, ttl: hours(1), limit: 5},
		],
		storage: new ThrottlerStorageRedisService(redisClient),
		getTracker: (request, context) => countedClient(request as Request, context),
		// apps/api/docs/request-limits.md, "Keys": a count is stored under a keyed hash, never a plain hash of what it counts.
		generateKey: (context, tracker, window) =>
			keyedHash(
				secret,
				`${window === ADDRESS_TOTAL_WINDOW ? 'every-route' : routeName(context)}-${window}-${tracker}`,
			),
		// apps/api/docs/request-limits.md, "Tests": a test API counts no request unless the spec turns the limits on.
		skipIf: () => !limitsEnabled(config),
	};
}

const limitsEnabled = (config: Pick<ConfigurationService, 'get'>) => config.get('NODE_ENV') !== 'test';

const routeName = (context: ExecutionContext) => `${context.getClass().name}-${context.getHandler().name}`;

@Module({
	imports: [
		RedisModule,
		ThrottlerModule.forRootAsync({
			imports: [RedisModule],
			inject: [ConfigurationService, REDIS],
			useFactory: throttlerOptions,
		}),
	],
	providers: [
		SlidingWindowLimiter,
		{
			provide: LIMITS_ENABLED,
			inject: [ConfigurationService],
			useFactory: (config: ConfigurationService) => () => limitsEnabled(config),
		},
	],
	exports: [SlidingWindowLimiter, LIMITS_ENABLED],
})
export class RateLimitModule {}
