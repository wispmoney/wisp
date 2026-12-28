import {ExecutionContext, Module} from '@nestjs/common';
import {ThrottlerModule, ThrottlerModuleOptions, ThrottlerOptions, days, hours, minutes} from '@nestjs/throttler';
import type {Request} from 'express';
import Redis from 'ioredis';
import ms from 'ms';
import {createHmac} from 'node:crypto';

import {ConfigurationService} from '@core/config/config.service';
import {REDIS} from '@core/redis/redis.constants';
import {RedisModule} from '@core/redis/redis.module';

import {countedClient} from './counted-client';
import {RequestLimitStorage} from './request-limit.storage';

export const DEFAULT_WINDOW = 'default';
export const SIGN_UP_HOUR_WINDOW = 'sign-up-hour';
export const SIGN_UP_DAY_WINDOW = 'sign-up-day';
export const CODE_RESEND_MINUTE_WINDOW = 'code-resend-minute';
export const CODE_RESEND_DAY_WINDOW = 'code-resend-day';
export const COMPUTER_LINK_WINDOW = 'computer-link';
export const SIGN_UP_RECIPIENT_WINDOW = 'sign-up-recipient';
export const RESET_RECIPIENT_MINUTE_WINDOW = 'reset-recipient-minute';
export const RESET_RECIPIENT_DAY_WINDOW = 'reset-recipient-day';
export const EMAIL_CHANGE_ACCOUNT_WINDOW = 'email-change-account';
export const EMAIL_CHANGE_RECIPIENT_WINDOW = 'email-change-recipient';
export const ADDRESS_TOTAL_WINDOW = 'address-total';
export const ADDRESS_TOTAL_LIMIT = 3000;

const SLIDING_WINDOWS: ThrottlerOptions[] = [
	{name: SIGN_UP_RECIPIENT_WINDOW, ttl: days(1), limit: 5},
	{name: RESET_RECIPIENT_MINUTE_WINDOW, ttl: minutes(1), limit: 1},
	{name: RESET_RECIPIENT_DAY_WINDOW, ttl: days(1), limit: 5},
	{name: EMAIL_CHANGE_ACCOUNT_WINDOW, ttl: hours(1), limit: 5},
	{name: EMAIL_CHANGE_RECIPIENT_WINDOW, ttl: days(1), limit: 5},
];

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
			{name: CODE_RESEND_MINUTE_WINDOW, ttl: minutes(1), limit: 1},
			{name: CODE_RESEND_DAY_WINDOW, ttl: days(1), limit: 5},
			{name: COMPUTER_LINK_WINDOW, ttl: hours(1), limit: 5},
			...SLIDING_WINDOWS.map((window) => ({...window, setHeaders: false})),
		],
		storage: new RequestLimitStorage(redisClient, new Set(SLIDING_WINDOWS.map(({name}) => name!))),
		getTracker: (request, context) => countedClient(request as Request, context),
		// apps/api/docs/request-limits.md, "Keys": a count is stored under a keyed hash, never a plain hash of what it counts.
		generateKey: (context, tracker, window) =>
			createHmac('sha256', secret)
				.update(`${window === ADDRESS_TOTAL_WINDOW ? 'every-route' : routeName(context)}-${window}-${tracker}`)
				.digest('hex'),
		// apps/api/docs/request-limits.md, "Tests": a test API counts no request unless the spec turns the limits on.
		...(config.get('NODE_ENV') === 'test' && {skipIf: () => true}),
	};
}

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
})
export class RateLimitModule {}
