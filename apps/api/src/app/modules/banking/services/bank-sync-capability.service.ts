import {Injectable, Logger, NotFoundException} from '@nestjs/common';
import {DataSource, IsNull, Not} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankConnection} from '../bank-connection.entity';
import {AiLimitsService} from '../categorization/limits/ai-limits.service';
import {BankingAuthorizationStateService} from './banking-authorization-state.service';
import {BANK_CONNECTION_PROVIDERS, BANK_CONNECTION_STATUSES, BANK_SYNC_STATUSES} from './banking-sync.constants';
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

	// apps/api/docs/banking-invariants.md, "Bank-sync capability": off ends sync and closes every consent, keeping every connection, account, transaction and run.
	async setBankSync(accountId: Account['id'], enabled: boolean): Promise<void> {
		const pendingIdByReference = await this.dataSource.transaction(async (manager) => {
			// apps/api/docs/banking-invariants.md, "Connection removal and sync coordination": lock the owner's account row before its connections.
			const account = await manager
				.getRepository(Account)
				.findOne({where: {id: accountId}, lock: {mode: 'pessimistic_write'}});
			if (!account) throw new NotFoundException('Account not found.');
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
			// apps/api/docs/banking-invariants.md, "Connection removal and sync coordination": a running sync's write is fenced by its sync status, so it rolls back.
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
			// apps/api/docs/banking-invariants.md, "Connection removal and sync coordination": switching bank sync off records its sessions first, then drops the confirmed ones.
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
