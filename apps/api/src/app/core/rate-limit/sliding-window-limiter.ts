import {HttpException, HttpStatus, Inject, Injectable} from '@nestjs/common';
import type {ErrorResponse} from '@wisp/contracts';
import Redis from 'ioredis';
import {randomUUID} from 'node:crypto';

import {REDIS} from '@core/redis/redis.constants';

import {TOO_MANY_REQUESTS} from './api-messages.constants';

type SlidingWindow = {limit: number; windowMs: number};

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

class SlidingWindowLimitException extends HttpException {
	constructor(retryAfterSeconds: number) {
		super(
			{
				statusCode: HttpStatus.TOO_MANY_REQUESTS,
				message: TOO_MANY_REQUESTS,
				retryAfterSeconds,
			} satisfies ErrorResponse,
			HttpStatus.TOO_MANY_REQUESTS,
		);
	}
}

@Injectable()
export class SlidingWindowLimiter {
	constructor(@Inject(REDIS) private readonly redis: Redis) {}

	async take(key: string, windows: SlidingWindow[]): Promise<void> {
		const waitMs = await this.takeOrGetWait(key, windows);
		if (waitMs > 0) throw new SlidingWindowLimitException(Math.ceil(waitMs / 1000));
	}

	async takeOrGetWait(key: string, windows: SlidingWindow[]): Promise<number> {
		const now = Date.now();
		const longest = Math.max(...windows.map((window) => window.windowMs));
		return Number(
			await this.redis.eval(
				TAKE_SCRIPT,
				1,
				key,
				now,
				`${now}-${randomUUID()}`,
				longest,
				...windows.flatMap((window) => [window.limit, window.windowMs]),
			),
		);
	}
}
