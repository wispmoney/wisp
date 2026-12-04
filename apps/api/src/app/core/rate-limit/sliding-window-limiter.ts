import {HttpException, HttpStatus, Inject, Injectable} from '@nestjs/common';
import Redis from 'ioredis';
import crypto from 'node:crypto';

import {REDIS} from '@core/redis/redis.constants';

import {TOO_MANY_REQUESTS} from './api-messages.constants';

/** At most `limit` actions in any `windowMs`. */
type SlidingWindow = {limit: number; windowMs: number};

/**
 * Prunes actions older than the longest window, then refuses when any window is full and returns the wait until it has
 * room, or records the action and returns 0. KEYS[1] is the sorted set of action times; ARGV holds now, a unique
 * member, the longest window, then each window's limit and length.
 */
const TAKE_SCRIPT = `
local now = tonumber(ARGV[1])
local longest = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - longest)
local wait = 0
for i = 4, #ARGV, 2 do
	local limit = tonumber(ARGV[i])
	local window = tonumber(ARGV[i + 1])
	local recent = redis.call('ZRANGEBYSCORE', KEYS[1], '(' .. (now - window), '+inf', 'WITHSCORES')
	local count = #recent / 2
	if count >= limit then
		local freesAt = tonumber(recent[(count - limit + 1) * 2]) + window
		if freesAt - now > wait then wait = freesAt - now end
	end
end
if wait > 0 then return wait end
redis.call('ZADD', KEYS[1], now, ARGV[2])
redis.call('PEXPIRE', KEYS[1], longest)
return 0
`;

/** Thrown when a window is full: a 429 whose body gives the wait in whole seconds, as the web app reads it. */
class SlidingWindowLimitException extends HttpException {
	constructor(retryAfterSeconds: number) {
		super(
			{statusCode: HttpStatus.TOO_MANY_REQUESTS, message: TOO_MANY_REQUESTS, retryAfterSeconds},
			HttpStatus.TOO_MANY_REQUESTS,
		);
	}
}

/**
 * Counts one kind of action per key in Redis over sliding windows. Only allowed actions are counted, so retrying while
 * refused does not push the wait further out. Times come from `Date.now()`.
 */
@Injectable()
export class SlidingWindowLimiter {
	constructor(@Inject(REDIS) private readonly redis: Redis) {}

	/** Records the action, or throws `SlidingWindowLimitException` without recording it. */
	async take(key: string, windows: SlidingWindow[]): Promise<void> {
		const waitMs = await this.takeOrGetWait(key, windows);
		if (waitMs > 0) throw new SlidingWindowLimitException(Math.ceil(waitMs / 1000));
	}

	/** Records the action and returns 0, or returns the wait in milliseconds without recording it. */
	async takeOrGetWait(key: string, windows: SlidingWindow[]): Promise<number> {
		const now = Date.now();
		const longest = Math.max(...windows.map((window) => window.windowMs));
		return Number(
			await this.redis.eval(
				TAKE_SCRIPT,
				1,
				key,
				now,
				`${now}-${crypto.randomUUID()}`,
				longest,
				...windows.flatMap((window) => [window.limit, window.windowMs]),
			),
		);
	}
}
