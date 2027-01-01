import {Injectable} from '@nestjs/common';
import {InjectDataSource} from '@nestjs/typeorm';
import type {DemoStart, DemoStartRequest} from '@wisp/contracts';
import type {Request} from 'express';
import {DataSource} from 'typeorm';

import {OperatorAlertService} from '@core/operator-alert/operator-alert.service';
import {OperatorSettings} from '@core/operator-settings/operator-settings.entity';
import {OperatorSettingsService} from '@core/operator-settings/operator-settings.service';
import {clientAddress} from '@core/rate-limit/counted-client';
import {APP_TIME_ZONE, dateInTimeZone, supportedTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {AccountDeletionService} from '@modules/account/account-deletion.service';
import {Account} from '@modules/account/account.entity';
import {IS_DEMO} from '@modules/account/demo-account';
import {AfterAnswerService} from '@modules/auth/services/after-answer.service';
import {AuthService} from '@modules/auth/services/auth.service';
import {ExampleAccountService} from '@modules/example-account/example-account.service';

import {DemoStartLimitService} from './demo-start-limit.service';

export const DEMOS_FULL_ALERT_SUBJECT = 'Wisp: the demo is full';

type Place =
	{outcome: 'closed'} | {outcome: 'busy'; demoLimit: number; fullSince: Date} | {outcome: 'placed'; demo: Account};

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
		private readonly startLimit: DemoStartLimitService,
		private readonly clock: Clock,
	) {}

	async start({timeZone, leavesAccount}: DemoStartRequest, request: Request): Promise<DemoStart> {
		if (!(await this.operatorSettings.get()).demoOpen) return {outcome: 'closed'};
		if (request.isAuthenticated() && !leavesAccount) return {outcome: 'logged_in'};

		const taken = await this.startLimit.take(clientAddress(request));
		if (!taken) return {outcome: 'busy'};
		let outcome: DemoStart['outcome'] | undefined;
		try {
			outcome = await this.startInPlace(supportedTimeZone(timeZone) ?? APP_TIME_ZONE, request);
			return {outcome};
		} finally {
			if (outcome !== 'started') await taken.giveBack();
		}
	}

	private async startInPlace(timeZone: string, request: Request): Promise<DemoStart['outcome']> {
		const place = await this.takePlace(timeZone);
		if (place.outcome === 'closed') return 'closed';
		if (place.outcome === 'busy') {
			this.alertFull(place.demoLimit, place.fullSince);
			return 'busy';
		}
		const {demo} = place;
		try {
			await this.exampleAccount.load(demo.id, dateInTimeZone(this.clock.now(), demo.timeZone));
			await this.authService.startDemoSession(demo, request);
		} catch (error) {
			await this.accountDeletion.remove(demo, {farewell: false});
			throw error;
		}
		return 'started';
	}

	private async takePlace(timeZone: string): Promise<Place> {
		const now = this.clock.now();
		return this.dataSource.transaction(async (manager) => {
			const {demoOpen, demoLimit, demoFullSince} = await manager.findOneOrFail(OperatorSettings, {
				where: {id: 1},
				lock: {mode: 'pessimistic_write'},
			});
			if (!demoOpen) return {outcome: 'closed'};
			const accounts = manager.getRepository(Account);
			if ((await accounts.countBy(IS_DEMO)) >= demoLimit) {
				if (!demoFullSince) await manager.update(OperatorSettings, {id: 1}, {demoFullSince: now});
				return {outcome: 'busy', demoLimit, fullSince: demoFullSince ?? now};
			}
			if (demoFullSince) await manager.update(OperatorSettings, {id: 1}, {demoFullSince: null});
			const demo = await accounts.save(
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
			return {outcome: 'placed', demo};
		});
	}

	private alertFull(demoLimit: number, fullSince: Date): void {
		const alert = {
			kind: `demos-full-${fullSince.toISOString()}`,
			subject: DEMOS_FULL_ALERT_SUBJECT,
			text: [
				`The number of demos reached the limit of ${demoLimit}.`,
				'New visitors are told that the demo is busy. Places free as demos are deleted, an hour after their last use.',
			].join('\n'),
		};
		this.afterAnswer.run('the alert about the full demo', async () => {
			await this.operatorAlerts.send(alert, fullSince);
		});
	}
}
