import {jest} from '@jest/globals';
import {INestApplication} from '@nestjs/common';
import {BANK_CONNECTION_ERROR_MESSAGES, TOO_MANY_REQUESTS_CODE, type TooManyRequestsError} from '@wisp/contracts';
import {Job} from 'bullmq';
import Redis from 'ioredis';
import {generateKeyPairSync, randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';
import {Not, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {REDIS} from '@core/redis/redis.constants';
import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';
import {BankTransactionAmountConversionQueueService} from '@modules/banking/amount-conversion/bank-transaction-amount-conversion.queue.service';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {resolveDurationMs} from '@modules/banking/banking-sync.constants';
import {addDays} from '@modules/banking/banking.utils';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {BankAccountBalance} from '@modules/banking/sync/bank-account-balance.entity';
import {BankSyncRun} from '@modules/banking/sync/bank-sync-run.entity';
import {SYNC_BANK_CONNECTION_JOB} from '@modules/banking/sync/banking-sync-queue.constants';
import {BankingSyncProcessor} from '@modules/banking/sync/banking-sync.processor';
import {BankingSyncService} from '@modules/banking/sync/banking-sync.service';
import {EnableBankingClient, EnableBankingClientError} from '@modules/banking/sync/enable-banking.client';
import {EnableBankingBalance, EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {
	SESSION_TEST_ACCOUNT_EMAIL,
	SESSION_TEST_ACCOUNT_PASSWORD,
	VERIFIED_ACCOUNT_EMAIL,
	VERIFIED_ACCOUNT_PASSWORD,
} from '../../../scripts/seed-data/seed.constants';
import {enableFileImportE2e, enableOperatorAlertsE2e, getApp, loginAgent} from '../../setup/e2e.setup';
import {fetchedTransactions} from '../../utils/banking-utils';
import {refusal} from '../../utils/refusal';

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
	let otherVerifiedAgent: TestAgent;
	let account: Account;
	let fixtures: BankingFixtures;
	let bankConnectionRepository: Repository<BankConnection>;
	let bankAccountRepository: Repository<BankAccount>;
	let bankSyncRunRepository: Repository<BankSyncRun>;
	let bankAccountBalanceRepository: Repository<BankAccountBalance>;
	let bankTransactionRepository: Repository<BankTransaction>;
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
		httpServer = app.getHttpServer();
		const seededAccount = await app.get(AccountService).findByEmail(VERIFIED_ACCOUNT_EMAIL);
		if (!seededAccount) throw new Error('Test account was not seeded.');
		account = seededAccount;

		fixtures = new BankingFixtures(app);
		bankConnectionRepository = fixtures.connections;
		bankAccountRepository = fixtures.bankAccounts;
		bankSyncRunRepository = fixtures.syncRuns;
		bankAccountBalanceRepository = fixtures.balances;
		bankTransactionRepository = fixtures.transactions;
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

		verifiedAgent = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
		otherVerifiedAgent = await loginAgent(httpServer, SESSION_TEST_ACCOUNT_EMAIL, SESSION_TEST_ACCOUNT_PASSWORD);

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

	it('refreshes an owned connection before its automatic due time, skips a repeat within five minutes and returns the persisted finished run', async () => {
		const {connection, bankAccount} = await createAuthorizedConnection('manual-refresh-session');
		await bankConnectionRepository.update(connection.id, {
			nextSyncAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
			syncStatus: 'SUCCEEDED',
		});
		getAccountBalances.mockResolvedValue(makeBalances());
		const transactions = makeTransactions('manual-refresh').map((transaction) => ({
			transaction_id: transaction.providerTransactionId,
			transaction_amount: {amount: transaction.amount, currency: transaction.currency},
			credit_debit_indicator: transaction.creditDebitIndicator,
			booking_date: transaction.bookingDate,
			remittance_information: [transaction.description],
		}));
		const transport = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
			const parsed = new URL(String(url));
			if (parsed.origin !== 'https://provider.example.test' || !parsed.pathname.endsWith('/transactions'))
				throw new Error('Unexpected provider request');
			const key = parsed.searchParams.get('continuation_key');
			const laterPages = new Map<string | null, object>([
				['last-page', {transactions: transactions.slice(2)}],
				['empty-page', {transactions: [], continuation_key: 'last-page'}],
			]);
			const page = laterPages.get(key) ?? {
				transactions: transactions.slice(0, 2),
				continuation_key: 'empty-page',
			};
			return new Response(JSON.stringify(page), {status: 200});
		});
		getAccountTransactions.mockImplementation((...args) =>
			EnableBankingClient.prototype.getAccountTransactions.call(enableBankingClient, ...args),
		);
		const conversion = jest.spyOn(app.get(BankTransactionAmountConversionQueueService), 'enqueueConversion');

		try {
			const response = await verifiedAgent
				.post(`/bank-connections/${connection.id}/refresh`)
				.set('Origin', 'http://localhost:5173')
				.set('User-Agent', 'ExampleBrowser/1.0')
				.set('X-Forwarded-For', '192.0.2.77')
				.set('Psu-Ip-Address', '192.0.2.88')
				.send({psuIpAddress: '192.0.2.99', psuUserAgent: 'ForgedBrowser/1.0'})
				.expect(200);
			const expectedPresence = {
				ipAddress: expect.stringMatching(/^(::ffff:)?127\.0\.0\.1$|^::1$/),
				userAgent: 'ExampleBrowser/1.0',
			};
			expect(getSessionAccounts).toHaveBeenLastCalledWith(
				'manual-refresh-session',
				expect.any(AbortSignal),
				expectedPresence,
			);
			expect(getAccountBalances).toHaveBeenLastCalledWith(
				bankAccount.providerAccountId,
				expect.any(AbortSignal),
				expectedPresence,
			);
			expect(getAccountTransactions).toHaveBeenLastCalledWith(
				bankAccount.providerAccountId,
				{strategy: 'longest'},
				expect.any(AbortSignal),
				expectedPresence,
			);
			expect(transport).toHaveBeenCalledTimes(3);
			expect(conversion).toHaveBeenCalledWith(`${connection.accountId}-rows`);
			for (const [, init] of transport.mock.calls) {
				const headers = new Headers(init?.headers);
				expect(headers.get('Psu-Ip-Address')).toEqual(expectedPresence.ipAddress);
				expect(headers.get('Psu-User-Agent')).toBe('ExampleBrowser/1.0');
			}
			expect(response.body).toMatchObject({
				status: 'SUCCEEDED',
				startedAt: expect.any(String),
				finishedAt: expect.any(String),
				requestedFrom: null,
				requestedTo: expect.any(String),
				accountsFetched: 1,
				balancesFetched: 2,
				transactionsFetched: 5,
				transactionsAdded: 5,
				rateLimitSource: null,
				retryAfterSeconds: null,
			});
			expect(Object.keys(response.body).sort()).toEqual(
				[
					'id',
					'status',
					'startedAt',
					'finishedAt',
					'requestedFrom',
					'requestedTo',
					'accountsFetched',
					'balancesFetched',
					'transactionsFetched',
					'transactionsAdded',
					'rateLimitSource',
					'retryAfterSeconds',
				].sort(),
			);
			expect(await bankSyncRunRepository.findOneByOrFail({id: response.body.id})).toMatchObject({
				status: 'SUCCEEDED',
				finishedAt: expect.any(Date),
				transactionsFetched: 5,
			});
			expect(await bankTransactionRepository.countBy({bankAccountId: bankAccount.id})).toBe(5);
			expect(await bankAccountRepository.findOneByOrFail({id: bankAccount.id})).toMatchObject({
				transactionsFetchedThrough: response.body.requestedTo,
				syncCoveredFrom: '2026-08-23',
				syncCoveredThrough: response.body.requestedTo,
			});
			const savedConnection = await bankConnectionRepository.findOneByOrFail({id: connection.id});
			expect(savedConnection).toMatchObject({syncStatus: 'SUCCEEDED'});
			expect(savedConnection.nextSyncAt!.getTime() - savedConnection.lastSyncedAt!.getTime()).toBe(
				6 * 60 * 60 * 1000,
			);
			const readback = await verifiedAgent.get(`/bank-connections/${connection.id}/transactions`).expect(200);
			expect(readback.body.transactions).toHaveLength(5);
			transport.mockClear();
			getAspsps.mockClear();
			getAccountBalances.mockClear();
			const runsBefore = await bankSyncRunRepository.countBy({bankConnection: {id: connection.id}});
			const skipped = await verifiedAgent
				.post(`/bank-connections/${connection.id}/refresh`)
				.set('Origin', 'http://localhost:5173')
				.set('User-Agent', 'ExampleBrowser/1.0')
				.expect(204);
			expect(skipped.text).toBe('');
			expect(getAspsps).not.toHaveBeenCalled();
			expect(getAccountBalances).not.toHaveBeenCalled();
			expect(transport).not.toHaveBeenCalled();
			expect(await bankSyncRunRepository.countBy({bankConnection: {id: connection.id}})).toBe(runsBefore);
			await bankConnectionRepository.update(connection.id, {
				lastSyncedAt: new Date(Date.now() - 5 * 60 * 1000 - 1000),
			});
			const second = await verifiedAgent
				.post(`/bank-connections/${connection.id}/refresh`)
				.set('Origin', 'http://localhost:5173')
				.set('User-Agent', 'ExampleBrowser/1.0')
				.expect(200);
			const incrementalFrom = addDays(response.body.requestedTo, -7);
			expect(second.body).toMatchObject({
				status: 'SUCCEEDED',
				requestedFrom: incrementalFrom,
				transactionsAdded: 0,
				transactionsFetched: 5,
			});
			expect(getAccountTransactions).toHaveBeenLastCalledWith(
				bankAccount.providerAccountId,
				{strategy: 'default', dateFrom: incrementalFrom},
				expect.any(AbortSignal),
				expectedPresence,
			);
			expect(getAspsps).not.toHaveBeenCalled();
			expect(await bankTransactionRepository.countBy({bankAccountId: bankAccount.id})).toBe(5);
			expect(await bankAccountRepository.findOneByOrFail({id: bankAccount.id})).toMatchObject({
				syncCoveredFrom: '2026-08-23',
				syncCoveredThrough: second.body.requestedTo,
			});
		} finally {
			transport.mockRestore();
			getAccountTransactions.mockReset();
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it.each([undefined, 'null', 'https://other.example.test'])(
		'rejects manual refresh with Origin %s',
		async (origin) => {
			const {connection} = await createAuthorizedConnection('manual-refresh-csrf');
			getSessionAccounts.mockClear();
			try {
				const refresh = verifiedAgent.post(`/bank-connections/${connection.id}/refresh`);
				if (origin === undefined) refresh.unset('Origin');
				else refresh.set('Origin', origin);
				await refresh.expect(403);
				expect(getSessionAccounts).not.toHaveBeenCalled();
				expect(await bankSyncRunRepository.countBy({bankConnection: {id: connection.id}})).toBe(0);
			} finally {
				await bankConnectionRepository.delete(connection.id);
			}
		},
	);

	it('hides manual refresh lease state from another owner', async () => {
		const {connection} = await createAuthorizedConnection('manual-refresh-ownership');
		const lockKey = `banking:sync:${connection.id}`;
		getSessionAccounts.mockClear();
		try {
			await redis.set(lockKey, 'active-sync', 'EX', 60);
			const response = await otherVerifiedAgent
				.post(`/bank-connections/${connection.id}/refresh`)
				.set('Origin', 'http://localhost:5173')
				.expect(404);
			expect(response.body).toEqual({
				statusCode: 404,
				code: 'connection_not_found',
				message: BANK_CONNECTION_ERROR_MESSAGES.connection_not_found,
			});
			expect(getSessionAccounts).not.toHaveBeenCalled();
			expect(await bankSyncRunRepository.countBy({bankConnection: {id: connection.id}})).toBe(0);
			await verifiedAgent
				.post('/bank-connections/not-a-uuid/refresh')
				.set('Origin', 'http://localhost:5173')
				.expect(400);
			await verifiedAgent
				.post(`/bank-connections/${randomUUID()}/refresh`)
				.set('Origin', 'http://localhost:5173')
				.expect(404);
		} finally {
			await redis.del(lockKey);
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it.each([
		{requiredPsuHeaders: ['Psu-Ip-Address', 'Psu-User-Agent'], userAgent: ''},
		{requiredPsuHeaders: ['Psu-Ip-Address', 'Psu-User-Agent'], userAgent: '   '},
		{requiredPsuHeaders: ['Psu-Ip-Address', 'Psu-Accept'], userAgent: 'ExampleBrowser/1.0'},
		{requiredPsuHeaders: ['constructor'], userAgent: 'ExampleBrowser/1.0'},
	])('rejects manual refresh without genuine required context %j', async ({requiredPsuHeaders, userAgent}) => {
		const {connection} = await createAuthorizedConnection('manual-refresh-context');
		getAspsps.mockResolvedValueOnce([
			{name: 'ABN AMRO', country: 'NL', maximumConsentValiditySeconds: 86_400, requiredPsuHeaders},
		]);
		getSessionAccounts.mockClear();
		try {
			const response = await verifiedAgent
				.post(`/bank-connections/${connection.id}/refresh`)
				.set('Origin', 'http://localhost:5173')
				.set('User-Agent', userAgent)
				.set('Psu-User-Agent', 'ForgedBrowser/1.0')
				.set('Psu-Accept', 'application/json')
				.send({userAgent: 'ForgedBrowser/1.0'})
				.expect(400, refusal(400, 'browser_details_needed'));
			expect(response.body.message).toBe(
				'This bank needs details from your browser to sync. Start the sync from Wisp in your browser.',
			);
			expect(getSessionAccounts).not.toHaveBeenCalled();
			expect(await bankSyncRunRepository.countBy({bankConnection: {id: connection.id}})).toBe(0);
		} finally {
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('cancels a disconnected manual refresh without importing data or replaying presence', async () => {
		if (!httpServer.listening) await app.listen(0, '127.0.0.1');
		const {connection, bankAccount} = await createAuthorizedConnection('manual-refresh-disconnect');
		const nextSyncAt = new Date(Date.now() + 6 * 60 * 60 * 1000);
		await bankConnectionRepository.update(connection.id, {nextSyncAt, syncStatus: 'SUCCEEDED'});
		getAccountBalances.mockResolvedValue(makeBalances());
		let providerSignal: AbortSignal | undefined;
		let releaseProvider!: () => void;
		let enterProvider!: () => void;
		const entered = new Promise<void>((resolve) => {
			enterProvider = resolve;
		});
		getAccountTransactions.mockImplementationOnce(
			(_accountId, _options, signal) =>
				new Promise((resolve, reject) => {
					providerSignal = signal;
					releaseProvider = () => resolve(fetchedTransactions(makeTransactions('cancelled-refresh')));
					signal?.addEventListener(
						'abort',
						() => reject(new EnableBankingClientError('provider_unreachable')),
						{once: true},
					);
					enterProvider();
				}),
		);
		const pending = verifiedAgent
			.post(`/bank-connections/${connection.id}/refresh`)
			.set('Origin', 'http://localhost:5173')
			.set('User-Agent', 'ExampleBrowser/1.0');
		const completed = pending.then(
			() => undefined,
			() => undefined,
		);
		try {
			await entered;
			pending.abort();
			for (let attempt = 0; attempt < 100 && !providerSignal?.aborted; attempt += 1)
				await new Promise((resolve) => setTimeout(resolve, 10));
			expect(providerSignal?.aborted).toBe(true);
			for (let attempt = 0; attempt < 100 && (await redis.exists(`banking:sync:${connection.id}`)); attempt += 1)
				await new Promise((resolve) => setTimeout(resolve, 10));
			expect(await redis.exists(`banking:sync:${connection.id}`)).toBe(0);
			expect(await bankTransactionRepository.countBy({bankAccountId: bankAccount.id})).toBe(0);
			expect(await bankAccountBalanceRepository.countBy({bankAccountId: bankAccount.id})).toBe(0);
			expect(await bankConnectionRepository.findOneByOrFail({id: connection.id})).toMatchObject({
				nextSyncAt,
				syncStatus: 'SUCCEEDED',
				syncStartedAt: null,
			});
			expect(await bankSyncRunRepository.findOneByOrFail({bankConnection: {id: connection.id}})).toMatchObject({
				status: 'FAILED',
				finishedAt: expect.any(Date),
				failures: [
					{
						kind: 'cancelled',
						bankAccountId: null,
						code: 'request_aborted',
						httpStatus: null,
						retryAfter: false,
					},
				],
			});
		} finally {
			releaseProvider?.();
			await completed;
			for (let attempt = 0; attempt < 100 && (await redis.exists(`banking:sync:${connection.id}`)); attempt += 1)
				await new Promise((resolve) => setTimeout(resolve, 10));
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('returns provider cooldown metadata and refuses manual refresh during Retry-After', async () => {
		const {connection} = await createAuthorizedConnection('manual-refresh-rate-limit');
		getAccountBalances.mockResolvedValue(makeBalances());
		getAccountBalances.mockRejectedValueOnce(new EnableBankingClientError('ASPSP_RATE_LIMIT_EXCEEDED', 429, 1_800));
		getAccountTransactions.mockClear();
		try {
			const response = await verifiedAgent
				.post(`/bank-connections/${connection.id}/refresh`)
				.set('Origin', 'http://localhost:5173')
				.set('User-Agent', 'ExampleBrowser/1.0')
				.expect(200);
			expect(response.body).toMatchObject({
				status: 'PARTIAL',
				finishedAt: expect.any(String),
				rateLimitSource: 'enable-banking',
				retryAfterSeconds: 1_800,
			});
			expect(getAccountTransactions).not.toHaveBeenCalled();
			const saved = await bankConnectionRepository.findOneByOrFail({id: connection.id});
			expect(saved.syncStatus).toBe('RATE_LIMITED');
			expect(saved.nextSyncAt!.getTime() - new Date(response.body.finishedAt).getTime()).toBe(1_800_000);
			getAspsps.mockClear();
			getSessionAccounts.mockClear();
			const cooldown = await verifiedAgent
				.post(`/bank-connections/${connection.id}/refresh`)
				.set('Origin', 'http://localhost:5173')
				.set('User-Agent', 'ExampleBrowser/1.0')
				.expect(429);
			expect(Number(cooldown.headers['retry-after'])).toBeGreaterThan(0);
			expect(Number(cooldown.headers['retry-after'])).toBeLessThanOrEqual(1_800);
			expect(cooldown.body).toEqual({
				statusCode: 429,
				code: TOO_MANY_REQUESTS_CODE,
				message: 'Too many requests. Try again in about 30 minutes.',
				rateLimitSource: 'enable-banking',
				retryAfterSeconds: Number(cooldown.headers['retry-after']),
			} satisfies TooManyRequestsError);
			expect(getAspsps).not.toHaveBeenCalled();
			expect(getSessionAccounts).not.toHaveBeenCalled();
			expect(await bankSyncRunRepository.countBy({bankConnection: {id: connection.id}})).toBe(1);
			await bankConnectionRepository.update(connection.id, {
				nextSyncAt: new Date(Date.now() - 1),
				lastSyncedAt: new Date(Date.now() - 5 * 60 * 1000 - 1000),
			});
			getAccountTransactions.mockResolvedValue(fetchedTransactions([]));
			const retry = await verifiedAgent
				.post(`/bank-connections/${connection.id}/refresh`)
				.set('Origin', 'http://localhost:5173')
				.set('User-Agent', 'ExampleBrowser/1.0')
				.expect(200);
			expect(retry.body.status).toBe('SUCCEEDED');
		} finally {
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it.each(['manual', 'automatic'] as const)(
		'serializes an active %s sync with manual refresh, automatic sync and deletion',
		async (entry) => {
			if (!httpServer.listening) await app.listen(0, '127.0.0.1');
			const {connection} = await createAuthorizedConnection(`manual-refresh-lock-${entry}`);
			getAccountBalances.mockResolvedValue(makeBalances());
			getAccountTransactions.mockClear();
			let enterProvider!: () => void;
			let releaseProvider!: () => void;
			const entered = new Promise<void>((resolve) => {
				enterProvider = resolve;
			});
			getAccountTransactions.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						releaseProvider = () => resolve(fetchedTransactions([]));
						enterProvider();
					}),
			);
			const active =
				entry === 'manual'
					? verifiedAgent
							.post(`/bank-connections/${connection.id}/refresh`)
							.set('Origin', 'http://localhost:5173')
							.set('User-Agent', 'ExampleBrowser/1.0')
							.expect(200)
							.then(({body}) => body)
					: app.get(BankingSyncService).synchronizeAutomatically(connection.id);
			try {
				await entered;
				const conflict = await verifiedAgent
					.post(`/bank-connections/${connection.id}/refresh`)
					.set('Origin', 'http://localhost:5173')
					.expect(409, refusal(409, 'sync_running'));
				expect(conflict.body.message).toBe('A bank sync is already running.');
				await expect(app.get(BankingSyncService).synchronizeAutomatically(connection.id)).rejects.toMatchObject(
					{status: 409, message: 'A bank sync is already running.'},
				);
				await verifiedAgent
					.delete(`/bank-connections/${connection.id}`)
					.send({confirmation: 'DELETE'})
					.expect(409);
				expect(getAccountTransactions).toHaveBeenCalledTimes(1);
				if (entry === 'automatic') expect(getAccountTransactions.mock.calls[0]).toHaveLength(3);
				releaseProvider();
				expect(await active).toMatchObject({status: 'SUCCEEDED', finishedAt: expect.anything()});
				expect(await bankSyncRunRepository.countBy({bankConnection: {id: connection.id}})).toBe(1);
			} finally {
				releaseProvider?.();
				await active;
				await bankConnectionRepository.delete(connection.id);
			}
		},
	);

	it.each(['manual', 'automatic'] as const)(
		'takes over a %s sync left RUNNING by a crashed process and finishes its run as interrupted, an automatic one only once the run outlasts the running timeout',
		async (entry) => {
			const {connection} = await createAuthorizedConnection(`crashed-sync-${entry}`);
			const crashedRun = await fixtures.createSyncRun(connection, {status: 'RUNNING'});
			const runningTimeoutMs = resolveDurationMs(
				app.get(ConfigurationService).get('BANKING_SYNC_RUNNING_TIMEOUT'),
				'BANKING_SYNC_RUNNING_TIMEOUT',
			);
			await bankConnectionRepository.update(connection.id, {
				syncStatus: 'RUNNING',
				syncStartedAt: new Date(Date.now() - runningTimeoutMs + 60 * 1000),
				nextSyncAt: new Date(Date.now() - 1),
			});
			getAccountBalances.mockResolvedValue(makeBalances());
			getAccountTransactions.mockResolvedValue(fetchedTransactions([]));
			const processSyncJob = () =>
				app
					.get(BankingSyncProcessor)
					.process({name: SYNC_BANK_CONNECTION_JOB, data: {connectionId: connection.id}} as Job);

			try {
				if (entry === 'automatic') {
					await processSyncJob();
					expect(await bankSyncRunRepository.findBy({bankConnection: {id: connection.id}})).toEqual([
						expect.objectContaining({id: crashedRun.id, status: 'RUNNING', finishedAt: null}),
					]);
					expect(await bankConnectionRepository.findOneByOrFail({id: connection.id})).toMatchObject({
						syncStatus: 'RUNNING',
					});
					await bankConnectionRepository.update(connection.id, {
						syncStartedAt: new Date(Date.now() - runningTimeoutMs - 60 * 1000),
					});
				}
				const run =
					entry === 'manual'
						? (
								await verifiedAgent
									.post(`/bank-connections/${connection.id}/refresh`)
									.set('Origin', 'http://localhost:5173')
									.set('User-Agent', 'ExampleBrowser/1.0')
									.expect(200)
							).body
						: await processSyncJob().then(() =>
								bankSyncRunRepository.findOneByOrFail({
									bankConnection: {id: connection.id},
									id: Not(crashedRun.id),
								}),
							);

				expect(run).toMatchObject({status: 'SUCCEEDED'});
				expect(run.id).not.toBe(crashedRun.id);
				expect(await bankSyncRunRepository.findOneByOrFail({id: crashedRun.id})).toMatchObject({
					status: 'FAILED',
					finishedAt: expect.any(Date),
					failures: [
						{
							kind: 'interrupted',
							bankAccountId: null,
							code: 'sync_interrupted',
							httpStatus: null,
							retryAfter: false,
						},
					],
				});
				expect(await bankConnectionRepository.findOneByOrFail({id: connection.id})).toMatchObject({
					status: 'AUTHORIZED',
					syncStatus: 'SUCCEEDED',
					syncStartedAt: null,
				});
			} finally {
				await bankConnectionRepository.delete(connection.id);
			}
		},
	);

	it('refuses manual refresh when consent has expired, even right after a sync', async () => {
		const {connection} = await createAuthorizedConnection('manual-refresh-expired');
		await bankConnectionRepository.update(connection.id, {
			consentValidUntil: new Date(Date.now() - 1000),
			nextSyncAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
			lastSyncedAt: new Date(),
		});
		getAspsps.mockClear();
		getSessionAccounts.mockClear();
		try {
			const response = await verifiedAgent
				.post(`/bank-connections/${connection.id}/refresh`)
				.set('Origin', 'http://localhost:5173')
				.expect(409, refusal(409, 'bank_access_ended'));
			expect(response.body.message).toBe("Wisp's access to this bank has ended. Reconnect the bank.");
			expect(await bankConnectionRepository.findOneByOrFail({id: connection.id})).toMatchObject({
				status: 'EXPIRED',
				syncStatus: 'EXPIRED',
				nextSyncAt: null,
			});
			expect(await bankSyncRunRepository.countBy({bankConnection: {id: connection.id}})).toBe(0);
			expect(getAspsps).not.toHaveBeenCalled();
			expect(getSessionAccounts).not.toHaveBeenCalled();
		} finally {
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it.each(['PARTIAL', 'FAILED'] as const)(
		'returns a finished %s manual refresh with stored successful endpoint data',
		async (status) => {
			const {connection, bankAccount} = await createAuthorizedConnection(`manual-refresh-${status}`);
			if (status === 'FAILED')
				getSessionAccounts.mockRejectedValueOnce(new EnableBankingClientError('provider_unreachable', 502));
			getAccountBalances.mockRejectedValueOnce(new EnableBankingClientError('provider_unreachable', 502));
			if (status === 'PARTIAL')
				getAccountTransactions.mockResolvedValueOnce(fetchedTransactions(makeTransactions('manual-partial')));
			else
				getAccountTransactions.mockRejectedValueOnce(new EnableBankingClientError('provider_unreachable', 502));
			try {
				const response = await verifiedAgent
					.post(`/bank-connections/${connection.id}/refresh`)
					.set('Origin', 'http://localhost:5173')
					.set('User-Agent', 'ExampleBrowser/1.0')
					.expect(200);
				expect(response.body).toMatchObject({
					status,
					finishedAt: expect.any(String),
					transactionsAdded: status === 'PARTIAL' ? 5 : 0,
					rateLimitSource: null,
					retryAfterSeconds: null,
				});
				expect(await bankSyncRunRepository.findOneByOrFail({id: response.body.id})).toMatchObject({
					status,
					finishedAt: expect.any(Date),
				});
				expect(await bankTransactionRepository.countBy({bankAccountId: bankAccount.id})).toBe(
					status === 'PARTIAL' ? 5 : 0,
				);
				const saved = await bankConnectionRepository.findOneByOrFail({id: connection.id});
				expect(saved.syncStatus).toBe(status);
				expect(JSON.stringify(saved)).not.toContain('ExampleBrowser/1.0');
			} finally {
				await bankConnectionRepository.delete(connection.id);
			}
		},
	);

	type BankAccountFixture = {
		providerAccountId: string;
		identificationHash: string;
		details?: string;
		currency?: string;
		iban?: string;
		name?: string;
	};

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

function makeBalances(): EnableBankingBalance[] {
	return [
		{
			name: 'Available balance',
			balanceType: 'AVAILABLE',
			amount: '123.45',
			currency: 'EUR',
			lastChangeDateTime: '2026-08-26T12:00:00.000Z',
			referenceDate: '2026-08-26',
			lastCommittedTransaction: 'provider-entry-sync-last',
		},
		{
			name: 'Booked balance',
			balanceType: 'BOOKED',
			amount: '120.00',
			currency: 'EUR',
			referenceDate: '2026-08-26',
		},
	];
}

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
