import {Inject, Injectable, Logger} from '@nestjs/common';
import Redis from 'ioredis';
import {DataSource, EntityManager, IsNull, Not} from 'typeorm';

import {withTimeout} from '@core/async/with-timeout';
import {ConfigurationService} from '@core/config/config.service';
import {rawQuery} from '@core/database/raw-query';
import {transactionWithDeadlockRetry} from '@core/database/transaction-with-deadlock-retry';
import {emailOf} from '@core/demo/demo-locks';
import {EmailService} from '@core/email/email.service';
import {PersonalAccessToken} from '@core/personal-access-token/personal-access-token.entity';
import {REDIS} from '@core/redis/redis.constants';
import {SessionService} from '@core/session/session.service';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BANK_CONNECTION_PROVIDERS} from '@modules/banking/banking-sync.constants';
import {PendingProviderDeleteService} from '@modules/banking/connections/pending-provider-delete.service';

import {writeAccountTally} from './account-counts';
import {AccountJobsService} from './account-jobs.service';
import {removeAccountRedisKeys} from './account-redis-keys';
import {TwoFactorService} from './two-factor.service';

const AFTER_DELETION_STEP_TIMEOUT_MS = 5_000;
export const ACCOUNT_DELETED_EMAIL_SUBJECT = 'Your Wisp account has been deleted';

async function openBankSessions(manager: EntityManager, accountId: Account['id']): Promise<string[]> {
	const connections = await manager.find(BankConnection, {
		select: {id: true, providerSessionId: true},
		where: {accountId, providerSessionId: Not(IsNull())},
	});
	return [...new Set(connections.flatMap(({providerSessionId}) => providerSessionId ?? []))];
}

function lockAccount(manager: EntityManager, accountId: Account['id']) {
	return rawQuery(manager, 'SELECT "id" FROM "accounts" WHERE "id" = $1 FOR UPDATE', [accountId]);
}

function lockAccessTokens(manager: EntityManager, accountId: Account['id']) {
	return manager.find(PersonalAccessToken, {
		select: {id: true},
		where: {accountId},
		lock: {mode: 'pessimistic_write'},
	});
}

@Injectable()
export class AccountDeletionService {
	private readonly logger = new Logger(AccountDeletionService.name);

	constructor(
		private readonly sessionService: SessionService,
		private readonly dataSource: DataSource,
		private readonly emailService: EmailService,
		@Inject(REDIS) private readonly redis: Redis,
		private readonly configService: ConfigurationService,
		private readonly twoFactorService: TwoFactorService,
		private readonly clock: Clock,
		private readonly pendingProviderDeletes: PendingProviderDeleteService,
		private readonly accountJobs: AccountJobsService,
	) {}

	async deleteAccount(account: Account, password: string, twoFactorCode: string | undefined) {
		await this.twoFactorService.confirmIdentity(account, password, twoFactorCode);
		await this.remove(account.id);
		await this.sendFarewellEmail(account);
	}

	async remove(
		accountId: Account['id'],
		stillDue: (manager: EntityManager) => boolean | Promise<boolean> = () => true,
	): Promise<boolean> {
		const sessionsToClose = await transactionWithDeadlockRetry(this.dataSource, async (manager) => {
			await lockAccount(manager, accountId);
			await lockAccessTokens(manager, accountId);
			return (await stillDue(manager)) ? this.deleteLocked(manager, accountId) : null;
		});
		if (!sessionsToClose) return false;
		void this.pendingProviderDeletes.closeRecorded(sessionsToClose);
		await this.endLogins(accountId);
		await this.removeLeftovers(accountId);
		return true;
	}

	private async deleteLocked(manager: EntityManager, accountId: Account['id']) {
		const sessions = await openBankSessions(manager, accountId);
		await writeAccountTally(manager, accountId, dateInAppTimeZone(this.clock.now()));
		await manager.delete(Account, {id: accountId});
		return this.pendingProviderDeletes.record(
			manager,
			BANK_CONNECTION_PROVIDERS.ENABLE_BANKING,
			'session',
			sessions,
		);
	}

	private async endLogins(accountId: Account['id']): Promise<void> {
		try {
			await withTimeout(
				this.sessionService.revokeAllOtherSessions(accountId, null),
				AFTER_DELETION_STEP_TIMEOUT_MS,
			);
		} catch {
			this.logger.warn("Failed to end the account's sessions during account deletion.");
		}
	}

	private async removeLeftovers(accountId: Account['id']): Promise<void> {
		try {
			await withTimeout(
				removeAccountRedisKeys(this.redis, this.configService, accountId),
				AFTER_DELETION_STEP_TIMEOUT_MS,
			);
		} catch {
			this.logger.warn("Failed to remove the account's Redis keys during account deletion.");
		}
		try {
			await withTimeout(this.accountJobs.removeAll(accountId), AFTER_DELETION_STEP_TIMEOUT_MS);
		} catch {
			this.logger.warn("Failed to remove some of the account's queued jobs during account deletion.");
		}
	}

	private async sendFarewellEmail(account: Account): Promise<void> {
		try {
			const queued = this.emailService.send(
				{
					to: emailOf(account),
					subject: ACCOUNT_DELETED_EMAIL_SUBJECT,
					template: 'account-deleted',
					context: {},
				},
				account.id,
			);
			await withTimeout(queued, AFTER_DELETION_STEP_TIMEOUT_MS);
		} catch {
			this.logger.warn('Failed to enqueue the account-deleted email.');
		}
	}
}
