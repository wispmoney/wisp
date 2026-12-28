import {Inject, Injectable} from '@nestjs/common';
import Redis from 'ioredis';
import {randomUUID} from 'node:crypto';

import {REDIS} from '@core/redis/redis.constants';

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

@Injectable()
export class SlidingWindowLimiter {
	constructor(@Inject(REDIS) private readonly redis: Redis) {}

	async takeOrGetWait(key: string, windows: SlidingWindow[], entry: string = randomUUID()): Promise<number> {
		const now = Date.now();
		const longest = Math.max(...windows.map((window) => window.windowMs));
		return Number(
			await this.redis.eval(
				TAKE_SCRIPT,
				1,
				key,
				now,
				entry,
				longest,
				...windows.flatMap((window) => [window.limit, window.windowMs]),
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
