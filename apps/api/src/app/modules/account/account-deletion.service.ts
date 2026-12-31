import {Inject, Injectable, Logger} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import Redis from 'ioredis';
import {DataSource, EntityManager, IsNull, Not, Repository} from 'typeorm';

import {withTimeout} from '@core/async/with-timeout';
import {ConfigurationService} from '@core/config/config.service';
import {rawQuery} from '@core/database/raw-query';
import {transactionWithDeadlockRetry} from '@core/database/transaction-with-deadlock-retry';
import {EmailService} from '@core/email/email.service';
import {PersonalAccessToken} from '@core/personal-access-token/personal-access-token.entity';
import {REDIS} from '@core/redis/redis.constants';
import {SessionService} from '@core/session/session.service';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BANK_CONNECTION_PROVIDERS} from '@modules/banking/banking-sync.constants';
import {BankingConsentRevocationService} from '@modules/banking/connections/banking-consent-revocation.service';
import {PendingProviderDeleteService} from '@modules/banking/connections/pending-provider-delete.service';

import {writeAccountTally} from './account-counts';
import {AccountJobsService} from './account-jobs.service';
import {removeAccountRedisKeys} from './account-redis-keys';
import {AccountService} from './account.service';
import {TwoFactorService} from './two-factor.service';

const AFTER_DELETION_STEP_TIMEOUT_MS = 5_000;
export const ACCOUNT_DELETED_EMAIL_SUBJECT = 'Your Wisp account has been deleted';

function connectionsWithSession(repository: Repository<BankConnection>, accountId: Account['id']) {
	return repository.find({
		select: {id: true, providerSessionId: true},
		where: {accountId, providerSessionId: Not(IsNull())},
	});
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
		private readonly accountService: AccountService,
		private readonly sessionService: SessionService,
		private readonly dataSource: DataSource,
		private readonly emailService: EmailService,
		@Inject(REDIS) private readonly redis: Redis,
		private readonly configService: ConfigurationService,
		private readonly consentRevocationService: BankingConsentRevocationService,
		@InjectRepository(BankConnection)
		private readonly bankConnectionRepository: Repository<BankConnection>,
		private readonly twoFactorService: TwoFactorService,
		private readonly clock: Clock,
		private readonly pendingProviderDeletes: PendingProviderDeleteService,
		private readonly accountJobs: AccountJobsService,
	) {}

	async deleteAccount(accountId: Account['id'], password: Account['password'], twoFactorCode: string | undefined) {
		const account = await this.accountService.findById(accountId);
		await this.twoFactorService.confirmIdentity(account, password, twoFactorCode);
		await this.remove(account, {farewell: true});
	}

	async remove(account: Account, {farewell}: {farewell: boolean}): Promise<void> {
		const accountId = account.id;
		await this.sessionService.revokeAllCredentials(accountId, null);

		const withSession = await connectionsWithSession(this.bankConnectionRepository, accountId);
		const unconfirmed = await this.consentRevocationService.revokeSessions(withSession);

		const savedSince = await transactionWithDeadlockRetry(this.dataSource, async (manager) => {
			await lockAccount(manager, accountId);
			const provider = BANK_CONNECTION_PROVIDERS.ENABLE_BANKING;
			await this.pendingProviderDeletes.record(manager, provider, 'session', unconfirmed);
			return this.deleteLocked(manager, accountId, withSession);
		});
		void this.pendingProviderDeletes.closeRecorded(savedSince);
		await this.removeLeftovers(accountId);

		if (farewell) await this.sendFarewellEmail(account);
	}

	async removeIf(accountId: Account['id'], stillDue: (manager: EntityManager) => Promise<boolean>): Promise<boolean> {
		const sessionsToClose = await this.dataSource.transaction(async (manager) => {
			await lockAccount(manager, accountId);
			await lockAccessTokens(manager, accountId);
			return (await stillDue(manager)) ? this.deleteLocked(manager, accountId, []) : null;
		});
		if (!sessionsToClose) return false;
		void this.pendingProviderDeletes.closeRecorded(sessionsToClose);
		try {
			await this.sessionService.revokeAllCredentials(accountId, null);
		} catch {
			this.logger.warn("Failed to end the account's sessions during account deletion.");
		}
		await this.removeLeftovers(accountId);
		return true;
	}

	private async deleteLocked(
		manager: EntityManager,
		accountId: Account['id'],
		alreadyTried: readonly Pick<BankConnection, 'providerSessionId'>[],
	) {
		const tried = new Set(alreadyTried.map(({providerSessionId}) => providerSessionId));
		const current = await connectionsWithSession(manager.getRepository(BankConnection), accountId);
		const named = new Set(current.map(({providerSessionId}) => providerSessionId));
		await writeAccountTally(manager, accountId, dateInAppTimeZone(this.clock.now()));
		await manager.delete(Account, {id: accountId});
		return this.pendingProviderDeletes.record(
			manager,
			BANK_CONNECTION_PROVIDERS.ENABLE_BANKING,
			'session',
			[...named].flatMap((reference) => (reference && !tried.has(reference) ? [reference] : [])),
		);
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
					to: account.email,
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
