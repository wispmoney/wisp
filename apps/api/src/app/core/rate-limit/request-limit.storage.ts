import {ThrottlerStorageRedisService} from '@nest-lab/throttler-storage-redis';
import Redis from 'ioredis';

import {SlidingWindowLimiter} from './sliding-window-limiter';

type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorageRedisService['increment']>>;

export class RequestLimitStorage extends ThrottlerStorageRedisService {
	private readonly limiter: SlidingWindowLimiter;

	constructor(
		redis: Redis,
		private readonly slidingWindows: ReadonlySet<string>,
	) {
		super(redis);
		this.limiter = new SlidingWindowLimiter(redis);
	}

	override async increment(
		key: string,
		ttl: number,
		limit: number,
		blockDuration: number,
		window: string,
	): Promise<ThrottlerStorageRecord> {
		if (!this.slidingWindows.has(window)) return super.increment(key, ttl, limit, blockDuration, window);
		const waitMs = await this.limiter.takeOrGetWait(`{${key}:${window}}:taken`, [{limit, windowMs: ttl}]);
		const isBlocked = waitMs > 0;
		return {
			totalHits: isBlocked ? limit + 1 : limit,
			timeToExpire: Math.ceil(ttl / 1000),
			isBlocked,
			timeToBlockExpire: Math.ceil(waitMs / 1000),
		};
	}
}
