import {Injectable} from '@nestjs/common';
import {InjectDataSource} from '@nestjs/typeorm';
import type {SignUpErrorCode} from '@wisp/contracts';
import crypto from 'node:crypto';
import {DataSource} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {rawQuery} from '@core/database/raw-query';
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
import {SignUpDay} from './sign-up-day.entity';

export const SIGN_UP_IP_KEY_PREFIX = 'sign-up:ip:';

const HOUR_MS = 60 * 60 * 1000;

const signUpPaused = () => codedException<503, SignUpErrorCode>(503, 'sign_up_paused', SIGN_UP_PAUSED);

@Injectable()
export class SignUpLimitsService {
	constructor(
		@InjectDataSource() private readonly dataSource: DataSource,
		private readonly limiter: SlidingWindowLimiter,
		private readonly configurationService: ConfigurationService,
		private readonly operatorSettingsService: OperatorSettingsService,
		private readonly operatorAlertService: OperatorAlertService,
	) {}

	async countAttempt(ip: string | undefined): Promise<void> {
		// Express: `request.ip` is the address the number of proxies set in `trust proxy` reports.
		const keyedAddressHash = crypto
			// apps/api/docs/sign-up.md, "Sign-up": the per-address limit stores the client address only as a keyed hash.
			.createHmac('sha256', this.configurationService.get('SESSION_SECRET'))
			.update(`sign-up-ip:${ip ?? 'unknown'}`)
			.digest('hex');
		await this.limiter.take(`${SIGN_UP_IP_KEY_PREFIX}${keyedAddressHash}`, [
			{limit: this.configurationService.get('SIGN_UP_LIMIT_PER_IP_HOUR'), windowMs: HOUR_MS},
			{limit: this.configurationService.get('SIGN_UP_LIMIT_PER_IP_DAY'), windowMs: 24 * HOUR_MS},
		]);
	}

	ensureNotDisposable(email: Account['email']): void {
		if (isDisposableEmail(email))
			throw codedException<400, SignUpErrorCode>(400, 'disposable_email', DISPOSABLE_EMAIL_REFUSED);
	}

	async ensureNotPaused(): Promise<void> {
		const {signUpDailyLimit} = await this.operatorSettingsService.get();
		if (signUpDailyLimit <= 0) throw signUpPaused();
		const today = await this.dataSource
			.getRepository(SignUpDay)
			.findOne({select: {count: true}, where: {day: dateInAppTimeZone(new Date(Date.now()))}});
		if (today && today.count >= signUpDailyLimit) throw signUpPaused();
	}

	async returnDailySlot(): Promise<void> {
		await this.dataSource
			.createQueryBuilder()
			.update(SignUpDay)
			.set({count: () => 'count - 1'})
			.where('day = :day', {day: dateInAppTimeZone(new Date(Date.now()))})
			.andWhere('count > 0')
			.execute();
	}

	async takeDailySlot(): Promise<void> {
		const {signUpDailyLimit} = await this.operatorSettingsService.get();
		if (signUpDailyLimit <= 0) throw signUpPaused();

		const now = new Date(Date.now());
		const {rows: taken} = await rawQuery<{count: number}>(
			this.dataSource.manager,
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
