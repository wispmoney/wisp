import {jest} from '@jest/globals';
import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication} from '@nestjs/common';
import {Job, Queue} from 'bullmq';
import Redis from 'ioredis';
import {generateKeyPairSync, randomUUID} from 'node:crypto';
import {Repository} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {
	BANK_CONNECTION_SYNC_QUEUE,
	DISPATCH_BANK_CONNECTION_SYNCS_JOB,
	SYNC_BANK_CONNECTION_JOB,
} from '@modules/banking/sync/banking-sync-queue.constants';
import {BankingSyncQueueService} from '@modules/banking/sync/banking-sync-queue.service';
import {BankingSyncProcessor} from '@modules/banking/sync/banking-sync.processor';
import {BankingSyncService} from '@modules/banking/sync/banking-sync.service';
import {EnableBankingClient, EnableBankingClientError} from '@modules/banking/sync/enable-banking.client';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {VERIFIED_ACCOUNT_EMAIL} from '../../../scripts/seed-data/seed.constants';
import {OPERATOR_ALERT_E2E_EMAIL, enableFileImportE2e, enableOperatorAlertsE2e, getApp} from '../../setup/e2e.setup';
import {MailpitResponse} from '../../types/mailpit';
import {fetchedTransactions} from '../../utils/banking-utils';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {waitFor} from '../../utils/wait-utils';

enableFileImportE2e();
enableOperatorAlertsE2e();

process.env.ENABLE_BANKING_API_URL = 'https://provider.example.test';
process.env.ENABLE_BANKING_APPLICATION_ID = 'test-only-placeholder';
process.env.ENABLE_BANKING_PRIVATE_KEY_B64 = Buffer.from(
	generateKeyPairSync('rsa', {modulusLength: 2048}).privateKey.export({type: 'pkcs8', format: 'pem'}),
).toString('base64');

