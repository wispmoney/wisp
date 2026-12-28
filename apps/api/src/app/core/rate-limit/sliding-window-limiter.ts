import {Inject, Injectable} from '@nestjs/common';
import Redis from 'ioredis';
import {randomUUID} from 'node:crypto';

import {REDIS} from '@core/redis/redis.constants';

export type SlidingWindow = {limit: number; windowMs: number};
export type LimitedCount = {key: string; windows: SlidingWindow[]};

const longestOf = (windows: SlidingWindow[]) => Math.max(...windows.map(({windowMs}) => windowMs));

const TAKE_ALL_SCRIPT = `
local now = tonumber(ARGV[1])
local wait = 0
local next = 3
for _, key in ipairs(KEYS) do
	local longest = tonumber(ARGV[next])
	local windows = tonumber(ARGV[next + 1])
	next = next + 2
	redis.call('ZREMRANGEBYSCORE', key, '-inf', now - longest)
	for _ = 1, windows do
		local limit = tonumber(ARGV[next])
		local window = tonumber(ARGV[next + 1])
		next = next + 2
		local recent = redis.call('ZRANGEBYSCORE', key, '(' .. (now - window), '+inf', 'WITHSCORES')
		local count = #recent / 2
		if count >= limit then
			local freesAt = tonumber(recent[(count - limit + 1) * 2]) + window
			if freesAt - now > wait then wait = freesAt - now end
		end
	end
end
if wait > 0 then return wait end
next = 3
for _, key in ipairs(KEYS) do
	redis.call('ZADD', key, now, ARGV[2])
	redis.call('PEXPIRE', key, ARGV[next])
	next = next + 2 + 2 * tonumber(ARGV[next + 1])
end
return 0
`;

@Injectable()
export class SlidingWindowLimiter {
	constructor(@Inject(REDIS) private readonly redis: Redis) {}

	takeOrGetWait(key: string, windows: SlidingWindow[], entry?: string): Promise<number> {
		return this.takeAllOrGetWait([{key, windows}], entry);
	}

	async takeAllOrGetWait(counts: LimitedCount[], entry: string = randomUUID()): Promise<number> {
		return Number(
			await this.redis.eval(
				TAKE_ALL_SCRIPT,
				counts.length,
				...counts.map(({key}) => key),
				Date.now(),
				entry,
				...counts.flatMap(({windows}) => [
					longestOf(windows),
					windows.length,
					...windows.flatMap(({limit, windowMs}) => [limit, windowMs]),
				]),
			),
		);
	}

	async giveBack(key: string, entry: string): Promise<void> {
		await this.redis.zrem(key, entry);
	}

	async clear(key: string): Promise<void> {
		await this.redis.del(key);
	}
}
