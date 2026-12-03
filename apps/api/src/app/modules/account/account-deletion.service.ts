import {Inject, Injectable, Logger} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import Redis from 'ioredis';
import {DataSource, IsNull, Not, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {EmailService} from '@core/email/email.service';
import {REDIS} from '@core/redis/redis.constants';
import {SessionService} from '@core/session/session.service';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankDisconnectRetryService} from '@modules/banking/services/bank-disconnect-retry.service';
import {BankingAuthorizationStateService} from '@modules/banking/services/banking-authorization-state.service';
import {BankingConsentRevocationService} from '@modules/banking/services/banking-consent-revocation.service';

import {writeAccountTally} from './account-counts';
import {AccountService} from './account.service';
import {
	emailChangeKey,
	revokePasswordResetToken,
	signupCodeKey,
	signupCodeSendsKey,
	twoFactorSetupKey,
} from './auth-secret-keys';
import {TwoFactorService} from './two-factor.service';

const ACCOUNT_DELETED_EMAIL_SUBJECT = 'Your Wisp account has been deleted';
export {ACCOUNT_DELETED_EMAIL_SUBJECT};
export const ACCOUNT_DELETED_MESSAGE = 'Account has been deleted.';

@Injectable()
export class AccountDeletionService {
	private readonly logger = new Logger(AccountDeletionService.name);

	constructor(
		private readonly accountService: AccountService,
		private readonly sessionService: SessionService,
		private readonly authorizationStateService: BankingAuthorizationStateService,
		private readonly dataSource: DataSource,
		private readonly emailService: EmailService,
		@Inject(REDIS) private readonly redis: Redis,
		private readonly configService: ConfigurationService,
		private readonly consentRevocationService: BankingConsentRevocationService,
		@InjectRepository(BankConnection)
		private readonly bankConnectionRepository: Repository<BankConnection>,
		private readonly twoFactorService: TwoFactorService,
		private readonly clock: Clock,
		private readonly bankDisconnectRetryService: BankDisconnectRetryService,
	) {}

	async deleteAccount(accountId: Account['id'], password: Account['password'], twoFactorCode: string | undefined) {
		const account = await this.accountService.findById(accountId);
		await this.twoFactorService.confirmIdentity(account, password, twoFactorCode);
		await this.remove(account, {farewell: true});
		return {message: ACCOUNT_DELETED_MESSAGE};
	}

	/**
	 * Deletes the account and everything it holds, ending its sessions, tokens and bank consents. `farewell` emails the
	 * address once the account is gone.
	 */
	async remove(account: Account, {farewell}: {farewell: boolean}): Promise<void> {
		const accountId = account.id;
		await this.sessionService.revokeAllCredentials(accountId, null);

		// Close every bank consent at the provider first: once the rows are gone, Wisp can no longer name the sessions,
		// so the ones the provider did not confirm are kept in retry jobs. This takes no sync lease. A sync still
		// running finds its connection gone at its fenced write and rolls back.
		const unconfirmed = await this.consentRevocationService.revokeSessions(
			await this.bankConnectionRepository.find({
				select: {id: true, providerSessionId: true},
				where: {accountId, providerSessionId: Not(IsNull())},
			}),
		);
		try {
			await this.bankDisconnectRetryService.retryLater(unconfirmed);
		} catch {
			this.logger.error(
				`Failed to schedule ${unconfirmed.length} bank disconnect retries during account deletion.`,
			);
		}

		await this.dataSource.transaction(async (manager) => {
			await writeAccountTally(manager, accountId, dateInAppTimeZone(this.clock.now()));
			await manager.delete(Account, {id: accountId});
		});

		await this.removeOutstandingTokens(accountId);
		try {
			await this.authorizationStateService.removeForAccount(accountId);
		} catch {
			this.logger.warn('Failed to remove pending bank authorization states during account deletion.');
		}
		try {
			await this.emailService.cancelPendingForAccount(accountId);
		} catch {
			this.logger.warn('Failed to cancel pending emails during account deletion.');
		}

		if (farewell) await this.sendFarewellEmail(account);
	}

	private async removeOutstandingTokens(accountId: Account['id']): Promise<void> {
		const emailPrefix = this.configService.get('EMAIL_VERIFICATION_REDIS_KEY');
		try {
			await this.redis.del(
				signupCodeKey(emailPrefix, accountId),
				signupCodeSendsKey(emailPrefix, accountId),
				emailChangeKey(emailPrefix, accountId),
				twoFactorSetupKey(emailPrefix, accountId),
			);
			await revokePasswordResetToken(this.redis, this.configService.get('PASSWORD_RESET_REDIS_KEY'), accountId);
		} catch {
			this.logger.warn('Failed to remove outstanding codes and links during account deletion.');
		}
	}

	private async sendFarewellEmail(account: Account): Promise<void> {
		try {
			await this.emailService.send(
				{
					to: account.email,
					subject: ACCOUNT_DELETED_EMAIL_SUBJECT,
					template: 'account-deleted',
					context: {name: account.name},
				},
				account.id,
			);
		} catch {
			this.logger.warn('Failed to enqueue the account-deleted email.');
		}
	}
}
