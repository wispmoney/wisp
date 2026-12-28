import {Injectable, Logger} from '@nestjs/common';
import {randomUUID} from 'node:crypto';

import {ConfigurationService} from '@core/config/config.service';
import {keyedHash} from '@core/crypto/keyed-hash';
import {WispError} from '@core/errors/wisp.error';
import {SlidingWindowLimiter} from '@core/rate-limit/sliding-window-limiter';
import {Account} from '@modules/account/account.entity';

const MINUTE_MS = 60_000;
const LOG_IN_WINDOWS = [
	{limit: 10, windowMs: 15 * MINUTE_MS},
	{limit: 50, windowMs: 24 * 60 * MINUTE_MS},
];

@Injectable()
export class LogInTriesService {
	private readonly logger = new Logger(LogInTriesService.name);
	private readonly secret: string;

	constructor(
		private readonly limiter: SlidingWindowLimiter,
		config: ConfigurationService,
	) {
		this.secret = config.get('SESSION_SECRET');
	}

	async spendOneOn<T>(email: Account['email'], logIn: () => Promise<T>): Promise<T> {
		const giveBack = await this.take(email);
		try {
			const loggedIn = await logIn();
			await this.clear(email);
			return loggedIn;
		} catch (error) {
			if (error instanceof WispError && error.code === 'two_factor_required') await giveBack();
			throw error;
		}
	}

	async take(email: Account['email']): Promise<() => Promise<void>> {
		const [key, entry] = [this.keyOf(email), randomUUID()];
		const waitMs = await this.limiter.takeOrGetWait(key, LOG_IN_WINDOWS, entry);
		if (waitMs > 0) throw WispError.tooManyRequests(Math.ceil(waitMs / 1000));
		return () => this.orLog(this.limiter.giveBack(key, entry));
	}

	async clear(email: Account['email']): Promise<void> {
		await this.orLog(this.limiter.clear(this.keyOf(email)));
	}

	private async orLog(change: Promise<void>): Promise<void> {
		await change.catch((error: unknown) => this.logger.error('Failed to clear or give back login tries.', error));
	}

	// apps/api/docs/request-limits.md, "Keys": a count is stored under a keyed hash, never a plain hash of what it counts.
	private keyOf(email: Account['email']): string {
		return `log-in-tries:${keyedHash(this.secret, email)}`;
	}
}
