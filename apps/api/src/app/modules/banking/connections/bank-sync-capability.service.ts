import {Injectable, Logger} from '@nestjs/common';
import {DataSource, IsNull, Not} from 'typeorm';

import {accountNotFound} from '@modules/account/account-not-found';
import {Account} from '@modules/account/account.entity';

import {BankConnection} from '../bank-connection.entity';
import {BANK_CONNECTION_PROVIDERS, BANK_CONNECTION_STATUSES, BANK_SYNC_STATUSES} from '../banking-sync.constants';
import {AiLimitsService} from '../categorization/limits/ai-limits.service';
import {BankingAuthorizationStateService} from './banking-authorization-state.service';
import {PendingProviderDeleteService} from './pending-provider-delete.service';

@Injectable()
export class BankSyncCapabilityService {
	private readonly logger = new Logger(BankSyncCapabilityService.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly pendingProviderDeletes: PendingProviderDeleteService,
		private readonly authorizationStateService: BankingAuthorizationStateService,
		private readonly aiLimits: AiLimitsService,
	) {}

	async setBankSync(accountId: Account['id'], enabled: boolean): Promise<void> {
		const pendingIdByReference = await this.dataSource.transaction(async (manager) => {
			const account = await manager
				.getRepository(Account)
				.findOne({where: {id: accountId}, lock: {mode: 'pessimistic_write'}});
			if (!account) throw accountNotFound();
			if (account.bankSyncEnabled !== enabled)
				await this.aiLimits.settleBeforePlanChange(manager, accountId, enabled);
			await manager.getRepository(Account).update({id: accountId}, {bankSyncEnabled: enabled});
			if (enabled) return new Map<string, string>();

			const connections = manager.getRepository(BankConnection);
			const withSession = await connections.find({
				select: {id: true, providerSessionId: true},
				where: {
					accountId,
					provider: BANK_CONNECTION_PROVIDERS.ENABLE_BANKING,
					providerSessionId: Not(IsNull()),
				},
				lock: {mode: 'pessimistic_write'},
			});
			await connections.update(
				{
					accountId,
					provider: BANK_CONNECTION_PROVIDERS.ENABLE_BANKING,
					status: BANK_CONNECTION_STATUSES.AUTHORIZED,
				},
				{
					status: BANK_CONNECTION_STATUSES.EXPIRED,
					nextSyncAt: null,
					syncStartedAt: null,
					syncStatus: BANK_SYNC_STATUSES.EXPIRED,
				},
			);
			await connections.update(
				{accountId, provider: BANK_CONNECTION_PROVIDERS.ENABLE_BANKING, providerSessionId: Not(IsNull())},
				{providerSessionId: null},
			);
			return this.pendingProviderDeletes.record(
				manager,
				BANK_CONNECTION_PROVIDERS.ENABLE_BANKING,
				'session',
				withSession.flatMap(({providerSessionId}) => (providerSessionId ? [providerSessionId] : [])),
			);
		});
		if (enabled) return;

		await this.pendingProviderDeletes.closeRecorded(pendingIdByReference);
		try {
			await this.authorizationStateService.removeForAccount(accountId);
		} catch {
			this.logger.warn('Failed to remove pending bank authorization states after bank sync was switched off.');
		}
	}
}