describe('BankConnectionController', () => {
	let app: INestApplication;
	let account: Account;
	let fixtures: BankingFixtures;
	let bankConnectionRepository: Repository<BankConnection>;
	let bankAccountRepository: Repository<BankAccount>;
	let redis: Redis;
	let enableBankingClient: EnableBankingClient;
	let getAspsps: jest.SpiedFunction<EnableBankingClient['getAspsps']>;
	let startAuthorization: jest.SpiedFunction<EnableBankingClient['startAuthorization']>;
	let getSessionAccounts: jest.SpiedFunction<EnableBankingClient['getSessionAccounts']>;
	let getAccountBalances: jest.SpiedFunction<EnableBankingClient['getAccountBalances']>;
	let getAccountTransactions: jest.SpiedFunction<EnableBankingClient['getAccountTransactions']>;
	const sessionAccountIdsBySession = new Map<string, string[]>();

	beforeAll(async () => {
		app = getApp();
		const seededAccount = await app.get(AccountService).findByEmail(VERIFIED_ACCOUNT_EMAIL);
		if (!seededAccount) throw new Error('Test account was not seeded.');
		account = seededAccount;

		fixtures = new BankingFixtures(app);
		bankConnectionRepository = fixtures.connections;
		bankAccountRepository = fixtures.bankAccounts;
		redis = app.get<Redis>(REDIS);
		enableBankingClient = app.get(EnableBankingClient);
		getAspsps = jest.spyOn(enableBankingClient, 'getAspsps');
		startAuthorization = jest.spyOn(enableBankingClient, 'startAuthorization');
		jest.spyOn(enableBankingClient, 'createSession');
		getSessionAccounts = jest.spyOn(enableBankingClient, 'getSessionAccounts');
		getSessionAccounts.mockImplementation(async (sessionId) => ({
			status: 'AUTHORIZED',
			accountIds: sessionAccountIdsBySession.get(sessionId) ?? [],
		}));
		getAccountBalances = jest.spyOn(enableBankingClient, 'getAccountBalances');
		getAccountTransactions = jest.spyOn(enableBankingClient, 'getAccountTransactions');
		jest.spyOn(enableBankingClient, 'deleteSession').mockResolvedValue(undefined);

		getAspsps.mockResolvedValue([
			{
				name: 'ABN AMRO',
				country: 'NL',
				maximumConsentValiditySeconds: 60 * 60 * 24 * 90,
			},
		]);
		startAuthorization.mockResolvedValue({
			url: 'https://auth.example.test/authorize',
			authorizationId: randomUUID(),
		});

		await bankConnectionRepository
			.createQueryBuilder()
			.delete()
			.where('accountId = :accountId', {accountId: account.id})
			.execute();
	});

	beforeEach(async () => {
		await redis.del('banking:aspsp-catalog:NL');
	});

	afterAll(async () => {
		await bankConnectionRepository
			.createQueryBuilder()
			.delete()
			.where('accountId = :accountId', {accountId: account.id})
			.execute();
		jest.restoreAllMocks();
	});

	it('reconciles bank account activity from the provider account set', async () => {
		const {connection, bankAccounts} = await createAuthorizedConnectionFixture(
			'account-reconciliation-session',
			['account-keep', 'account-remove', 'account-reappear'].map((providerAccountId) => ({
				providerAccountId,
				identificationHash: `hash-${providerAccountId}`,
			})),
		);
		await bankAccountRepository.update({id: bankAccounts[2].id}, {isActive: false});
		sessionAccountIdsBySession.set('account-reconciliation-session', ['account-keep', 'account-reappear']);
		getAccountBalances.mockResolvedValue([]);
		getAccountTransactions.mockResolvedValue(fetchedTransactions([]));

		try {
			const response = await app.get(BankingSyncService).synchronizeAutomatically(connection.id);

			expect(response).toMatchObject({status: 'SUCCEEDED'});
			expect(await bankAccountRepository.findOneBy({id: bankAccounts[0].id})).toMatchObject({
				isActive: true,
			});
			expect(await bankAccountRepository.findOneBy({id: bankAccounts[1].id})).toMatchObject({
				isActive: false,
			});
			expect(await bankAccountRepository.findOneBy({id: bankAccounts[2].id})).toMatchObject({
				isActive: true,
			});
		} finally {
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('preserves bank account activity when the provider account set is unavailable', async () => {
		const {connection, bankAccounts} = await createAuthorizedConnectionFixture(
			'account-reconciliation-failure-session',
			['account-still-active', 'account-still-inactive'].map((providerAccountId) => ({
				providerAccountId,
				identificationHash: `hash-${providerAccountId}`,
			})),
		);
		await bankAccountRepository.update({id: bankAccounts[1].id}, {isActive: false});
		getSessionAccounts.mockRejectedValueOnce(new EnableBankingClientError('provider_unreachable'));
		getAccountBalances.mockResolvedValue([]);
		getAccountTransactions.mockResolvedValue(fetchedTransactions([]));

		try {
			const response = await app.get(BankingSyncService).synchronizeAutomatically(connection.id);

			expect(response).toMatchObject({
				status: 'PARTIAL',
			});
			expect(await bankAccountRepository.findOneBy({id: bankAccounts[0].id})).toMatchObject({
				isActive: true,
			});
			expect(await bankAccountRepository.findOneBy({id: bankAccounts[1].id})).toMatchObject({
				isActive: false,
			});
		} finally {
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('dispatches every due connection past one that cannot be queued, writing QUEUED before its job', async () => {
		const longAgo = new Date('2001-01-01T00:00:00.000Z');
		const dispatchAt = new Date('2001-01-02T00:00:00.000Z');
		const [failing, queued, owned] = await Promise.all(
			['dispatch-failing', 'dispatch-queued', 'dispatch-owned'].map(async (session) => {
				const {connection} = await createAuthorizedConnection(session);
				await bankConnectionRepository.update(connection.id, {nextSyncAt: longAgo, syncStatus: 'SUCCEEDED'});
				return connection;
			}),
		);
		const queue = app.get<Queue>(getQueueToken(BANK_CONNECTION_SYNC_QUEUE));
		const ownedJob = await queue.add(
			SYNC_BANK_CONNECTION_JOB,
			{connectionId: owned.id},
			{jobId: `bank-connection-sync-${owned.id}`, delay: 60 * 60 * 1000},
		);
		const statusesWhenAdded = new Map<string, string>();
		const add = jest.spyOn(queue, 'add').mockImplementation(async (_name, data) => {
			const connectionId = (data as {connectionId: string}).connectionId;
			statusesWhenAdded.set(
				connectionId,
				(await bankConnectionRepository.findOneByOrFail({id: connectionId})).syncStatus,
			);
			if (connectionId === failing.id) throw new Error('Redis unavailable');
			return undefined as never;
		});

		try {
			const enqueued = await app.get(BankingSyncQueueService).dispatchDueConnections(dispatchAt);

			expect(enqueued).toBe(1);
			expect(add.mock.calls.map(([, data]) => (data as {connectionId: string}).connectionId).sort()).toEqual(
				[failing.id, queued.id].sort(),
			);
			expect(statusesWhenAdded.get(queued.id)).toBe('QUEUED');
			expect(await bankConnectionRepository.findOneByOrFail({id: failing.id})).toMatchObject({
				syncStatus: 'QUEUED',
				nextSyncAt: longAgo,
			});
			expect(await bankConnectionRepository.findOneByOrFail({id: owned.id})).toMatchObject({
				syncStatus: 'SUCCEEDED',
			});
		} finally {
			add.mockRestore();
			await ownedJob.remove();
			await bankConnectionRepository.delete([failing.id, queued.id, owned.id]);
		}
	});

	it('sends the operator nothing when a scheduled run fails for one connection only', async () => {
		const {connection} = await createAuthorizedConnection('operator-alert-one-connection');
		await bankConnectionRepository.update(connection.id, {nextSyncAt: new Date(Date.now() - 60_000)});
		getSessionAccounts.mockRejectedValueOnce(new EnableBankingClientError('UNAUTHORIZED_ACCESS', 401));
		await EmailUtils.clearEmails(MAILPIT_API_URL);

		try {
			await app.get(BankingSyncProcessor).process(scheduledRun());

			await waitFor(
				() => bankConnectionRepository.findOneByOrFail({id: connection.id}),
				(saved) => saved.syncStatus === 'FAILED',
			);
			expect(await EmailUtils.findEmailByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL)).toBeUndefined();
		} finally {
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('emails the operator once a day when a scheduled run fails as a whole', async () => {
		const outage = Object.assign(new Error('connect ECONNREFUSED'), {name: 'ExampleDatabaseOutage'});
		const dispatch = jest
			.spyOn(app.get(BankingSyncQueueService), 'dispatchDueConnections')
			.mockRejectedValue(outage);
		await EmailUtils.clearEmails(MAILPIT_API_URL);

		try {
			await expect(app.get(BankingSyncProcessor).process(scheduledRun())).rejects.toBe(outage);

			const email = await EmailUtils.findEmailByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL);
			expect(email).toMatchObject({Subject: 'Wisp: scheduled bank sync failed'});
			expect(email?.Text).toContain('ExampleDatabaseOutage');
			expect(email?.Text).not.toContain('ECONNREFUSED');

			await expect(app.get(BankingSyncProcessor).process(scheduledRun())).rejects.toBe(outage);
			await EmailUtils.findEmailByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL);
			const response = await fetch(`${MAILPIT_API_URL}/api/v1/messages`);
			const {messages} = (await response.json()) as MailpitResponse;
			expect(
				messages.filter((message) => message.To.some((to) => to.Address === OPERATOR_ALERT_E2E_EMAIL)),
			).toHaveLength(1);
		} finally {
			dispatch.mockRestore();
		}
	});

	type BankAccountFixture = {
		providerAccountId: string;
		identificationHash: string;
		details?: string;
		currency?: string;
		iban?: string;
		name?: string;
	};

	function scheduledRun(): Job {
		return {name: DISPATCH_BANK_CONNECTION_SYNCS_JOB, data: {}} as Job;
	}

	async function createAuthorizedConnection(providerSessionId: string) {
		const {connection, bankAccounts} = await createAuthorizedConnectionFixture(providerSessionId, [
			{
				providerAccountId: 'sync-provider-account',
				identificationHash: `hash-${providerSessionId}`,
				details: 'Test account',
			},
		]);
		return {connection, bankAccount: bankAccounts[0]};
	}

	async function createAuthorizedConnectionFixture(
		providerSessionId: string,
		bankAccountFixtures: BankAccountFixture[],
		aspspName = 'ABN AMRO',
		owner: Pick<Account, 'id'> = account,
	) {
		const connection = await fixtures.createConnection(owner, {
			aspspName,
			providerSessionId: app.get(BankingEncryptionService).encrypt(providerSessionId),
			consentValidUntil: new Date(Date.now() + 60 * 60 * 1000),
			nextSyncAt: new Date(Date.now() - 60 * 1000),
		});
		const bankAccounts = await fixtures.createBankAccounts(
			connection,
			bankAccountFixtures.map((bankAccount) => ({name: 'Sync account', ...bankAccount})),
		);
		sessionAccountIdsBySession.set(
			providerSessionId,
			bankAccounts.map((bankAccount) => bankAccount.providerAccountId),
		);
		return {connection, bankAccounts};
	}
});
