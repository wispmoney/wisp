import {Injectable} from '@nestjs/common';
import {InjectDataSource} from '@nestjs/typeorm';
import type {SignUpErrorCode} from '@wisp/contracts';
import crypto from 'node:crypto';
import {DataSource} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {codedException} from '@core/errors/coded-exception';
import {OperatorAlertService} from '@core/operator-alert/operator-alert.service';
import {OperatorSettingsService} from '@core/operator-settings/operator-settings.service';
import {SlidingWindowLimiter} from '@core/rate-limit/sliding-window-limiter';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';

import {
	DISPOSABLE_EMAIL_REFUSED,
	SIGN_UP_PAUSED,
	SIGN_UP_PAUSED_ALERT_SUBJECT,
} from '../api/constants/api-messages.constants';
import {isDisposableEmail} from './disposable-email';

export const SIGN_UP_IP_KEY_PREFIX = 'sign-up:ip:';

const HOUR_MS = 60 * 60 * 1000;

/** A 503 with a typed body, which the web app tells apart from an outage. */
const signUpPaused = () => codedException<503, SignUpErrorCode>(503, 'sign_up_paused', SIGN_UP_PAUSED);

/** What stands between a stranger and a new account: per-address limits, the disposable list and the daily pause. */
@Injectable()
export class SignUpLimitsService {
	constructor(
		@InjectDataSource() private readonly dataSource: DataSource,
		private readonly limiter: SlidingWindowLimiter,
		private readonly configurationService: ConfigurationService,
		private readonly operatorSettingsService: OperatorSettingsService,
		private readonly operatorAlertService: OperatorAlertService,
	) {}

	/** Counts a sign-up attempt from this client address, or refuses it with a 429 once the hour or day is full. */
	async countAttempt(ip: string | undefined): Promise<void> {
		// `request.ip` is the visitor's address only behind exactly one proxy (`trust proxy` in main.ts). Redis keeps a keyed
		// hash: a plain hash of an IPv4 address is reversed by trying all 2^32 of them.
		const ipHash = crypto
			.createHmac('sha256', this.configurationService.get('SESSION_SECRET'))
			.update(`sign-up-ip:${ip ?? 'unknown'}`)
			.digest('hex');
		await this.limiter.take(`${SIGN_UP_IP_KEY_PREFIX}${ipHash}`, [
			{limit: this.configurationService.get('SIGN_UP_LIMIT_PER_IP_HOUR'), windowMs: HOUR_MS},
			{limit: this.configurationService.get('SIGN_UP_LIMIT_PER_IP_DAY'), windowMs: 24 * HOUR_MS},
		]);
	}

	ensureNotDisposable(email: Account['email']): void {
		if (isDisposableEmail(email))
			throw codedException<400, SignUpErrorCode>(400, 'disposable_email', DISPOSABLE_EMAIL_REFUSED);
	}

	/** Refuses like `takeDailySlot` while sign-up is paused, without taking a slot. */
	async ensureNotPaused(): Promise<void> {
		const {signUpDailyLimit} = await this.operatorSettingsService.get();
		if (signUpDailyLimit <= 0) throw signUpPaused();
		const [today] = await this.dataSource.query<{count: number}[]>(
			'SELECT count FROM sign_up_days WHERE day = $1',
			[dateInAppTimeZone(new Date(Date.now()))],
		);
		if (today && today.count >= signUpDailyLimit) throw signUpPaused();
	}

	/** Gives back a slot taken for a sign-up that turned out to be for an existing address. */
	async returnDailySlot(): Promise<void> {
		await this.dataSource.query('UPDATE sign_up_days SET count = count - 1 WHERE day = $1 AND count > 0', [
			dateInAppTimeZone(new Date(Date.now())),
		]);
	}

	/**
	 * Takes one of today's sign-ups, or refuses while the day's are used up. The sign-up that reaches the limit alerts
	 * the operator; a limit of 0 closes sign-up without an alert.
	 */
	async takeDailySlot(): Promise<void> {
		const {signUpDailyLimit} = await this.operatorSettingsService.get();
		if (signUpDailyLimit <= 0) throw signUpPaused();

		const now = new Date(Date.now());
		const taken = await this.dataSource.query<{count: number}[]>(
			`INSERT INTO sign_up_days (day, count) VALUES ($1, 1)
			ON CONFLICT (day) DO UPDATE SET count = sign_up_days.count + 1 WHERE sign_up_days.count < $2
			RETURNING count`,
			[dateInAppTimeZone(now), signUpDailyLimit],
		);
		if (taken.length === 0) throw signUpPaused();
		if (taken[0].count === signUpDailyLimit) {
			await this.operatorAlertService.send(
				{
					kind: 'sign-up-paused',
					subject: SIGN_UP_PAUSED_ALERT_SUBJECT,
					text: [
						`Today's sign-ups reached the daily limit of ${signUpDailyLimit}.`,
						'Wisp refuses new sign-ups until midnight, Amsterdam time.',
					].join('\n'),
				},
				now,
			);
		}
	}
}
