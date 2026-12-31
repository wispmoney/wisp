import {Injectable} from '@nestjs/common';
import {InjectDataSource} from '@nestjs/typeorm';
import type {
	NotCountedRequest,
	NotCountedResult,
	OperatorChanges,
	OperatorControlSettings,
	OperatorControlSettingsUpdate,
} from '@wisp/contracts';
import {DataSource, EntityManager} from 'typeorm';

import {OperatorSettings} from '@core/operator-settings/operator-settings.entity';
import {OperatorSettingsService} from '@core/operator-settings/operator-settings.service';
import {Account} from '@modules/account/account.entity';
import {IS_DEMO} from '@modules/account/demo-account';

import {OperatorChange} from './operator-change.entity';

const LISTED_CHANGES = 20;

@Injectable()
export class OperatorControlsService {
	constructor(
		@InjectDataSource() private readonly dataSource: DataSource,
		private readonly operatorSettings: OperatorSettingsService,
	) {}

	async settings(): Promise<OperatorControlSettings> {
		const [{supportBanner, signUpDailyLimit, demoOpen, demoLimit}, demosAlive] = await Promise.all([
			this.operatorSettings.get(),
			this.dataSource.getRepository(Account).countBy(IS_DEMO),
		]);
		return {supportBanner, signUpDailyLimit, demoOpen, demoLimit, demosAlive};
	}

	async updateSettings(operatorId: string, update: OperatorControlSettingsUpdate): Promise<OperatorControlSettings> {
		await this.dataSource.transaction(async (manager) => {
			if (update.supportBanner !== undefined) {
				await manager.update(OperatorSettings, {id: 1}, {supportBanner: update.supportBanner});
				await log(manager, operatorId, {control: 'support_banner', value: update.supportBanner});
			}
			if (update.signUpDailyLimit !== undefined) {
				await manager.update(OperatorSettings, {id: 1}, {signUpDailyLimit: update.signUpDailyLimit});
				await log(manager, operatorId, {
					control: 'sign_up_daily_limit',
					value: String(update.signUpDailyLimit),
				});
			}
			if (update.demoOpen !== undefined) {
				await manager.update(OperatorSettings, {id: 1}, {demoOpen: update.demoOpen});
				await log(manager, operatorId, {control: 'demo_open', value: update.demoOpen ? 'open' : 'closed'});
			}
			if (update.demoLimit !== undefined) {
				await manager.update(OperatorSettings, {id: 1}, {demoLimit: update.demoLimit, demoLastFullAt: null});
				await log(manager, operatorId, {control: 'demo_limit', value: String(update.demoLimit)});
			}
		});
		return this.settings();
	}

	async setNotCounted(operatorId: string, {email, notCounted}: NotCountedRequest): Promise<NotCountedResult> {
		return this.dataSource.transaction(async (manager) => {
			const account = await manager.findOne(Account, {where: {email}, select: {id: true}});
			if (!account) return {matched: false};
			await manager.update(Account, {id: account.id}, {notCounted});
			await log(manager, operatorId, {
				control: 'not_counted',
				value: notCounted ? 'set' : 'cleared',
				accountId: account.id,
			});
			return {matched: true};
		});
	}

	async changes(): Promise<OperatorChanges> {
		const rows = await this.dataSource.getRepository(OperatorChange).find({
			relations: {operator: true},
			order: {createdAt: 'DESC'},
			take: LISTED_CHANGES,
		});
		return {
			changes: rows.map((row) => ({
				control: row.control,
				value: row.value,
				operator: row.operator?.email ?? null,
				at: row.createdAt.toISOString(),
			})),
		};
	}
}

function log(
	manager: EntityManager,
	operatorId: string,
	change: Pick<OperatorChange, 'control' | 'value'> & {accountId?: string},
): Promise<unknown> {
	return manager.insert(OperatorChange, {operatorId, ...change});
}
