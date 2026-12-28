import {ThrottlerStorageRedisService} from '@nest-lab/throttler-storage-redis';
import {Module} from '@nestjs/common';
import {ThrottlerModule, ThrottlerModuleOptions, ThrottlerOptions, days, hours, minutes} from '@nestjs/throttler';
import Redis from 'ioredis';
import ms from 'ms';
import {createHmac} from 'node:crypto';

import {ConfigurationService} from '@core/config/config.service';
import {REDIS} from '@core/redis/redis.constants';
import {RedisModule} from '@core/redis/redis.module';

export const DEFAULT_WINDOW = 'default';
export const SIGN_UP_HOUR_WINDOW = 'sign-up-hour';
export const SIGN_UP_DAY_WINDOW = 'sign-up-day';
export const CODE_RESEND_MINUTE_WINDOW = 'code-resend-minute';
export const CODE_RESEND_DAY_WINDOW = 'code-resend-day';
export const COMPUTER_LINK_WINDOW = 'computer-link';

export function throttlerOptions(
	config: Pick<ConfigurationService, 'get'>,
	redisClient: Redis,
): Extract<ThrottlerModuleOptions, {throttlers: ThrottlerOptions[]}> {
	const secret = config.get('SESSION_SECRET');
	return {
		throttlers: [
			{
				name: DEFAULT_WINDOW,
				ttl: ms(config.get('THROTTLE_TTL') as ms.StringValue),
				limit: config.get('THROTTLE_LIMIT'),
			},
			{name: SIGN_UP_HOUR_WINDOW, ttl: hours(1), limit: config.get('SIGN_UP_LIMIT_PER_IP_HOUR')},
			{name: SIGN_UP_DAY_WINDOW, ttl: days(1), limit: config.get('SIGN_UP_LIMIT_PER_IP_DAY')},
			{name: CODE_RESEND_MINUTE_WINDOW, ttl: minutes(1), limit: 1},
			{name: CODE_RESEND_DAY_WINDOW, ttl: days(1), limit: 5},
			{name: COMPUTER_LINK_WINDOW, ttl: hours(1), limit: 5},
		],
		storage: new ThrottlerStorageRedisService(redisClient),
		// apps/api/docs/request-limits.md, "Keys": a count is stored under a keyed hash, never a plain hash of what it counts.
		generateKey: (context, tracker, window) =>
			createHmac('sha256', secret)
				.update(`${context.getClass().name}-${context.getHandler().name}-${window}-${tracker}`)
				.digest('hex'),
		// apps/api/docs/request-limits.md, "Tests": a test API counts no request unless the spec turns the limits on.
		...(config.get('NODE_ENV') === 'test' && {skipIf: () => true}),
	};
}

@Module({
	imports: [
		RedisModule,
		ThrottlerModule.forRootAsync({
			imports: [RedisModule],
			inject: [ConfigurationService, REDIS],
			useFactory: throttlerOptions,
		}),
	],
})
export class RateLimitModule {}
