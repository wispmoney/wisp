import {Injectable, Logger, NotFoundException} from '@nestjs/common';
import {DataSource, IsNull, Not} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankConnection} from '../bank-connection.entity';
import {AiLimitsService} from '../categorization/limits/ai-limits.service';
import {BankingAuthorizationStateService} from './banking-authorization-state.service';
import {BankingConsentRevocationService} from './banking-consent-revocation.service';
import {BANK_CONNECTION_PROVIDERS, BANK_CONNECTION_STATUSES, BANK_SYNC_STATUSES} from './banking-sync.constants';
import {PendingProviderDeleteService} from './pending-provider-delete.service';

/** Grants or takes away an account's bank-sync capability (`Account.bankSyncEnabled`). */
@Injectable()
export class BankSyncCapabilityService {
	private readonly logger = new Logger(BankSyncCapabilityService.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly consentRevocationService: BankingConsentRevocationService,
		private readonly pendingProviderDeletes: PendingProviderDeleteService,
		private readonly authorizationStateService: BankingAuthorizationStateService,
		private readonly aiLimits: AiLimitsService,
	) {}

	/**
	 * Off closes every bank consent the account holds and ends its connections' sync, keeping every connection,
	 * account, transaction and run: the bank accounts stay as the owner left them, without live sync.
	 */
	async setBankSync(accountId: Account['id'], enabled: boolean): Promise<void> {
		const dropped = await this.dataSource.transaction(async (manager) => {
			// The lock order of banking-invariants.md: the owner's account row before its connections.
			const account = await manager
				.getRepository(Account)
				.findOne({where: {id: accountId}, lock: {mode: 'pessimistic_write'}});
			if (!account) throw new NotFoundException('Account not found.');
			if (account.bankSyncEnabled !== enabled)
				await this.aiLimits.settleBeforePlanChange(manager, accountId, enabled);
			await manager.getRepository(Account).update({id: accountId}, {bankSyncEnabled: enabled});
			if (enabled) return {sessions: [], pendingIdByReference: new Map<string, string>()};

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
			// A sync still running loses its fenced write on the changed sync status and rolls back.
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
			// Kept before the provider is asked, so a session is never dropped unrecorded; confirmed ones go below.
			const pendingIdByReference = await this.pendingProviderDeletes.record(
				manager,
				BANK_CONNECTION_PROVIDERS.ENABLE_BANKING,
				'session',
				withSession.flatMap(({providerSessionId}) => (providerSessionId ? [providerSessionId] : [])),
			);
			return {sessions: withSession, pendingIdByReference};
		});
		if (enabled) return;

		// Provider calls stay outside the transaction; revocation is best-effort and logs its own failures.
		const unconfirmed = await this.consentRevocationService.revokeSessions(dropped.sessions);
		await this.pendingProviderDeletes.forgetConfirmed(dropped.pendingIdByReference, unconfirmed);
		try {
			await this.authorizationStateService.removeForAccount(accountId);
		} catch {
			this.logger.warn('Failed to remove pending bank authorization states after bank sync was switched off.');
		}
	}
}
