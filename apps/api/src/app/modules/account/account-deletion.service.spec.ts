import {INVALID_PASSWORD_CODE} from '@wisp/contracts';
import Redis from 'ioredis';
import {DataSource, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {EmailService} from '@core/email/email.service';
import {authError} from '@core/errors/wisp-error';
import {SessionService} from '@core/session/session.service';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankingConsentRevocationService} from '@modules/banking/services/banking-consent-revocation.service';
import {PendingProviderDeleteService} from '@modules/banking/services/pending-provider-delete.service';

import {AccountDeletionService} from './account-deletion.service';
import {AccountService} from './account.service';
import {TwoFactorService} from './two-factor.service';

function buildService() {
	const account = {
		id: 'account-id',
		name: 'Test Account',
		email: 'account@test.com',
		isEmailVerified: true,
		password: 'argon2-hash',
		createdAt: new Date(),
		updatedAt: new Date(),
	} as Account;

	const accountService = {
		findById: jest.fn().mockResolvedValue(account),
	};
	const twoFactorService = {
		confirmIdentity: jest.fn().mockResolvedValue(undefined),
	};
	const sessionService = {
		revokeAllCredentials: jest.fn().mockResolvedValue({message: ''}),
	};
	const dataSource = {
		transaction: jest.fn(async (callback: (manager: unknown) => Promise<void>) =>
			callback({
				delete: jest.fn().mockResolvedValue({affected: 1}),
				queryRunner: {query: jest.fn().mockResolvedValue({records: [], affected: 0})},
				createQueryBuilder: jest.fn(emptyQueryBuilder),
				getRepository: jest.fn(() => ({find: jest.fn().mockResolvedValue([])})),
			}),
		),
	};
	const emailService = {
		send: jest.fn().mockResolvedValue(undefined),
		cancelPendingForAccount: jest.fn().mockResolvedValue(undefined),
	};
	const redis = {
		del: jest.fn().mockResolvedValue(1),
		get: jest.fn().mockResolvedValue(null),
		smembers: jest.fn().mockResolvedValue([]),
	};
	const configService = {
		get: jest.fn().mockReturnValue('test-key-prefix'),
	};
	const consentRevocationService = {
		revokeSessions: jest.fn().mockResolvedValue([]),
	};
	const bankConnectionRepository = {
		find: jest.fn().mockResolvedValue([]),
	};

	const service = new AccountDeletionService(
		accountService as unknown as AccountService,
		sessionService as unknown as SessionService,
		dataSource as unknown as DataSource,
		emailService as unknown as EmailService,
		redis as unknown as Redis,
		configService as unknown as ConfigurationService,
		consentRevocationService as unknown as BankingConsentRevocationService,
		bankConnectionRepository as unknown as Repository<BankConnection>,
		twoFactorService as unknown as TwoFactorService,
		new Clock(),
		{
			record: jest.fn().mockResolvedValue(new Map()),
			closeRecorded: jest.fn().mockResolvedValue(undefined),
		} as unknown as PendingProviderDeleteService,
	);

	return {
		service,
		account,
		accountService,
		sessionService,
		dataSource,
		emailService,
		redis,
		consentRevocationService,
		twoFactorService,
	};
}

describe('AccountDeletionService', () => {
	it('rejects a failed password confirmation and performs no destructive step', async () => {
		const {service, twoFactorService, sessionService, dataSource, consentRevocationService} = buildService();
		const refusal = authError(401, INVALID_PASSWORD_CODE);
		twoFactorService.confirmIdentity.mockRejectedValue(refusal);

		await expect(service.deleteAccount('account-id', 'wrong-password', undefined)).rejects.toBe(refusal);
		expect(sessionService.revokeAllCredentials).not.toHaveBeenCalled();
		expect(consentRevocationService.revokeSessions).not.toHaveBeenCalled();
		expect(dataSource.transaction).not.toHaveBeenCalled();
	});

	it('cancels pending emails for the deleted account', async () => {
		const {service, account, emailService} = buildService();

		await service.deleteAccount(account.id, 'correct-password', undefined);

		expect(emailService.cancelPendingForAccount).toHaveBeenCalledWith(account.id);
	});

	it('succeeds even when post-deletion cleanup fails', async () => {
		const {service, account, redis, emailService} = buildService();
		redis.del.mockRejectedValue(new Error('redis down'));
		emailService.send.mockRejectedValue(new Error('queue down'));

		await expect(service.deleteAccount(account.id, 'correct-password', undefined)).resolves.toEqual({
			message: 'Account deleted.',
		});
	});
});

function emptyQueryBuilder(): unknown {
	const results: Record<string, () => Promise<unknown>> = {getRawOne: async () => undefined};
	const builder: object = new Proxy({}, {get: (_target, name: string) => results[name] ?? (() => builder)});
	return builder;
}
