import {Inject, Injectable} from '@nestjs/common';
import {randomUUID} from 'node:crypto';

import {ConfigurationService} from '@core/config/config.service';
import {keyedHash} from '@core/crypto/keyed-hash';
import {LIMITS_ENABLED} from '@core/rate-limit/rate-limit.module';
import {SlidingWindowLimiter} from '@core/rate-limit/sliding-window-limiter';

const HOUR_MS = 60 * 60 * 1000;
const STARTS_PER_ADDRESS = [
	{limit: 5, windowMs: HOUR_MS},
	{limit: 20, windowMs: 24 * HOUR_MS},
];

export type TakenStart = {giveBack: () => Promise<void>};

@Injectable()
export class DemoStartLimitService {
	constructor(
		private readonly limiter: SlidingWindowLimiter,
		@Inject(LIMITS_ENABLED) private readonly limitsEnabled: () => boolean,
		private readonly config: ConfigurationService,
	) {}

	async take(address: string): Promise<TakenStart | null> {
		if (!this.limitsEnabled()) return {giveBack: () => Promise.resolve()};
		const key = `{${keyedHash(this.config.get('SESSION_SECRET'), `demo-start-${address}`)}:demo-start}:taken`;
		const entry = randomUUID();
		if ((await this.limiter.takeOrGetWait(key, STARTS_PER_ADDRESS, entry)) > 0) return null;
		return {giveBack: () => this.limiter.giveBack(key, entry)};
	}
}
