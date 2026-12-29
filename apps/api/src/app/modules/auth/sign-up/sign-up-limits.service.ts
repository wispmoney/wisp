import {Injectable} from '@nestjs/common';
import {InjectDataSource} from '@nestjs/typeorm';
import {DataSource} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import {authError} from '@core/errors/wisp.error';
import {OperatorAlertService} from '@core/operator-alert/operator-alert.service';
import {OperatorSettingsService} from '@core/operator-settings/operator-settings.service';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';

import {AfterAnswerService} from '../services/after-answer.service';
import {isDisposableEmail} from './disposable-email';
import {SignUpDay} from './sign-up-day.entity';

export const SIGN_UP_PAUSED_ALERT_SUBJECT = 'Wisp: sign-ups paused for today';

const signUpPaused = () => authError(503, 'sign_up_paused');

@Injectable()
export class SignUpLimitsService {
	constructor(
		@InjectDataSource() private readonly dataSource: DataSource,
		private readonly operatorSettingsService: OperatorSettingsService,
		private readonly operatorAlertService: OperatorAlertService,
		private readonly afterAnswer: AfterAnswerService,
	) {}

	ensureNotDisposable(email: Account['email']): void {
		if (isDisposableEmail(email)) throw authError(400, 'disposable_email');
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
			const alert = {
				kind: 'sign-up-paused',
				subject: SIGN_UP_PAUSED_ALERT_SUBJECT,
				text: [
					`Today's sign-ups reached the daily limit of ${signUpDailyLimit}.`,
					'New sign-ups are refused until midnight, Amsterdam time.',
				].join('\n'),
			};
			this.afterAnswer.run('the alert about paused sign-ups', async () => {
				await this.operatorAlertService.send(alert, now);
			});
		}
	}
}
