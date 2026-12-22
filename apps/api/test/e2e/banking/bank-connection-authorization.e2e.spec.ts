import {jest} from '@jest/globals';
import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication} from '@nestjs/common';
import {Queue} from 'bullmq';
import Redis from 'ioredis';
import {generateKeyPairSync, randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource, In, Repository} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {AccountDeletionService} from '@modules/account/account-deletion.service';
import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {addDays} from '@modules/banking/banking.utils';
import {BankConnectionCallbackResult} from '@modules/banking/connections/bank-connection-callback-result';
import {BankingAuthorizationStateService} from '@modules/banking/connections/banking-authorization-state.service';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {BankSyncRun} from '@modules/banking/sync/bank-sync-run.entity';
import {BankingConnectionLockService} from '@modules/banking/sync/banking-connection-lock.service';
import {BANK_CONNECTION_SYNC_QUEUE} from '@modules/banking/sync/banking-sync-queue.constants';
import {EnableBankingClient, EnableBankingClientError} from '@modules/banking/sync/enable-banking.client';
import {EnableBankingSession, EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';
import {AccountHistoryWriterService} from '@modules/banking/transactions/account-history-writer.service';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD} from '../../../scripts/seed-data/seed.constants';
import {enableFileImportE2e, enableOperatorAlertsE2e, getApp, loginAgent} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {fetchedTransactions, pendingProviderDeletes, sweepPendingProviderDeletes} from '../../utils/banking-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {refusal} from '../../utils/refusal';
import {lockWaits, waitFor} from '../../utils/wait-utils';

enableFileImportE2e();
enableOperatorAlertsE2e();

process.env.ENABLE_BANKING_API_URL = 'https://provider.example.test';
process.env.ENABLE_BANKING_APPLICATION_ID = 'test-only-placeholder';
process.env.ENABLE_BANKING_PRIVATE_KEY_B64 = Buffer.from(
	generateKeyPairSync('rsa', {modulusLength: 2048}).privateKey.export({type: 'pkcs8', format: 'pem'}),
).toString('base64');

