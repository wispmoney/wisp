import {Injectable} from '@nestjs/common';
import {InjectDataSource} from '@nestjs/typeorm';
import type {DemoStart, DemoStartRequest} from '@wisp/contracts';
import type {Request} from 'express';
import {DataSource} from 'typeorm';

import {OperatorAlertService} from '@core/operator-alert/operator-alert.service';
import {OperatorSettings} from '@core/operator-settings/operator-settings.entity';
import {OperatorSettingsService} from '@core/operator-settings/operator-settings.service';
import {APP_TIME_ZONE, dateInTimeZone, supportedTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {AccountDeletionService} from '@modules/account/account-deletion.service';
import {Account} from '@modules/account/account.entity';
import {IS_DEMO} from '@modules/account/demo-account';
import {AfterAnswerService} from '@modules/auth/services/after-answer.service';
import {AuthService} from '@modules/auth/services/auth.service';
import {ExampleAccountService} from '@modules/example-account/example-account.service';

const FULL_EPISODE_ENDS_AFTER_MS = 60 * 60 * 1000;
export const DEMOS_FULL_ALERT_SUBJECT = 'Wisp: the demo is full';

@Injectable()
export class DemoService {
	constructor(
		@InjectDataSource() private readonly dataSource: DataSource,
		private readonly operatorSettings: OperatorSettingsService,
		private readonly operatorAlerts: OperatorAlertService,
		private readonly afterAnswer: AfterAnswerService,
		private readonly exampleAccount: ExampleAccountService,
		private readonly accountDeletion: AccountDeletionService,
		private readonly authService: AuthService,
		private readonly clock: Clock,
	) {}

	async start({timeZone, leavesAccount}: DemoStartRequest, request: Request): Promise<DemoStart> {
		if (!(await this.operatorSettings.get()).demoOpen) return {outcome: 'closed'};
		if (request.isAuthenticated() && !leavesAccount) return {outcome: 'logged_in'};

		const demo = await this.takePlace(supportedTimeZone(timeZone) ?? APP_TIME_ZONE);
		if (!demo) return {outcome: 'busy'};
		try {
			await this.exampleAccount.load(demo.id, dateInTimeZone(this.clock.now(), demo.timeZone));
			await this.authService.startDemoSession(demo, request);
		} catch (error) {
			await this.accountDeletion.remove(demo, {farewell: false});
			throw error;
		}
		return {outcome: 'started'};
	}

	private async takePlace(timeZone: string): Promise<Account | null> {
		const now = this.clock.now();
		return this.dataSource.transaction(async (manager) => {
			const {demoLimit, demoLastFullAt} = await manager.findOneOrFail(OperatorSettings, {
				where: {id: 1},
				lock: {mode: 'pessimistic_write'},
			});
			const accounts = manager.getRepository(Account);
			if ((await accounts.countBy(IS_DEMO)) >= demoLimit) {
				await manager.update(OperatorSettings, {id: 1}, {demoLastFullAt: now});
				const isSameEpisode =
					demoLastFullAt && now.getTime() - demoLastFullAt.getTime() < FULL_EPISODE_ENDS_AFTER_MS;
				if (!isSameEpisode) this.alertFull(demoLimit, now);
				return null;
			}
			return accounts.save(
				accounts.create({
					email: null,
					password: null,
					demoLastUsedAt: now,
					isEmailVerified: true,
					notCounted: true,
					bankSyncEnabled: false,
					aiCategorizationEnabled: false,
					importReminderStep: false,
					timeZone,
				}),
			);
		});
	}

	private alertFull(demoLimit: number, now: Date): void {
		const alert = {
			kind: `demos-full-${now.toISOString()}`,
			subject: DEMOS_FULL_ALERT_SUBJECT,
			text: [
				`The number of demos reached the limit of ${demoLimit}.`,
				'New visitors are told that the demo is busy. Places free as demos are deleted, an hour after their last use.',
			].join('\n'),
		};
		this.afterAnswer.run('the alert about the full demo', async () => {
			await this.operatorAlerts.send(alert, now);
		});
	}
}
