import {jest} from '@jest/globals';
import {INestApplication, Logger} from '@nestjs/common';
import Redis from 'ioredis';
import {generateKeyPairSync, randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';
import {In, Repository} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {addDays} from '@modules/banking/banking.utils';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {BankAccountBalance} from '@modules/banking/sync/bank-account-balance.entity';
import {BankSyncRun} from '@modules/banking/sync/bank-sync-run.entity';
import {BankingSyncService} from '@modules/banking/sync/banking-sync.service';
import {EnableBankingClient, EnableBankingClientError} from '@modules/banking/sync/enable-banking.client';
import {EnableBankingBalance, EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD} from '../../../scripts/seed-data/seed.constants';
import {enableFileImportE2e, enableOperatorAlertsE2e, getApp, loginAgent} from '../../setup/e2e.setup';
import {fetchedTransactions} from '../../utils/banking-utils';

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

	it('marks expired consent before synchronization', async () => {
		const connection = await fixtures.createConnection(account, {
			providerSessionId: app.get(BankingEncryptionService).encrypt('expired-session'),
			consentValidUntil: new Date(Date.now() - 1),
		});

		try {
			getSessionAccounts.mockClear();
			getAccountBalances.mockClear();
			getAccountTransactions.mockClear();
			await expect(synchronizeDue(connection.id)).rejects.toMatchObject({
				status: 409,
			});

			expect(getSessionAccounts).not.toHaveBeenCalled();
			expect(getAccountBalances).not.toHaveBeenCalled();
			expect(getAccountTransactions).not.toHaveBeenCalled();
			const expiredConnection = await bankConnectionRepository.findOneBy({id: connection.id});
			expect(expiredConnection).toMatchObject({
				status: 'EXPIRED',
				syncStatus: 'EXPIRED',
			});
			expect(await bankSyncRunRepository.count({where: {bankConnection: {id: connection.id}}})).toBe(0);
		} finally {
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('stops the run on HTTP 429 with any code and waits at least the minimum cooldown', async () => {
		const connection = await createAuthorizedConnectionWithAccounts('rate-limit-session', [
			'rate-limit-first-account',
			'rate-limit-second-account',
		]);
		getAccountBalances.mockClear();
		getAccountTransactions.mockClear();
		getAccountBalances.mockRejectedValueOnce(new EnableBankingClientError('TOO_MANY_REQUESTS_EXAMPLE', 429, 17));
		getAccountBalances.mockResolvedValue(makeBalances());
		getAccountTransactions.mockResolvedValue(fetchedTransactions([]));
		const covered = {
			transactionsFetchedThrough: '2026-08-30',
			syncCoveredFrom: '2026-06-01',
			syncCoveredThrough: '2026-08-30',
		};
		await bankAccountRepository.update({bankConnection: {id: connection.id}}, covered);

		try {
			const response = await app.get(BankingSyncService).synchronizeAutomatically(connection.id);

			expect(response).toMatchObject({
				status: 'PARTIAL',
				rateLimitSource: 'enable-banking',
				retryAfterSeconds: 15 * 60,
			});
			expect(getAccountBalances).toHaveBeenCalledTimes(1);
			expect(getAccountTransactions).not.toHaveBeenCalled();
			const saved = await bankConnectionRepository.findOneByOrFail({id: connection.id});
			expect(saved).toMatchObject({status: 'AUTHORIZED', syncStatus: 'RATE_LIMITED'});
			expect(saved.nextSyncAt!.getTime() - new Date(response!.finishedAt!).getTime()).toBe(15 * 60 * 1000);
			const bankAccounts = await bankAccountRepository.findBy({bankConnection: {id: connection.id}});
			expect(bankAccounts).toHaveLength(2);
			for (const bankAccount of bankAccounts) expect(bankAccount).toMatchObject(covered);
		} finally {
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it.each([
		['EXPIRED_SESSION', 401],
		['REVOKED_SESSION', 401],
		['CLOSED_SESSION', 401],
		['SESSION_DOES_NOT_EXIST', 404],
	])('expires the connection when an account request reports the session ended with %s', async (code, httpStatus) => {
		const connection = await createAuthorizedConnectionWithAccounts(`session-ended-${code}`, [
			`session-ended-first-${code}`,
			`session-ended-second-${code}`,
		]);
		getAccountBalances.mockClear();
		getAccountTransactions.mockClear();
		getAccountBalances.mockRejectedValueOnce(new EnableBankingClientError(code, httpStatus));
		getAccountBalances.mockResolvedValue(makeBalances());
		getAccountTransactions.mockResolvedValue(fetchedTransactions([]));

		try {
			const response = await app.get(BankingSyncService).synchronizeAutomatically(connection.id);

			expect(response).toMatchObject({status: 'PARTIAL'});
			expect(getAccountBalances).toHaveBeenCalledTimes(1);
			expect(getAccountTransactions).not.toHaveBeenCalled();
			expect(await bankConnectionRepository.findOneByOrFail({id: connection.id})).toMatchObject({
				status: 'EXPIRED',
				syncStatus: 'EXPIRED',
				nextSyncAt: null,
			});
		} finally {
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('expires the connection when the provider reports its session revoked', async () => {
		const {connection} = await createAuthorizedConnection('session-revoked-status');
		getSessionAccounts.mockResolvedValueOnce({status: 'REVOKED', accountIds: []});
		getAccountBalances.mockClear();

		try {
			const response = await app.get(BankingSyncService).synchronizeAutomatically(connection.id);

			expect(response).toMatchObject({status: 'FAILED'});
			expect(getAccountBalances).not.toHaveBeenCalled();
			expect(await bankConnectionRepository.findOneByOrFail({id: connection.id})).toMatchObject({
				status: 'EXPIRED',
				syncStatus: 'EXPIRED',
				nextSyncAt: null,
			});
		} finally {
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('keeps the connection authorized for a retry and logs an error when the provider refuses Wisp itself', async () => {
		const {connection} = await createAuthorizedConnection('application-refused-session');
		// Enable Banking: a 401 without a session code means Wisp's own JWT, key or clock failed, not the user's consent.
		getSessionAccounts.mockRejectedValueOnce(new EnableBankingClientError('UNAUTHORIZED_ACCESS', 401));
		getAccountBalances.mockClear();
		getAccountTransactions.mockClear();
		const error = jest.spyOn(Logger.prototype, 'error');

		try {
			const response = await app.get(BankingSyncService).synchronizeAutomatically(connection.id);

			expect(response).toMatchObject({status: 'FAILED'});
			expect(getAccountBalances).not.toHaveBeenCalled();
			expect(getAccountTransactions).not.toHaveBeenCalled();
			const saved = await bankConnectionRepository.findOneByOrFail({id: connection.id});
			expect(saved).toMatchObject({status: 'AUTHORIZED', syncStatus: 'FAILED', syncFailureCount: 1});
			expect(saved.nextSyncAt!.getTime()).toBeGreaterThan(Date.now());
			expect(error.mock.calls.map(([message]) => String(message))).toContain(
				`Enable Banking refused Wisp's application credentials during the session request for connection ${connection.id}: session UNAUTHORIZED_ACCESS HTTP 401`,
			);
		} finally {
			error.mockRestore();
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('marks a run partial when one call fails, even with HTTP 403, keeping the connection and successful account data, then retries only the failed calls once, whichever kind and account they were', async () => {
		const connection = await createAuthorizedConnectionWithAccounts('partial-session', [
			'partial-success-account',
			'partial-balances-failed-account',
			'partial-transactions-failed-account',
		]);
		getAccountBalances.mockImplementation(async (accountId) => {
			if (accountId === 'partial-balances-failed-account') {
				throw new EnableBankingClientError('ASPSP_ACCOUNT_NOT_ACCESSIBLE', 403);
			}
			return makeBalances();
		});
		getAccountTransactions.mockImplementation(async (accountId) =>
			accountId === 'partial-success-account'
				? fetchedTransactions(makeTransactions('partial'), 2)
				: fetchedTransactions([]),
		);
		const warn = jest.spyOn(Logger.prototype, 'warn');
		const providerCalls = () => ({
			session: getSessionAccounts.mock.calls.length,
			balances: getAccountBalances.mock.calls.map(([accountId]) => accountId).sort(),
			transactions: getAccountTransactions.mock.calls.map(([accountId, options]) => [accountId, options]),
		});
		const clearProviderCalls = () => {
			getSessionAccounts.mockClear();
			getAccountBalances.mockClear();
			getAccountTransactions.mockClear();
		};
		const runSummary = (runId: string) =>
			warn.mock.calls
				.map(([message]) => String(message))
				.find((message) => message.startsWith(`Bank synchronization run ${runId} `));

		try {
			const balancesFailedRun = await app.get(BankingSyncService).synchronizeAutomatically(connection.id);
			expect(balancesFailedRun).toMatchObject({
				status: 'PARTIAL',
			});
			const findBankAccount = (providerAccountId: string) =>
				bankAccountRepository.findOneOrFail({
					where: {bankConnection: {id: connection.id}, providerAccountId},
				});
			const successfulBankAccount = await findBankAccount('partial-success-account');
			const balancesFailedBankAccount = await findBankAccount('partial-balances-failed-account');
			const transactionsFailedBankAccount = await findBankAccount('partial-transactions-failed-account');
			expect(await bankTransactionRepository.count({where: {bankAccountId: successfulBankAccount.id}})).toBe(5);
			expect(successfulBankAccount).toMatchObject({
				transactionsFetchedThrough: balancesFailedRun!.requestedTo,
				syncCoveredFrom: null,
				syncCoveredThrough: null,
			});
			expect(JSON.stringify(balancesFailedRun)).not.toContain('ASPSP_ACCOUNT_NOT_ACCESSIBLE');
			const failures = [
				{
					kind: 'transactions',
					bankAccountId: successfulBankAccount.id,
					code: 'unparseable_transactions',
					httpStatus: null,
					retryAfter: false,
					droppedTransactions: 2,
				},
				{
					kind: 'balances',
					bankAccountId: balancesFailedBankAccount.id,
					code: 'ASPSP_ACCOUNT_NOT_ACCESSIBLE',
					httpStatus: 403,
					retryAfter: false,
				},
			];
			const storedFailures = (await bankSyncRunRepository.findOneByOrFail({id: balancesFailedRun!.id})).failures;
			expect(storedFailures).toHaveLength(failures.length);
			expect(storedFailures).toEqual(expect.arrayContaining(failures));
			const summary = runSummary(balancesFailedRun!.id);
			expect(summary).toContain(`for connection ${connection.id} finished PARTIAL: `);
			for (const part of [
				`transactions[${successfulBankAccount.id}] unparseable_transactions dropped 2`,
				`balances[${balancesFailedBankAccount.id}] ASPSP_ACCOUNT_NOT_ACCESSIBLE HTTP 403`,
			])
				expect(summary).toContain(part);
			const connectionsResponse = await verifiedAgent.get('/bank-connections').expect(200);
			expect(connectionsResponse.body.find(({id}: {id: string}) => id === connection.id)).toMatchObject({
				status: 'AUTHORIZED',
				syncStatus: 'PARTIAL',
				lastSyncedAt: balancesFailedRun?.finishedAt,
				lastSuccessfulSyncAt: null,
			});

			const afterPartial = await bankConnectionRepository.findOneByOrFail({id: connection.id});
			expect(afterPartial.syncRetryCalls).toEqual([
				{kind: 'balances', bankAccountId: balancesFailedBankAccount.id},
			]);
			expect(afterPartial.nextSyncAt!.getTime() - new Date(balancesFailedRun!.finishedAt!).getTime()).toBe(
				15 * 60 * 1000,
			);
			clearProviderCalls();
			getAccountBalances.mockResolvedValue([]);
			const balancesRetry = await synchronizeDue(connection.id);

			expect(providerCalls()).toEqual({
				session: 0,
				balances: ['partial-balances-failed-account'],
				transactions: [],
			});
			expect(balancesRetry).toMatchObject({status: 'SUCCEEDED', accountsFetched: 1, balancesFetched: 0});
			expect(await bankAccountBalanceRepository.countBy({bankAccountId: balancesFailedBankAccount.id})).toBe(0);
			expect(await findBankAccount('partial-balances-failed-account')).toMatchObject({
				currentBalanceAmount: null,
				balanceUpdatedAt: null,
			});
			expect(await bankConnectionRepository.findOneByOrFail({id: connection.id})).toMatchObject({
				syncStatus: 'SUCCEEDED',
				syncRetryCalls: null,
			});

			const providerError = (retryAfterSeconds?: number) =>
				new EnableBankingClientError('ASPSP_ERROR', 503, retryAfterSeconds);
			getAccountBalances.mockImplementation(async (accountId) => {
				if (accountId !== 'partial-balances-failed-account') throw providerError();
				return makeBalances();
			});
			getAccountTransactions.mockImplementation(async (accountId) => {
				if (accountId === 'partial-transactions-failed-account') throw providerError(60);
				return fetchedTransactions([]);
			});
			const earlierCursor = addDays(balancesFailedRun!.requestedTo!, -3);
			const earlierCoverage = {
				transactionsFetchedThrough: earlierCursor,
				syncCoveredFrom: addDays(earlierCursor, -30),
				syncCoveredThrough: earlierCursor,
			};
			await bankAccountRepository.update(transactionsFailedBankAccount.id, earlierCoverage);
			const bothKindsFailedRun = await synchronizeDue(connection.id);
			expect(bothKindsFailedRun).toMatchObject({status: 'PARTIAL'});
			expect((await bankSyncRunRepository.findOneByOrFail({id: bothKindsFailedRun!.id})).failures).toEqual(
				expect.arrayContaining([
					{
						kind: 'balances',
						bankAccountId: successfulBankAccount.id,
						code: 'ASPSP_ERROR',
						httpStatus: 503,
						retryAfter: false,
					},
					{
						kind: 'balances',
						bankAccountId: transactionsFailedBankAccount.id,
						code: 'ASPSP_ERROR',
						httpStatus: 503,
						retryAfter: false,
					},
					{
						kind: 'transactions',
						bankAccountId: transactionsFailedBankAccount.id,
						code: 'ASPSP_ERROR',
						httpStatus: 503,
						retryAfter: true,
					},
				]),
			);
			expect(runSummary(bothKindsFailedRun!.id)).toContain(
				`transactions[${transactionsFailedBankAccount.id}] ASPSP_ERROR HTTP 503 Retry-After`,
			);
			const retryCalls = (await bankConnectionRepository.findOneByOrFail({id: connection.id})).syncRetryCalls;
			expect(retryCalls).toHaveLength(3);
			expect(retryCalls).toEqual(
				expect.arrayContaining([
					{kind: 'balances', bankAccountId: successfulBankAccount.id},
					{kind: 'balances', bankAccountId: transactionsFailedBankAccount.id},
					{kind: 'transactions', bankAccountId: transactionsFailedBankAccount.id},
				]),
			);
			clearProviderCalls();
			getAccountBalances.mockResolvedValue(makeBalances());
			getAccountTransactions.mockImplementation(async (accountId) => {
				if (accountId === 'partial-transactions-failed-account') throw providerError();
				return fetchedTransactions([]);
			});
			const bothKindsRetry = await synchronizeDue(connection.id);

			expect(providerCalls()).toEqual({
				session: 0,
				balances: ['partial-success-account', 'partial-transactions-failed-account'],
				transactions: [
					[
						'partial-transactions-failed-account',
						{strategy: 'default', dateFrom: addDays(earlierCursor, -7)},
					],
				],
			});
			expect(bothKindsRetry).toMatchObject({status: 'PARTIAL', accountsFetched: 2, balancesFetched: 4});
			const afterRetry = await bankConnectionRepository.findOneByOrFail({id: connection.id});
			expect(afterRetry).toMatchObject({syncStatus: 'PARTIAL', syncRetryCalls: null, syncFailureCount: 2});
			expect(afterRetry.nextSyncAt!.getTime() - new Date(bothKindsRetry!.finishedAt!).getTime()).toBe(
				6 * 60 * 60 * 1000,
			);
			expect(await findBankAccount('partial-transactions-failed-account')).toMatchObject(earlierCoverage);
		} finally {
			warn.mockRestore();
			getAccountBalances.mockReset();
			getAccountTransactions.mockReset();
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('records an unexpected exception during the provider fetch as an internal failure', async () => {
		const {connection} = await createAuthorizedConnection('internal-failure-session');
		const syncService = app.get(BankingSyncService);
		const fetchAccounts = jest
			.spyOn(syncService as unknown as {fetchAccounts: () => Promise<never>}, 'fetchAccounts')
			.mockRejectedValueOnce(new TypeError('Cannot read 12.34\n    at Example Shop'));
		const warn = jest.spyOn(Logger.prototype, 'warn');

		try {
			const response = await syncService.synchronizeAutomatically(connection.id);

			expect(response).toMatchObject({status: 'FAILED'});
			expect((await bankSyncRunRepository.findOneByOrFail({id: response!.id})).failures).toEqual([
				{kind: 'internal', bankAccountId: null, code: 'TypeError', httpStatus: null, retryAfter: false},
			]);
			const logged = warn.mock.calls.map(([message]) => String(message));
			const unexpected = logged.find((message) =>
				message.startsWith(`Bank synchronization run ${response!.id} failed unexpectedly: TypeError\n`),
			);
			expect(unexpected).toMatch(/\n\s+at /);
			expect(logged).toContain(
				`Bank synchronization run ${response!.id} for connection ${connection.id} finished FAILED: internal TypeError`,
			);
			expect(logged.join('\n')).not.toContain('Example Shop');
			expect(await bankConnectionRepository.findOneByOrFail({id: connection.id})).toMatchObject({
				syncStatus: 'FAILED',
				syncFailureCount: 1,
			});
		} finally {
			fetchAccounts.mockRestore();
			warn.mockRestore();
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('imports the pages fetched before a repeated continuation key and keeps the account window for a retry', async () => {
		const {connection, bankAccount} = await createAuthorizedConnection('pagination-loop-session');
		getAccountBalances.mockResolvedValueOnce(makeBalances());
		const rows = makeTransactions('pagination-loop').map((transaction) => ({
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
			const page = parsed.searchParams.has('continuation_key') ? rows.slice(2) : rows.slice(0, 2);
			return new Response(JSON.stringify({transactions: page, continuation_key: 'same-page'}), {status: 200});
		});
		getAccountTransactions.mockImplementation((...args) =>
			EnableBankingClient.prototype.getAccountTransactions.call(enableBankingClient, ...args),
		);

		try {
			const response = await app.get(BankingSyncService).synchronizeAutomatically(connection.id);

			expect(transport).toHaveBeenCalledTimes(2);
			expect(response).toMatchObject({status: 'PARTIAL', transactionsFetched: 5, transactionsAdded: 5});
			expect(await bankTransactionRepository.countBy({bankAccountId: bankAccount.id})).toBe(5);
			expect((await bankSyncRunRepository.findOneByOrFail({id: response!.id})).failures).toEqual([
				{
					kind: 'transactions',
					bankAccountId: bankAccount.id,
					code: 'provider_pagination_loop',
					httpStatus: null,
					retryAfter: false,
				},
			]);
			expect(await bankAccountRepository.findOneByOrFail({id: bankAccount.id})).toMatchObject({
				transactionsFetchedThrough: null,
				syncCoveredFrom: null,
				syncCoveredThrough: null,
			});
			expect(await bankConnectionRepository.findOneByOrFail({id: connection.id})).toMatchObject({
				syncStatus: 'PARTIAL',
				syncRetryCalls: [{kind: 'transactions', bankAccountId: bankAccount.id}],
			});
		} finally {
			transport.mockRestore();
			getAccountTransactions.mockReset();
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('rolls back balance and transaction persistence when a transaction cannot be stored', async () => {
		const {connection, bankAccount} = await createAuthorizedConnection('rollback-sync-session');
		getAccountBalances.mockResolvedValueOnce(makeBalances());
		getAccountTransactions.mockResolvedValueOnce(
			fetchedTransactions([
				{
					...makeTransactions('rollback')[0],
					amount: 'not-a-number',
				},
			]),
		);

		const {connection: otherConnection, bankAccounts: otherAccounts} = await createAuthorizedConnectionFixture(
			'rollback-own-transfer-session',
			[
				{
					providerAccountId: 'rollback-own-transfer-current',
					identificationHash: 'hash-rollback-own-transfer-current',
					currency: 'EUR',
					iban: 'NL91ABNA0417164300',
				},
				{
					providerAccountId: 'rollback-own-transfer-savings',
					identificationHash: 'hash-rollback-own-transfer-savings',
					currency: 'EUR',
					iban: 'DE89370400440532013000',
				},
			],
		);
		const transferLeg = (indicator: 'CRDT' | 'DBIT', counterpartyIban: string) => ({
			amount: '313.37',
			currency: 'EUR',
			creditDebitIndicator: indicator,
			bookingDate: '2026-08-14',
			description: 'Online banking transfer',
			counterpartyIban,
		});
		const debit = await fixtures.createTransaction(otherAccounts[0], transferLeg('DBIT', 'DE89370400440532013000'));
		const credit = await fixtures.createTransaction(otherAccounts[1], transferLeg('CRDT', 'NL91ABNA0417164300'));

		try {
			await expect(app.get(BankingSyncService).synchronizeAutomatically(connection.id)).rejects.toMatchObject({
				status: 500,
				message: "Wisp couldn't save this sync.",
			});
			expect(
				(await bankTransactionRepository.findBy({id: In([debit.id, credit.id])})).map(
					({ownTransferEvidence}) => ownTransferEvidence,
				),
			).toEqual(['IBAN', 'IBAN']);
		} finally {
			await bankConnectionRepository.delete(otherConnection.id);
		}
		expect(await bankAccountBalanceRepository.count({where: {bankAccountId: bankAccount.id}})).toBe(0);
		expect(await bankTransactionRepository.count({where: {bankAccountId: bankAccount.id}})).toBe(0);
		expect(await bankSyncRunRepository.count({where: {bankConnection: {id: connection.id}}})).toBe(1);
		expect(await bankSyncRunRepository.findOne({where: {bankConnection: {id: connection.id}}})).toMatchObject({
			status: 'FAILED',
			failures: [
				{kind: 'internal', bankAccountId: null, code: 'QueryFailedError', httpStatus: null, retryAfter: false},
			],
		});
		expect(await bankConnectionRepository.findOneByOrFail({id: connection.id})).toMatchObject({
			status: 'AUTHORIZED',
			syncStatus: 'FAILED',
		});
	});

	type BankAccountFixture = {
		providerAccountId: string;
		identificationHash: string;
		details?: string;
		currency?: string;
		iban?: string;
		name?: string;
	};

	async function synchronizeDue(connectionId: string) {
		await bankConnectionRepository.update(connectionId, {
			nextSyncAt: new Date(Date.now() - 1),
			syncStatus: 'QUEUED',
		});
		return app.get(BankingSyncService).synchronizeAutomatically(connectionId);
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

	async function createAuthorizedConnectionWithAccounts(providerSessionId: string, providerAccountIds: string[]) {
		const {connection} = await createAuthorizedConnectionFixture(
			providerSessionId,
			providerAccountIds.map((providerAccountId) => ({
				providerAccountId,
				identificationHash: `hash-${providerAccountId}`,
			})),
		);
		return connection;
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