describe('BankConnectionController', () => {
	let app: INestApplication;
	let httpServer: Server;
	let verifiedAgent: TestAgent;
	let account: Account;
	let fixtures: BankingFixtures;
	let bankConnectionRepository: Repository<BankConnection>;
	let bankAccountRepository: Repository<BankAccount>;
	let bankSyncRunRepository: Repository<BankSyncRun>;
	let redis: Redis;
	let enableBankingClient: EnableBankingClient;
	let getAspsps: jest.SpiedFunction<EnableBankingClient['getAspsps']>;
	let startAuthorization: jest.SpiedFunction<EnableBankingClient['startAuthorization']>;
	let createSession: jest.SpiedFunction<EnableBankingClient['createSession']>;
	let getSessionAccounts: jest.SpiedFunction<EnableBankingClient['getSessionAccounts']>;
	let getAccountBalances: jest.SpiedFunction<EnableBankingClient['getAccountBalances']>;
	let getAccountTransactions: jest.SpiedFunction<EnableBankingClient['getAccountTransactions']>;
	const sessionsByCode = new Map<string, EnableBankingSession>();
	let deleteSession: jest.SpiedFunction<EnableBankingClient['deleteSession']>;
	const sessionAccountIdsBySession = new Map<string, string[]>();

	beforeAll(async () => {
		app = getApp();
		httpServer = app.getHttpServer();
		const seededAccount = await app.get(AccountService).findByEmail(VERIFIED_ACCOUNT_EMAIL);
		if (!seededAccount) throw new Error('Test account was not seeded.');
		account = seededAccount;

		fixtures = new BankingFixtures(app);
		bankConnectionRepository = fixtures.connections;
		bankAccountRepository = fixtures.bankAccounts;
		bankSyncRunRepository = fixtures.syncRuns;
		redis = app.get<Redis>(REDIS);
		enableBankingClient = app.get(EnableBankingClient);
		getAspsps = jest.spyOn(enableBankingClient, 'getAspsps');
		startAuthorization = jest.spyOn(enableBankingClient, 'startAuthorization');
		createSession = jest.spyOn(enableBankingClient, 'createSession');
		getSessionAccounts = jest.spyOn(enableBankingClient, 'getSessionAccounts');
		getSessionAccounts.mockImplementation(async (sessionId) => ({
			status: 'AUTHORIZED',
			accountIds: sessionAccountIdsBySession.get(sessionId) ?? [],
		}));
		getAccountBalances = jest.spyOn(enableBankingClient, 'getAccountBalances');
		getAccountTransactions = jest.spyOn(enableBankingClient, 'getAccountTransactions');
		deleteSession = jest.spyOn(enableBankingClient, 'deleteSession').mockResolvedValue(undefined);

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

		verifiedAgent = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);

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

	it('validates the requested ASPSP', async () => {
		await verifiedAgent
			.post('/bank-connections/authorize')
			.send({aspspName: 'ABN AMRO', aspspCountry: 'NLD'})
			.expect(400);

		getAspsps.mockResolvedValueOnce([]);
		await verifiedAgent
			.post('/bank-connections/authorize')
			.send({aspspName: 'Unknown Bank', aspspCountry: 'NL'})
			.expect(400, refusal(400, 'bank_unavailable'));
	});

	it('lists supported ASPSPs without exposing provider metadata', async () => {
		getAspsps.mockResolvedValueOnce([
			{
				name: 'Revolut',
				country: 'NL',
				logoUrl: 'https://enablebanking.com/brands/NL/Revolut/',
				maximumConsentValiditySeconds: 86_400,
			},
			{
				name: 'Nordea',
				country: 'FI',
				logoUrl: 'https://enablebanking.com/brands/FI/Nordea/',
				maximumConsentValiditySeconds: 86_400,
			},
			{name: 'Revolut', country: 'NL', maximumConsentValiditySeconds: 86_400},
			{
				name: 'ABN AMRO',
				country: 'NL',
				logoUrl: 'https://enablebanking.com/brands/NL/ABN-AMRO/',
				maximumConsentValiditySeconds: 86_400,
			},
		]);

		const response = await verifiedAgent.get('/bank-connections/aspsps').expect(200);

		expect(response.body).toEqual([
			{
				name: 'Nordea',
				country: 'FI',
				logoUrl: 'https://enablebanking.com/brands/FI/Nordea/',
				logo: {metadataUrl: '/bank-connections/aspsps/logos/FI/Tm9yZGVh'},
			},
			{
				name: 'ABN AMRO',
				country: 'NL',
				logoUrl: 'https://enablebanking.com/brands/NL/ABN-AMRO/',
				logo: {metadataUrl: '/bank-connections/aspsps/logos/NL/QUJOIEFNUk8'},
			},
			{
				name: 'Revolut',
				country: 'NL',
				logoUrl: 'https://enablebanking.com/brands/NL/Revolut/',
				logo: {metadataUrl: '/bank-connections/aspsps/logos/NL/UmV2b2x1dA'},
			},
		]);
		expect(JSON.stringify(response.body)).not.toContain('maximumConsentValiditySeconds');
	});

	it('returns a sanitized error when supported ASPSPs cannot be loaded', async () => {
		getAspsps.mockRejectedValueOnce(new EnableBankingClientError('secret-provider-error'));

		const response = await verifiedAgent
			.get('/bank-connections/aspsps')
			.expect(502, refusal(502, 'banks_unavailable'));

		expect(response.body.message).toBe("Couldn't load the list of banks.");
		expect(JSON.stringify(response.body)).not.toContain('secret-provider-error');
	});

	it('persists a successful authorization without exposing sensitive provider values', async () => {
		const sessionId = 'provider-session-success';
		createSession.mockResolvedValueOnce({
			sessionId,
			consentValidUntil: '2030-01-01T00:00:00.000Z',
			aspsp: {name: 'ABN AMRO', country: 'NL'},
			accounts: [
				{
					uid: 'provider-account-success',
					identificationHash: 'stable-account-hash-success',
					name: 'Joe',
					details: 'Main account',
					currency: ' eUr ',
					cashAccountType: 'CACC',
					usage: 'PRIV',
				},
			],
		});

		const authorizationResponse = await verifiedAgent
			.post('/bank-connections/authorize')
			.send({aspspName: 'ABN AMRO', aspspCountry: 'NL'})
			.expect(201);
		const state = startAuthorization.mock.calls.at(-1)?.[0].state;
		expect(authorizationResponse.body).toEqual({authorizationUrl: 'https://auth.example.test/authorize'});
		expect(state).toEqual(expect.any(String));

		await callback({state, code: 'one-time-provider-code'}, 'connected');

		const connection = await bankConnectionRepository.findOne({
			where: {account: {id: account.id}},
			order: {createdAt: 'DESC'},
		});
		if (!connection) throw new Error('Bank connection was not persisted.');
		const bankAccount = await bankAccountRepository.findOne({
			where: {bankConnection: {id: connection.id}},
		});

		expect(connection.status).toBe('AUTHORIZED');
		expect(connection.providerSessionId).toBeDefined();
		expect(connection.providerSessionId).not.toBe(sessionId);
		expect(bankAccount).toMatchObject({
			providerAccountId: 'provider-account-success',
			identificationHash: 'stable-account-hash-success',
			currency: 'EUR',
			name: 'Joe',
			details: 'Main account',
		});
		expect(bankAccount?.currentBalanceAmount).toBeNull();

		const response = await verifiedAgent.get('/bank-connections').expect(200);
		expect(response.body).toEqual([
			expect.objectContaining({
				id: connection.id,
				status: 'AUTHORIZED',
				bankAccounts: [
					expect.objectContaining({
						name: 'Joe',
						currency: 'EUR',
					}),
				],
			}),
		]);
		expect(JSON.stringify(response.body)).not.toContain('providerSessionId');
		expect(JSON.stringify(response.body)).not.toContain('stable-account-hash-success');
		expect(JSON.stringify(response.body)).not.toContain('provider-account-success');
	});

	it('handles cancellation and prevents callback replay', async () => {
		const owner = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		const cancelledState = await authorize(owner.agent);

		await callback(
			{state: cancelledState, error: 'access_denied', error_description: 'do not persist this'},
			'cancelled',
		);

		const cancelledConnection = await bankConnectionRepository.findOne({
			where: {account: {id: owner.id}},
			order: {createdAt: 'DESC'},
		});
		expect(cancelledConnection?.status).toBe('CANCELLED');

		const successfulResponse = await owner.agent
			.post('/bank-connections/authorize')
			.send({aspspName: 'ABN AMRO', aspspCountry: 'NL'})
			.expect(201);
		const successfulState = startAuthorization.mock.calls.at(-1)?.[0].state;
		answerSession('replay-test-code', {
			sessionId: 'provider-session-replay-test',
			consentValidUntil: '2030-01-01T00:00:00.000Z',
			aspsp: {name: 'ABN AMRO', country: 'NL'},
			accounts: [{uid: 'provider-account-replay-test', identificationHash: 'hash-replay-test', currency: 'EUR'}],
		});

		await callback({state: successfulState, code: 'replay-test-code'}, 'connected');

		const successfulConnection = await bankConnectionRepository.findOne({
			where: {account: {id: owner.id}, status: 'AUTHORIZED'},
			order: {createdAt: 'DESC'},
		});
		if (!successfulConnection) throw new Error('Successful authorization connection was not persisted.');
		const encryptedProviderSessionId = successfulConnection.providerSessionId;

		await callback({state: successfulState, code: 'replay-test-code'}, 'error');
		expect(successfulResponse.body).toEqual({authorizationUrl: 'https://auth.example.test/authorize'});

		const replayedConnection = await bankConnectionRepository.findOneBy({
			id: successfulConnection.id,
			accountId: owner.id,
		});
		expect(replayedConnection).toMatchObject({
			status: 'AUTHORIZED',
			providerSessionId: encryptedProviderSessionId,
			authorizationStateHash: null,
		});
	});

	it('refuses a connection whose bank shares no accounts and keeps its refused consent close until a sweep closes it', async () => {
		const owner = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId === 'provider-session-no-accounts')
				throw new EnableBankingClientError('provider_unavailable', 503);
		});
		const state = await authorize(owner.agent);
		answerSession('no-accounts-code', {
			sessionId: 'provider-session-no-accounts',
			consentValidUntil: '2030-01-01T00:00:00.000Z',
			aspsp: {name: 'ABN AMRO', country: 'NL'},
			accounts: [{identificationHash: 'hash-without-uid', currency: 'EUR'}],
		});

		await callback({state, code: 'no-accounts-code'}, 'no_accounts');

		expect(await pendingProviderDeletes(app, 'provider-session-no-accounts')).toHaveLength(1);
		deleteSession.mockResolvedValue(undefined);
		await sweepPendingProviderDeletes(app);
		const closes = deleteSession.mock.calls.filter(([sessionId]) => sessionId === 'provider-session-no-accounts');
		expect(closes).toHaveLength(2);
		expect(await pendingProviderDeletes(app, 'provider-session-no-accounts')).toEqual([]);
		const attempt = await bankConnectionRepository.findOne({where: {account: {id: owner.id}}});
		expect(attempt).toMatchObject({status: 'FAILED', providerSessionId: null, authorizationStateHash: null});
		expect(
			await bankAccountRepository.count({where: {bankConnection: {id: attempt?.id, accountId: owner.id}}}),
		).toBe(0);
		const listed = await owner.agent.get('/bank-connections').expect(200);
		expect(listed.body).toEqual([]);
	});

	it('rejects an expired authorization state', async () => {
		const state = await authorize();

		await redis.expire(`banking:authorization:${state}`, 1);
		await new Promise((resolve) => setTimeout(resolve, 1100));

		await callback({state, code: 'expired-provider-code'}, 'error');
		expect(createSession).not.toHaveBeenCalledWith('expired-provider-code');

		const expiredConnection = await bankConnectionRepository.findOne({
			where: {account: {id: account.id}},
			order: {createdAt: 'DESC'},
		});
		expect(expiredConnection?.status).toBe('FAILED');
	});

	it('reports a state the callback consumed before the authorization id was stored as consumed', async () => {
		const authorizationStates = app.get(BankingAuthorizationStateService);
		const state = await authorizationStates.create({
			accountId: account.id,
			connectionId: randomUUID(),
			aspspName: 'ABN AMRO',
			aspspCountry: 'NL',
			replacesConnectionId: null,
		});
		const stateKey = `banking:authorization:${state}`;

		try {
			await expect(authorizationStates.consumeWithStatus(state)).resolves.toMatchObject({status: 'consumed'});
			await expect(authorizationStates.setAuthorizationId(state, 'late-authorization-id')).rejects.toMatchObject({
				code: 'state_consumed',
			});
		} finally {
			await redis.del(stateKey, `${stateKey}:consumed`);
		}
	});

	it('stores the authorization id without extending the state expiry', async () => {
		const authorizationStates = app.get(BankingAuthorizationStateService);
		const state = await authorizationStates.create({
			accountId: account.id,
			connectionId: randomUUID(),
			aspspName: 'ABN AMRO',
			aspspCountry: 'NL',
			replacesConnectionId: null,
		});
		const stateKey = `banking:authorization:${state}`;

		try {
			await redis.expire(stateKey, 120);
			await authorizationStates.setAuthorizationId(state, 'stored-authorization-id');

			expect(JSON.parse((await redis.get(stateKey)) ?? '{}')).toMatchObject({
				authorizationId: 'stored-authorization-id',
			});
			const ttl = await redis.ttl(stateKey);
			expect(ttl).toBeGreaterThan(0);
			expect(ttl).toBeLessThanOrEqual(120);
		} finally {
			await redis.del(stateKey);
		}
	});

	it('marks provider failures as failed without leaking provider details', async () => {
		const state = await authorize();
		createSession.mockRejectedValueOnce(new EnableBankingClientError('secret-provider-error'));

		await callback({state, code: 'provider-failure-code'}, 'error');

		const connection = await bankConnectionRepository.findOne({
			where: {account: {id: account.id}},
			order: {createdAt: 'DESC'},
		});
		expect(connection?.status).toBe('FAILED');
	});

	it('rolls back the connection transaction when bank-account persistence fails', async () => {
		const state = await authorize();
		createSession.mockResolvedValueOnce({
			sessionId: 'provider-session-rollback-test',
			consentValidUntil: '2030-01-01T00:00:00.000Z',
			aspsp: {name: 'ABN AMRO', country: 'NL'},
			accounts: [
				{
					uid: 'provider-account-before-failure',
					identificationHash: 'stable-account-before-failure',
					currency: 'EUR',
				},
				{
					uid: 'provider-account-invalid',
					identificationHash: 'stable-account-invalid',
					currency: 'USDD',
				},
			],
		});

		await callback({state, code: 'rollback-test-code'}, 'error');

		const connection = await bankConnectionRepository.findOne({
			where: {account: {id: account.id}},
			order: {createdAt: 'DESC'},
		});
		if (!connection) throw new Error('Bank connection was not persisted.');

		expect(connection.status).toBe('FAILED');
		expect(connection.providerSessionId).toBeNull();
		expect(await bankAccountRepository.count({where: {bankConnection: {id: connection.id}}})).toBe(0);
	});

	it('merges re-authorization into the existing connection and fetches each account from its own window', async () => {
		await bankConnectionRepository
			.createQueryBuilder()
			.delete()
			.where('accountId = :accountId', {accountId: account.id})
			.execute();
		sessionAccountIdsBySession.set('provider-session-reauth-original', [
			'provider-account-original',
			'provider-account-dormant',
		]);
		sessionAccountIdsBySession.set('provider-session-reauth-refreshed', [
			'provider-account-rotated',
			'provider-account-dormant',
			'provider-account-added',
		]);
		getAccountBalances.mockResolvedValue([]);
		getAccountTransactions.mockReset();
		getAccountTransactions.mockResolvedValue(fetchedTransactions([]));

		const firstState = await authorize();
		createSession.mockResolvedValueOnce({
			sessionId: 'provider-session-reauth-original',
			consentValidUntil: '2030-01-01T00:00:00.000Z',
			aspsp: {name: 'ABN AMRO', country: 'NL'},
			accounts: [
				{
					uid: 'provider-account-original',
					identificationHash: 'stable-account-reauth',
					iban: 'NL91ABNA0417164300',
					currency: 'EUR',
				},
				{uid: 'provider-account-dormant', identificationHash: 'stable-account-dormant', currency: 'EUR'},
			],
		});
		await request(httpServer)
			.get('/bank-connections/callback')
			.query({state: firstState, code: 'reauth-original-code'})
			.expect(302);

		const originalConnection = (
			await bankConnectionRepository.find({
				where: {account: {id: account.id}, status: 'AUTHORIZED'},
				order: {createdAt: 'DESC'},
			})
		)[0];
		if (!originalConnection) throw new Error('Authorized connection was not persisted.');
		const firstRun = await waitFor(
			() => bankSyncRunRepository.findOneBy({bankConnection: {id: originalConnection.id}, status: 'SUCCEEDED'}),
			(run) => run !== null,
		);
		const fetchWindows = () =>
			getAccountTransactions.mock.calls.map(([accountId, options]) => [accountId, options]);
		expect(fetchWindows()).toHaveLength(2);
		expect(fetchWindows()).toEqual(
			expect.arrayContaining([
				['provider-account-original', {strategy: 'longest'}],
				['provider-account-dormant', {strategy: 'longest'}],
			]),
		);
		const originalBankAccount = await bankAccountRepository.findOne({
			where: {bankConnection: {id: originalConnection.id}, providerAccountId: 'provider-account-original'},
		});
		if (!originalBankAccount) throw new Error('Bank account was not persisted.');
		expect(originalBankAccount.iban).toBe('NL91ABNA0417164300');
		expect(originalBankAccount.transactionsFetchedThrough).toBe(firstRun!.requestedTo);
		expect(originalBankAccount).toMatchObject({
			syncCoveredFrom: firstRun!.requestedTo,
			syncCoveredThrough: firstRun!.requestedTo,
		});
		// PSD2: banks serve older history only with the user present.
		const dormantFetchedThrough = addDays(firstRun!.requestedTo!, -200);
		await bankAccountRepository.update(
			{bankConnection: {id: originalConnection.id}, providerAccountId: 'provider-account-dormant'},
			{
				transactionsFetchedThrough: dormantFetchedThrough,
				syncCoveredFrom: addDays(dormantFetchedThrough, -60),
				syncCoveredThrough: dormantFetchedThrough,
			},
		);
		getAccountTransactions.mockClear();
		const dormantEarliestRow = addDays(firstRun!.requestedTo!, -80);
		getAccountTransactions.mockImplementation(async (accountId) =>
			fetchedTransactions(
				accountId === 'provider-account-dormant'
					? [
							{
								...makeTransactions('dormant')[0],
								bookingDate: dormantEarliestRow,
								valueDate: dormantEarliestRow,
							},
						]
					: [],
			),
		);

		const secondState = await authorize();
		createSession.mockResolvedValueOnce({
			sessionId: 'provider-session-reauth-refreshed',
			consentValidUntil: '2031-01-01T00:00:00.000Z',
			aspsp: {name: 'ABN AMRO', country: 'NL'},
			accounts: [
				{
					// Enable Banking: rotates the session-scoped uid; the identification hash is stable.
					uid: 'provider-account-rotated',
					identificationHash: 'stable-account-reauth',
					currency: 'EUR',
				},
				{uid: 'provider-account-dormant', identificationHash: 'stable-account-dormant', currency: 'EUR'},
				{uid: 'provider-account-added', identificationHash: 'stable-account-added', currency: 'EUR'},
			],
		});
		await callback({state: secondState, code: 'reauth-refreshed-code'}, 'connected');
		await waitFor(
			() => bankSyncRunRepository.countBy({bankConnection: {id: originalConnection.id}, status: 'SUCCEEDED'}),
			(count) => count === 2,
		);
		expect(fetchWindows()).toHaveLength(3);
		expect(fetchWindows()).toEqual(
			expect.arrayContaining([
				['provider-account-rotated', {strategy: 'default', dateFrom: addDays(firstRun!.requestedTo!, -7)}],
				['provider-account-dormant', {strategy: 'longest', dateFrom: addDays(dormantFetchedThrough, -7)}],
				['provider-account-added', {strategy: 'longest'}],
			]),
		);

		const authorizedConnections = await bankConnectionRepository.find({
			where: {account: {id: account.id}, status: 'AUTHORIZED'},
		});
		expect(authorizedConnections).toHaveLength(1);
		expect(authorizedConnections[0].id).toBe(originalConnection.id);
		expect(authorizedConnections[0].consentValidUntil?.getTime()).toBeGreaterThan(
			originalConnection.consentValidUntil?.getTime() ?? 0,
		);

		const refreshedBankAccounts = await bankAccountRepository.find({
			where: {bankConnection: {id: originalConnection.id}},
		});
		expect(refreshedBankAccounts).toHaveLength(3);
		const refreshedBankAccount = refreshedBankAccounts.find(({id}) => id === originalBankAccount.id);
		expect(refreshedBankAccount?.providerAccountId).toBe('provider-account-rotated');
		expect(refreshedBankAccount?.identificationHash).toBe('stable-account-reauth');
		expect(refreshedBankAccount?.iban).toBe('NL91ABNA0417164300');
		const today = firstRun!.requestedTo!;
		const coverage = (providerAccountId: string) => {
			const bankAccount = refreshedBankAccounts.find(
				(candidate) => candidate.providerAccountId === providerAccountId,
			);
			return [bankAccount?.syncCoveredFrom, bankAccount?.syncCoveredThrough];
		};
		expect(coverage('provider-account-rotated')).toEqual([addDays(today, -7), today]);
		expect(coverage('provider-account-dormant')).toEqual([addDays(dormantEarliestRow, 1), today]);
		expect(coverage('provider-account-added')).toEqual([today, today]);
		getAccountTransactions.mockReset();
	});

	it('keeps the live connection untouched and lists only it when re-authorization is cancelled, fails, shares no accounts or is left open', async () => {
		const owner = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		const {connection} = await createAuthorizedConnectionFixture(
			'cancel-reauth-session',
			[{providerAccountId: 'cancel-reauth-account', identificationHash: 'hash-cancel-reauth-session'}],
			'ABN AMRO',
			owner,
		);
		const encryptedSessionId = connection.providerSessionId;

		const cancelledState = await authorize(owner.agent);
		await callback({state: cancelledState, error: 'access_denied'}, 'cancelled');
		const failedState = await authorize(owner.agent);
		await callback({state: failedState, error: 'server_error'}, 'error');
		const noAccountsState = await authorize(owner.agent);
		answerSession('reauth-no-accounts-code', {
			sessionId: 'provider-session-reauth-no-accounts',
			consentValidUntil: '2031-01-01T00:00:00.000Z',
			aspsp: {name: 'ABN AMRO', country: 'NL'},
			accounts: [],
		});
		await callback({state: noAccountsState, code: 'reauth-no-accounts-code'}, 'no_accounts');
		expect(deleteSession).toHaveBeenCalledWith('provider-session-reauth-no-accounts', expect.any(AbortSignal));
		await authorize(owner.agent);

		const liveConnection = await bankConnectionRepository.findOneBy({id: connection.id, accountId: owner.id});
		expect(liveConnection).toMatchObject({status: 'AUTHORIZED', providerSessionId: encryptedSessionId});
		expect(
			await bankAccountRepository.count({where: {bankConnection: {id: connection.id, accountId: owner.id}}}),
		).toBe(1);
		const attempts = await bankConnectionRepository.find({
			where: {account: {id: owner.id}, status: In(['CANCELLED', 'FAILED', 'PENDING_AUTHORIZATION'])},
		});
		expect(attempts.map(({status}) => status).sort()).toEqual([
			'CANCELLED',
			'FAILED',
			'FAILED',
			'PENDING_AUTHORIZATION',
		]);

		const listed = await owner.agent.get('/bank-connections').expect(200);
		expect(listed.body.map(({id}: {id: string}) => id)).toEqual([connection.id]);
	});

	it('refreshes the newest of two expired connections to the bank on re-authorization, leaving the older one and any added after it started unchanged', async () => {
		await bankConnectionRepository
			.createQueryBuilder()
			.delete()
			.where('accountId = :accountId', {accountId: account.id})
			.execute();
		const owner = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		const createExpiredConnection = async (providerSessionId: string, createdAt: Date) => {
			const {connection} = await createAuthorizedConnectionFixture(
				providerSessionId,
				[{providerAccountId: 'sync-provider-account', identificationHash: `hash-${providerSessionId}`}],
				'ABN AMRO',
				owner,
			);
			await bankConnectionRepository.update(
				{id: connection.id},
				{status: 'EXPIRED', consentValidUntil: new Date(Date.now() - 60 * 60 * 1000), createdAt},
			);
			return bankConnectionRepository.findOneByOrFail({id: connection.id});
		};
		const olderConnection = await createExpiredConnection(
			'expired-reauth-older-session',
			new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
		);
		const newestConnection = await createExpiredConnection(
			'expired-reauth-session',
			new Date(Date.now() - 24 * 60 * 60 * 1000),
		);

		const state = await authorize(owner.agent);
		const addedConnection = await createExpiredConnection('expired-reauth-added-session', new Date());
		const consentValidUntil = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
		answerSession('revive-code', {
			sessionId: 'provider-session-revived',
			consentValidUntil: consentValidUntil.toISOString(),
			aspsp: {name: 'ABN AMRO', country: 'NL'},
			accounts: [
				{uid: 'provider-account-revived', identificationHash: 'hash-expired-reauth-session', currency: 'EUR'},
			],
		});
		const untouchedBankAccounts = () =>
			bankAccountRepository.find({
				where: {bankConnection: {id: In([olderConnection.id, addedConnection.id])}},
				order: {id: 'ASC'},
			});
		const bankAccountsBefore = await untouchedBankAccounts();
		expect(bankAccountsBefore).toHaveLength(2);
		await callback({state, code: 'revive-code'}, 'connected');

		const authorizedConnections = await bankConnectionRepository.find({
			where: {account: {id: owner.id}, status: 'AUTHORIZED'},
		});
		expect(authorizedConnections).toHaveLength(1);
		expect(authorizedConnections[0]).toMatchObject({id: newestConnection.id, consentValidUntil});
		expect(app.get(BankingEncryptionService).decrypt(authorizedConnections[0].providerSessionId!)).toBe(
			'provider-session-revived',
		);
		expect(await bankAccountRepository.count({where: {bankConnection: {id: newestConnection.id}}})).toBe(1);
		for (const untouched of [olderConnection, addedConnection]) {
			expect(await bankConnectionRepository.findOneByOrFail({id: untouched.id})).toEqual(untouched);
		}
		expect(await untouchedBankAccounts()).toEqual(bankAccountsBefore);
		await waitForSyncJobToClear(newestConnection.id);
		await bankConnectionRepository.delete({accountId: owner.id});
	});

	it('joins a first connection finished meanwhile in another tab, waiting for that connection’s sync to let go', async () => {
		const owner = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		const firstTabState = await authorize(owner.agent);
		const secondTabState = await authorize(owner.agent);
		const bankSession = (sessionId: string): EnableBankingSession => ({
			sessionId,
			consentValidUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
			aspsp: {name: 'ABN AMRO', country: 'NL'},
			accounts: [{uid: `provider-account-${sessionId}`, identificationHash: 'hash-two-tabs', currency: 'EUR'}],
		});
		answerSession('second-tab-code', bankSession('provider-session-second-tab'));
		answerSession('first-tab-code', bankSession('provider-session-first-tab'));
		await callback({state: secondTabState, code: 'second-tab-code'}, 'connected');
		const connection = await bankConnectionRepository.findOneByOrFail({accountId: owner.id, status: 'AUTHORIZED'});
		await waitFor(
			() => bankSyncRunRepository.findOneBy({bankConnection: {id: connection.id}}),
			(run) => run?.finishedAt != null,
		);
		const lockService = app.get(BankingConnectionLockService);
		const syncLock = await lockService.acquire(connection.id, {waitForMs: 10_000});
		const connectionBefore = await bankConnectionRepository.findOneByOrFail({id: connection.id});
		const acquire = jest.spyOn(lockService, 'acquire');
		const firstTab = callback({state: firstTabState, code: 'first-tab-code'}, 'connected').then(() => undefined);

		try {
			await waitFor(
				async () => acquire.mock.calls.some(([lockedId]) => lockedId === connection.id),
				(waiting) => waiting,
			);
			expect(await bankConnectionRepository.findOneByOrFail({id: connection.id})).toEqual(connectionBefore);
			expect(await bankConnectionRepository.countBy({accountId: owner.id, status: 'PENDING_AUTHORIZATION'})).toBe(
				1,
			);
		} finally {
			acquire.mockRestore();
			syncLock.stop();
			await syncLock.release();
			await firstTab;
		}

		const connections = await bankConnectionRepository.findBy({accountId: owner.id});
		expect(connections.map(({id, status}) => [id, status])).toEqual([[connection.id, 'AUTHORIZED']]);
		expect(app.get(BankingEncryptionService).decrypt(connections[0].providerSessionId!)).toBe(
			'provider-session-first-tab',
		);
		await waitForSyncJobToClear(connection.id);
		await bankConnectionRepository.delete({accountId: owner.id});
	}, 60_000);

	it('completes an authorization of an owner with imported files, then the deletion of their account requested meanwhile', async () => {
		const dataSource = app.get(DataSource);
		const owner = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		await app.get(AccountHistoryWriterService).write(owner.id, {fileConnection: 'create'}, async () => undefined);
		const state = await authorize(owner.agent);
		createSession.mockResolvedValueOnce({
			sessionId: 'provider-session-deleted-owner',
			consentValidUntil: '2031-06-01T00:00:00.000Z',
			aspsp: {name: 'ABN AMRO', country: 'NL'},
			accounts: [
				{uid: 'provider-account-deleted-owner', identificationHash: 'hash-deleted-owner', currency: 'EUR'},
			],
		});
		let pendingLocked!: () => void;
		const holdsPending = new Promise<void>((resolve) => (pendingLocked = resolve));
		let releasePending!: () => void;
		const pendingReleased = new Promise<void>((resolve) => (releasePending = resolve));
		const holder = dataSource.transaction(async (manager) => {
			await manager.query(
				`SELECT "id" FROM "bank_connections" WHERE "accountId" = $1 AND "status" = 'PENDING_AUTHORIZATION' FOR UPDATE`,
				[owner.id],
			);
			pendingLocked();
			await pendingReleased;
		});
		await holdsPending;
		const authorization = request(httpServer).get('/bank-connections/callback').query({state, code: 'code'});
		const authorized = authorization.then((response) => response);
		let deletion: Promise<unknown> | undefined;
		try {
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting === 1,
			);
			deletion = app.get(AccountDeletionService).deleteAccount(owner.id, owner.credentials.password, undefined);
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting === 2,
			);
		} finally {
			releasePending();
		}
		await holder;
		const [response] = await Promise.all([authorized, deletion]);

		expect(response.headers.location).toBe('http://localhost:5173/accounts?result=connected');
		expect(await dataSource.getRepository(Account).countBy({id: owner.id})).toBe(0);
		expect(await bankConnectionRepository.countBy({accountId: owner.id})).toBe(0);
	});

	type BankAccountFixture = {
		providerAccountId: string;
		identificationHash: string;
		details?: string;
		currency?: string;
		iban?: string;
		name?: string;
	};

	async function authorize(agent: TestAgent = verifiedAgent): Promise<string> {
		await agent.post('/bank-connections/authorize').send({aspspName: 'ABN AMRO', aspspCountry: 'NL'}).expect(201);
		const state = startAuthorization.mock.calls.at(-1)?.[0].state;
		if (!state) throw new Error('Authorization state was not created.');
		return state;
	}

	function answerSession(code: string, session: EnableBankingSession) {
		sessionsByCode.set(code, session);
		createSession.mockImplementation(async (received) => {
			const answer = sessionsByCode.get(received);
			if (!answer) throw new Error(`No session for code ${received}.`);
			return answer;
		});
	}

	function callback(query: Record<string, string | undefined>, result: BankConnectionCallbackResult) {
		return request(httpServer)
			.get('/bank-connections/callback')
			.query(query)
			.expect(302)
			.expect('Location', `http://localhost:5173/accounts?result=${result}`);
	}

	async function waitForSyncJobToClear(connectionId: string) {
		const queue = app.get<Queue>(getQueueToken(BANK_CONNECTION_SYNC_QUEUE));
		await waitFor(
			() => queue.getJob(`bank-connection-sync-${connectionId}`),
			(job) => !job,
		);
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

function makeTransactions(prefix: string): EnableBankingTransaction[] {
	return Array.from({length: 5}, (_, index) => ({
		providerTransactionId: `provider-transaction-${prefix}-${index}`,
		entryReference: `provider-entry-${prefix}-${index}`,
		merchantCategoryCode: '5411',
		amount: index === 0 ? '12.50' : '4.00',
		currency: 'EUR',
		creditDebitIndicator: index === 0 ? 'DBIT' : 'CRDT',
		status: 'BOOK',
		bookingDate: `2026-08-${String(26 - index).padStart(2, '0')}`,
		valueDate: `2026-08-${String(26 - index).padStart(2, '0')}`,
		description: `Provider description ${index}`,
		counterpartyName: `Counterparty ${index}`,
		remittanceInformation: `Payment ${index}`,
		transactionDate: index === 0 ? '2026-08-24' : `2026-08-${String(26 - index).padStart(2, '0')}`,
		bankTransactionCode: index === 0 ? 'PMNT' : undefined,
		bankTransactionSubCode: index === 0 ? 'CARD' : undefined,
		bankTransactionDescription: index === 0 ? 'Card payment' : undefined,
		balanceAfterAmount: index === 0 ? '110.95' : undefined,
		balanceAfterCurrency: index === 0 ? 'EUR' : undefined,
		instructedAmount: index === 0 ? '12.00' : undefined,
		instructedCurrency: index === 0 ? 'USD' : undefined,
		exchangeRate: index === 0 ? '0.9234' : undefined,
		exchangeRateUnitCurrency: index === 0 ? 'USD' : undefined,
		exchangeRateType: index === 0 ? 'SPOT' : undefined,
		referenceNumber: index === 0 ? 'reference-sync-0' : undefined,
		referenceNumberScheme: index === 0 ? 'RF' : undefined,
	}));
}
