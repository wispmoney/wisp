import {Inject, Injectable} from '@nestjs/common';
import {randomUUID} from 'node:crypto';

import {settleAll} from '@core/async/settle-all';
import {ConfigurationService} from '@core/config/config.service';
import {keyedHash} from '@core/crypto/keyed-hash';
import {WispError} from '@core/errors/wisp.error';
import {LIMITS_ENABLED} from '@core/rate-limit/rate-limit.module';
import {LimitedCount, SlidingWindow, SlidingWindowLimiter} from '@core/rate-limit/sliding-window-limiter';
import {Account} from '@modules/account/account.entity';

const MINUTE_MS = 60_000;
const ONE_A_MINUTE = {limit: 1, windowMs: MINUTE_MS};
const FIVE_AN_HOUR = {limit: 5, windowMs: 60 * MINUTE_MS};
const FIVE_A_DAY = {limit: 5, windowMs: 24 * 60 * MINUTE_MS};

@Injectable()
export class EmailLimitsService {
	private readonly secret: string;

	constructor(
		private readonly limiter: SlidingWindowLimiter,
		@Inject(LIMITS_ENABLED) private readonly limitsEnabled: () => boolean,
		config: ConfigurationService,
	) {
		this.secret = config.get('SESSION_SECRET');
	}

	async takeSignUp(email: Account['email']): Promise<() => Promise<void>> {
		return this.take([this.count('sign-up-recipient', email, [FIVE_A_DAY])]);
	}

	async takeCodeResend(email: Account['email']): Promise<void> {
		await this.take([this.count('code-resend-recipient', email, [ONE_A_MINUTE, FIVE_A_DAY])]);
	}

	async takePasswordReset(email: Account['email']): Promise<void> {
		await this.take([this.count('reset-recipient', email, [ONE_A_MINUTE, FIVE_A_DAY])]);
	}

	async takeEmailChange(accountId: Account['id'], newEmail: Account['email']): Promise<void> {
		await this.take([
			this.count('email-change-account', accountId, [FIVE_AN_HOUR]),
			this.count('email-change-recipient', newEmail, [FIVE_A_DAY]),
		]);
	}

	private count(name: string, counted: string, windows: SlidingWindow[]): LimitedCount {
		return {key: `{${keyedHash(this.secret, `${name}-${counted}`)}:${name}}:taken`, windows};
	}

	private async take(counts: LimitedCount[]): Promise<() => Promise<void>> {
		if (!this.limitsEnabled()) return () => Promise.resolve();
		const entry = randomUUID();
		const waitMs = await this.limiter.takeAllOrGetWait(counts, entry);
		if (waitMs > 0) throw WispError.tooManyRequests(Math.ceil(waitMs / 1000));
		return () => settleAll(counts.map(({key}) => this.limiter.giveBack(key, entry)));
	}
}
