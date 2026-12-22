import {jest} from '@jest/globals';
import {INestApplication, Logger} from '@nestjs/common';
import {BANK_CONNECTION_ERROR_MESSAGES, type BankConnectionStatus} from '@wisp/contracts';
import Redis from 'ioredis';
import {generateKeyPairSync, randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource, Repository} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {dateInAppTimeZone, dateInTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {nameBankIdentity} from '@modules/banking/bank-identity';
import {BANK_TRANSACTION_FINANCIAL_EVENT_TYPES} from '@modules/banking/bank-transaction-financial-event';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {addDays} from '@modules/banking/banking.utils';
import {BankConnectionCallbackResult} from '@modules/banking/connections/bank-connection-callback-result';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {BankAccountBalance} from '@modules/banking/sync/bank-account-balance.entity';
import {BankSyncRun} from '@modules/banking/sync/bank-sync-run.entity';
import {EnableBankingClient} from '@modules/banking/sync/enable-banking.client';
import {EnableBankingBalance, EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {
	SESSION_TEST_ACCOUNT_EMAIL,
	SESSION_TEST_ACCOUNT_PASSWORD,
	VERIFIED_ACCOUNT_EMAIL,
	VERIFIED_ACCOUNT_PASSWORD,
} from '../../../scripts/seed-data/seed.constants';
import {camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, enableOperatorAlertsE2e, getApp, loginAgent} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {fetchedTransactions, pendingProviderDeletes, sweepPendingProviderDeletes} from '../../utils/banking-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {refusal} from '../../utils/refusal';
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
	let createSession: jest.SpiedFunction<EnableBankingClient['createSession']>;
	let getSessionAccounts: jest.SpiedFunction<EnableBankingClient['getSessionAccounts']>;
	let getAccountBalances: jest.SpiedFunction<EnableBankingClient['getAccountBalances']>;
	let getAccountTransactions: jest.SpiedFunction<EnableBankingClient['getAccountTransactions']>;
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
		bankAccountBalanceRepository = fixtures.balances;
		bankTransactionRepository = fixtures.transactions;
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

	it('rejects destructive removal while synchronization owns the connection lock', async () => {
		const {connection} = await createAuthorizedConnection('delete-while-sync-locked');
		const lockKey = `banking:sync:${connection.id}`;

		try {
			deleteSession.mockClear();
			await redis.set(lockKey, 'active-sync', 'EX', 60);
			await verifiedAgent
				.delete(`/bank-connections/${connection.id}`)
				.send({confirmation: 'DELETE'})
				.expect(409, refusal(409, 'sync_running'));
			expect(await bankConnectionRepository.findOneBy({id: connection.id})).not.toBeNull();
			expect(deleteSession).not.toHaveBeenCalled();
		} finally {
			await redis.del(lockKey);
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('cancels pending reauthorization before removing its existing connection', async () => {
		const {connection} = await createAuthorizedConnection('delete-reauthorization-race');
		const state = await authorize();

		const pendingConnection = await bankConnectionRepository.findOne({
			where: {account: {id: account.id}, status: 'PENDING_AUTHORIZATION'},
			order: {createdAt: 'DESC'},
		});
		if (!pendingConnection) throw new Error('Pending connection was not persisted.');

		await verifiedAgent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204);
		expect(await bankConnectionRepository.findOneBy({id: pendingConnection.id})).toMatchObject({
			status: 'CANCELLED',
			authorizationStateHash: null,
		});
		expect(await redis.exists(`banking:authorization:${state}`)).toBe(0);

		const createSessionCallCount = createSession.mock.calls.length;
		await callback({state, code: 'late-reauthorization-code'}, 'error');
		expect(createSession).toHaveBeenCalledTimes(createSessionCallCount);
		await bankConnectionRepository.delete(pendingConnection.id);
	});

	it('refuses a re-authorization whose connection is removed while the bank creates its session', async () => {
		await bankConnectionRepository
			.createQueryBuilder()
			.delete()
			.where('accountId = :accountId', {accountId: account.id})
			.execute();
		const {connection} = await createAuthorizedConnection('reauthorization-removed-during-session');
		const state = await authorize();
		const pendingConnection = await bankConnectionRepository.findOne({
			where: {account: {id: account.id}, status: 'PENDING_AUTHORIZATION'},
			order: {createdAt: 'DESC'},
		});
		if (!pendingConnection) throw new Error('Pending connection was not persisted.');
		createSession.mockImplementationOnce(async () => {
			await verifiedAgent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204);
			return {
				sessionId: 'provider-session-superseded',
				consentValidUntil: '2031-06-01T00:00:00.000Z',
				aspsp: {name: 'ABN AMRO', country: 'NL'},
				accounts: [
					{uid: 'provider-account-superseded', identificationHash: 'hash-superseded', currency: 'EUR'},
				],
			};
		});
		const warn = jest.spyOn(Logger.prototype, 'warn');

		try {
			await callback({state, code: 'superseded-code'}, 'error');

			expect(warn.mock.calls.map(([message]) => String(message))).toContain(
				'Enable Banking authorization failed: authorization_state_state_superseded',
			);
			expect(await bankConnectionRepository.findOneBy({id: connection.id})).toBeNull();
			expect(await bankConnectionRepository.findOneBy({id: pendingConnection.id})).toMatchObject({
				status: 'CANCELLED',
				providerSessionId: null,
			});
			expect(
				await bankConnectionRepository.count({where: {account: {id: account.id}, status: 'AUTHORIZED'}}),
			).toBe(0);
			expect(await bankAccountRepository.count({where: {providerAccountId: 'provider-account-superseded'}})).toBe(
				0,
			);
		} finally {
			warn.mockRestore();
			await bankConnectionRepository.delete(pendingConnection.id);
		}
	});

	it('cleans all pending reauthorizations when removing an existing connection', async () => {
		const {connection} = await createAuthorizedConnection('delete-multiple-reauthorizations');
		const states: string[] = [];
		let pendingConnections: BankConnection[] = [];

		try {
			states.push(await authorize(), await authorize());

			pendingConnections = await bankConnectionRepository.find({
				where: {account: {id: account.id}, status: 'PENDING_AUTHORIZATION'},
				order: {createdAt: 'ASC'},
			});
			expect(pendingConnections).toHaveLength(2);

			await verifiedAgent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204);

			expect(await bankConnectionRepository.findOneBy({id: connection.id})).toBeNull();
			for (const pendingConnection of pendingConnections) {
				expect(await bankConnectionRepository.findOneBy({id: pendingConnection.id})).toMatchObject({
					status: 'CANCELLED',
					authorizationStateHash: null,
				});
			}
			for (const state of states) expect(await redis.exists(`banking:authorization:${state}`)).toBe(0);
		} finally {
			for (const pendingConnection of pendingConnections)
				await bankConnectionRepository.delete(pendingConnection.id);
			await bankConnectionRepository.delete(connection.id);
			for (const state of states) await redis.del(`banking:authorization:${state}`);
		}
	});

	it('removes owned incomplete connections without allowing unauthorized data deletion', async () => {
		const incompleteConnections: BankConnection[] = [];
		let pendingWithAccount: BankConnection | undefined;

		try {
			const pendingConnection = await createIncompleteConnection('PENDING_AUTHORIZATION');
			incompleteConnections.push(pendingConnection);

			await verifiedAgent.delete(`/bank-connections/${pendingConnection.id}`).expect(204);
			expect(await bankConnectionRepository.findOneBy({id: pendingConnection.id})).toBeNull();

			for (const status of ['FAILED', 'CANCELLED'] as const) {
				const connection = await createIncompleteConnection(status);
				incompleteConnections.push(connection);

				await verifiedAgent.delete(`/bank-connections/${connection.id}`).expect(204);
				expect(await bankConnectionRepository.findOneBy({id: connection.id})).toBeNull();
			}

			pendingWithAccount = await createIncompleteConnection('PENDING_AUTHORIZATION');
			await fixtures.createBankAccount(pendingWithAccount, {name: 'Pending child account'});
			await verifiedAgent
				.delete(`/bank-connections/${pendingWithAccount.id}`)
				.expect(409, refusal(409, 'connection_not_removable'));
			expect(await bankConnectionRepository.findOneBy({id: pendingWithAccount.id})).not.toBeNull();
		} finally {
			for (const connection of incompleteConnections) await bankConnectionRepository.delete(connection.id);
			if (pendingWithAccount) await bankConnectionRepository.delete(pendingWithAccount.id);
		}
	});

	it.each(['AUTHORIZED', 'EXPIRED'] as const)(
		'revokes the bank consent, then permanently removes an %s connection and cascades its bank data',
		async (status) => {
			const providerSessionId = `delete-${status.toLowerCase()}-cascade`;
			const providerTransactionId = `delete-${status.toLowerCase()}-transaction`;
			const {connection, bankAccount} = await createAuthorizedConnection(providerSessionId);
			await bankConnectionRepository.update({id: connection.id}, {status});
			await fixtures.createTransaction(bankAccount, {providerTransactionId});
			const syncRun = await fixtures.createSyncRun(connection);
			deleteSession.mockClear();

			await otherVerifiedAgent.delete(`/bank-connections/${connection.id}`).expect(404);
			const unconfirmed = {
				statusCode: 400,
				code: 'removal_unconfirmed',
				message: BANK_CONNECTION_ERROR_MESSAGES.removal_unconfirmed,
			};
			expect((await verifiedAgent.delete(`/bank-connections/${connection.id}`).expect(400)).body).toEqual(
				unconfirmed,
			);
			for (const confirmation of ['DELETE ME', 'delete', ' DELETE', 'DELETE '])
				expect(
					(await verifiedAgent.delete(`/bank-connections/${connection.id}`).send({confirmation}).expect(400))
						.body,
				).toEqual(unconfirmed);
			expect(await bankConnectionRepository.findOneBy({id: connection.id})).not.toBeNull();
			expect(await bankAccountRepository.findOneBy({id: bankAccount.id})).not.toBeNull();
			expect(await bankTransactionRepository.findOneBy({providerTransactionId})).not.toBeNull();
			expect(deleteSession).not.toHaveBeenCalled();

			let connectionExistedAtRevocation = false;
			deleteSession.mockImplementationOnce(async () => {
				connectionExistedAtRevocation =
					(await bankConnectionRepository.findOneBy({id: connection.id})) !== null;
			});
			await verifiedAgent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204);

			expect(deleteSession).toHaveBeenCalledTimes(1);
			expect(deleteSession).toHaveBeenCalledWith(providerSessionId, expect.any(AbortSignal));
			expect(connectionExistedAtRevocation).toBe(true);

			expect(await bankConnectionRepository.findOneBy({id: connection.id})).toBeNull();
			expect(await bankAccountRepository.findOneBy({id: bankAccount.id})).toBeNull();
			expect(await bankTransactionRepository.findOneBy({providerTransactionId})).toBeNull();
			expect(await bankSyncRunRepository.findOneBy({id: syncRun.id})).toBeNull();
		},
	);

	it.each([
		['the same bank account identity', {identificationHash: 'stable-account-kept'}],
		[
			'another identity but the same IBAN',
			{identificationHash: 'stable-account-kept-new', iban: 'NL91ABNA0417164300'},
		],
	])(
		'keeps a removed bank’s accounts and history as imported files, and connecting the bank again with %s syncs into them',
		async (_, reconnectedAccount) => {
			const owner = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
			const timeZone = 'America/New_York';
			await app
				.get(DataSource)
				.query('UPDATE "accounts" SET "timeZone" = $2 WHERE "id" = $1', [owner.id, timeZone]);
			const iban = 'NL91ABNA0417164300';
			const [booked, other, , , later] = makeTransactions('kept').map((row) => ({
				...row,
				balanceAfterAmount: undefined,
				balanceAfterCurrency: undefined,
			}));
			const pending = {
				...other,
				providerTransactionId: 'provider-transaction-kept-pending',
				entryReference: 'provider-entry-kept-pending',
				amount: '9.99',
				description: 'Pending card payment',
				status: 'PDNG',
			};
			const exchangeDebit: EnableBankingTransaction = {
				providerTransactionId: 'provider-transaction-kept-exchange',
				entryReference: 'provider-entry-kept-exchange',
				amount: '20.00',
				currency: 'EUR',
				creditDebitIndicator: 'DBIT',
				status: 'BOOK',
				bookingDate: '2026-08-25',
				valueDate: '2026-08-25',
				description: 'Exchanged to USD',
			};
			sessionAccountIdsBySession.set('provider-session-kept-first', ['provider-account-kept-first']);
			sessionAccountIdsBySession.set('provider-session-kept-again', ['provider-account-kept-again']);
			getAccountBalances.mockResolvedValue(makeBalances());
			getAccountTransactions.mockReset();
			getAccountTransactions.mockResolvedValue(fetchedTransactions([booked, other, pending, exchangeDebit]));

			const firstState = await authorize(owner.agent);
			createSession.mockResolvedValueOnce({
				sessionId: 'provider-session-kept-first',
				consentValidUntil: '2030-01-01T00:00:00.000Z',
				aspsp: {name: 'ABN AMRO', country: 'NL'},
				accounts: [
					{
						uid: 'provider-account-kept-first',
						identificationHash: 'stable-account-kept',
						iban,
						currency: 'EUR',
					},
				],
			});
			await callback({state: firstState, code: 'kept-first-code'}, 'connected');
			const [connection] = await bankConnectionRepository.findBy({
				account: {id: owner.id},
				status: 'AUTHORIZED',
			});
			await waitFor(
				() => bankSyncRunRepository.findOneBy({bankConnection: {id: connection.id}, status: 'SUCCEEDED'}),
				(run) => run !== null,
			);
			const synced = await bankAccountRepository.findOneByOrFail({bankConnection: {id: connection.id}});
			expect(synced.bankIdentity).toBe('name:abn amro');
			const bookedRow = await bankTransactionRepository.findOneByOrFail({
				bankAccountId: synced.id,
				providerTransactionId: booked.providerTransactionId,
			});
			await bankTransactionRepository.update(bookedRow.id, {category: 'GROCERIES', categorySource: 'MANUAL'});
			expect(synced.currentBalanceAmount).not.toBeNull();
			expect(await bankTransactionRepository.countBy({bankAccountId: synced.id})).toBe(4);
			const dropStatement = (amount: string, bookingDate: string) =>
				owner.agent
					.post('/bank-imports')
					.set('Origin', 'http://localhost:5173')
					.attach(
						'files',
						Buffer.from(
							camt053([
								{iban, entries: [{amount, indicator: 'DBIT', bookingDate, info: 'Example Shop'}]},
							]),
						),
						'statement.xml',
					)
					.expect(201);
			const earlier = (await dropStatement('3.00', '2026-08-20')).body as {id: string};
			const dollars = await owner.agent
				.post('/bank-imports')
				.set('Origin', 'http://localhost:5173')
				.attach(
					'files',
					Buffer.from(
						camt053([
							{
								iban: 'GB82WEST12345698765432',
								currency: 'USD',
								servicerBic: 'ABNANL2A',
								entries: [
									{
										amount: '23.00',
										indicator: 'CRDT',
										bookingDate: '2026-08-25',
										info: 'Exchanged to USD',
									},
								],
							},
						]),
					),
					'dollars.xml',
				)
				.expect(201);
			const [dollarAccount] = (dollars.body as {accounts: Array<{id: string}>}).accounts;
			const exchangeRows = async () =>
				Promise.all([
					bankTransactionRepository.findOneByOrFail({
						bankAccountId: synced.id,
						providerTransactionId: exchangeDebit.providerTransactionId,
					}),
					bankTransactionRepository.findOneByOrFail({bankAccountId: dollarAccount.id}),
				]);
			const exchangeLabels = async () =>
				(await exchangeRows()).map(({financialEventType, currencyExchangeCounterpartId}) => ({
					financialEventType,
					currencyExchangeCounterpartId,
				}));
			const unpaired = {financialEventType: null, currencyExchangeCounterpartId: null};
			const paired = async () => {
				const [debit, credit] = await exchangeRows();
				const exchange = BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE;
				return [
					{financialEventType: exchange, currencyExchangeCounterpartId: credit.id},
					{financialEventType: exchange, currencyExchangeCounterpartId: debit.id},
				];
			};
			expect(await exchangeLabels()).toEqual([unpaired, unpaired]);
			await bankAccountRepository.update(dollarAccount.id, {bankIdentity: nameBankIdentity('ABN AMRO')});
			deleteSession.mockClear();

			await owner.agent.delete(`/bank-connections/${connection.id}`).send({keepAccounts: true}).expect(204);

			expect(deleteSession).toHaveBeenCalledWith('provider-session-kept-first', expect.any(AbortSignal));
			expect(await bankConnectionRepository.findOneBy({id: connection.id})).toBeNull();
			const kept = await bankAccountRepository.findOneOrFail({
				where: {id: synced.id},
				relations: {bankConnection: true},
			});
			expect(kept).toMatchObject({
				bankConnection: {provider: 'file'},
				bankIdentity: 'name:abn amro',
				currentBalanceAmount: synced.currentBalanceAmount,
			});
			expect(await exchangeLabels()).toEqual(await paired());
			const keptRows = await bankTransactionRepository.findBy({bankAccountId: synced.id});
			expect(keptRows.map(({providerTransactionId}) => providerTransactionId).sort()).toEqual(
				[
					booked.providerTransactionId,
					other.providerTransactionId,
					pending.providerTransactionId,
					exchangeDebit.providerTransactionId,
					null,
				].sort(),
			);
			expect(keptRows.find(({id}) => id === bookedRow.id)).toMatchObject({
				category: 'GROCERIES',
				categorySource: 'MANUAL',
			});
			expect(await bankAccountBalanceRepository.countBy({bankAccountId: synced.id})).toBe(0);
			const listed = (await owner.agent.get('/bank-connections').expect(200)).body as Array<{
				provider: string;
				bankAccounts: Array<{id: string; currentBalanceAmount: string | null; balanceSource: string | null}>;
			}>;
			expect(listed).toEqual([
				expect.objectContaining({
					provider: 'file',
					bankAccounts: expect.arrayContaining([
						expect.objectContaining({
							id: synced.id,
							currentBalanceAmount: synced.currentBalanceAmount,
							balanceSource: 'stated',
						}),
						expect.objectContaining({id: dollarAccount.id}),
					]),
				}),
			]);

			const listedImports = (await owner.agent.get('/bank-imports').expect(200)).body as {
				imports: Array<{id: string}>;
			};
			expect(listedImports.imports.map(({id}) => id)).toContain(earlier.id);
			await owner.agent.delete(`/bank-imports/${earlier.id}`).set('Origin', 'http://localhost:5173').expect(204);
			expect(await bankTransactionRepository.countBy({bankAccountId: synced.id, importId: earlier.id})).toBe(0);
			expect(await bankAccountRepository.findOneByOrFail({id: synced.id})).toMatchObject({
				bankIdentity: 'name:abn amro',
			});

			const dropped = await dropStatement('7.00', '2026-09-01');
			const keptBalanceDay = (await bankAccountRepository.findOneByOrFail({id: synced.id}))
				.balanceUpdatedAt!.toISOString()
				.slice(0, 10);
			expect((dropped.body as {accounts: Array<{id: string}>}).accounts.map(({id}) => id)).toEqual([synced.id]);
			const importedRow = await bankTransactionRepository.findOneByOrFail({
				bankAccountId: synced.id,
				importId: (dropped.body as {id: string}).id,
			});
			expect(await exchangeLabels()).toEqual(await paired());
			const dollarBalanceDay = new Date('2026-09-01T00:00:00.000Z');
			await bankAccountRepository.update(dollarAccount.id, {balanceUpdatedAt: dollarBalanceDay});

			let releaseSync = () => {};
			const syncReleased = new Promise<void>((resolve) => (releaseSync = resolve));
			getAccountTransactions.mockImplementation(async () => {
				await syncReleased;
				return fetchedTransactions([booked, other, later, exchangeDebit]);
			});
			try {
				const secondState = await authorize(owner.agent);
				createSession.mockResolvedValueOnce({
					sessionId: 'provider-session-kept-again',
					consentValidUntil: `${addDays(dateInAppTimeZone(new Date()), 180)}T00:00:00.000Z`,
					aspsp: {name: 'ABN AMRO', country: 'NL'},
					accounts: [{uid: 'provider-account-kept-again', currency: 'EUR', ...reconnectedAccount}],
				});
				await callback({state: secondState, code: 'kept-again-code'}, 'connected');
				expect(await exchangeLabels()).toEqual([unpaired, unpaired]);
				const {balanceUpdatedAt} = await bankAccountRepository.findOneByOrFail({id: synced.id});
				expect(dateInTimeZone(balanceUpdatedAt!, timeZone)).toBe(keptBalanceDay);
				expect(await bankAccountRepository.findOneByOrFail({id: dollarAccount.id})).toMatchObject({
					balanceUpdatedAt: dollarBalanceDay,
				});
			} finally {
				releaseSync();
			}
			const [reconnected] = await bankConnectionRepository.findBy({
				account: {id: owner.id},
				provider: 'enable-banking',
				status: 'AUTHORIZED',
			});
			await waitFor(
				() => bankSyncRunRepository.findOneBy({bankConnection: {id: reconnected.id}, status: 'SUCCEEDED'}),
				(run) => run !== null,
			);
			expect(await bankAccountRepository.countBy({bankConnection: {accountId: owner.id}})).toBe(2);
			expect(
				await bankAccountRepository.findOneOrFail({where: {id: synced.id}, relations: {bankConnection: true}}),
			).toMatchObject({
				bankConnection: {id: reconnected.id},
				bankIdentity: 'name:abn amro',
				iban,
			});
			const resynced = await bankTransactionRepository.findBy({bankAccountId: synced.id});
			expect(resynced.map(({providerTransactionId}) => providerTransactionId).sort()).toEqual(
				[
					booked.providerTransactionId,
					other.providerTransactionId,
					later.providerTransactionId,
					exchangeDebit.providerTransactionId,
					null,
				].sort(),
			);
			expect(resynced.map(({id}) => id)).toContain(importedRow.id);
			expect(resynced.find(({id}) => id === bookedRow.id)).toMatchObject({categorySource: 'MANUAL'});
			getAccountTransactions.mockReset();
			await bankConnectionRepository
				.createQueryBuilder()
				.delete()
				.where('accountId = :accountId', {accountId: owner.id})
				.execute();
		},
		30_000,
	);

	it('removes the connection when the provider refuses to close its consent, and a later sweep closes it', async () => {
		const {connection, bankAccount} = await createAuthorizedConnection('delete-provider-failure');
		const transport = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
			const parsed = new URL(String(url));
			if (parsed.origin !== 'https://provider.example.test' || init?.method !== 'DELETE')
				throw new Error('Unexpected provider request');
			return new Response(JSON.stringify({error: 'INTERNAL_ERROR', message: 'Example provider failure'}), {
				status: 503,
			});
		});
		deleteSession.mockImplementation(async (...args) => {
			if (args[0] === 'delete-provider-failure')
				await EnableBankingClient.prototype.deleteSession.call(enableBankingClient, ...args);
		});
		const warn = jest.spyOn(Logger.prototype, 'warn');

		try {
			await verifiedAgent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204);

			expect(transport).toHaveBeenCalledTimes(1);
			expect(String(transport.mock.calls[0][0])).toBe(
				'https://provider.example.test/sessions/delete-provider-failure',
			);
			expect(await bankConnectionRepository.findOneBy({id: connection.id})).toBeNull();
			expect(await bankAccountRepository.findOneBy({id: bankAccount.id})).toBeNull();
			const logged = warn.mock.calls.map(([message]) => String(message));
			expect(logged).toContain('Bank consent revocation failed: provider_refused (HTTP 503)');
			expect(logged.join('\n')).not.toMatch(/delete-provider-failure|Example provider failure/);
			expect(await pendingProviderDeletes(app, 'delete-provider-failure')).toEqual([
				expect.objectContaining({provider: 'enable-banking', kind: 'session', tries: 0, givenUpAt: null}),
			]);
		} finally {
			deleteSession.mockResolvedValue(undefined);
			transport.mockRestore();
			warn.mockRestore();
			await bankConnectionRepository.delete(connection.id);
		}

		deleteSession.mockClear();
		await sweepPendingProviderDeletes(app);

		expect(deleteSession).toHaveBeenCalledWith('delete-provider-failure', expect.any(AbortSignal));
		expect(await pendingProviderDeletes(app, 'delete-provider-failure')).toEqual([]);
	});

	it('removes the pending authorization state with an incomplete connection', async () => {
		const state = await authorize();

		const pendingConnection = await bankConnectionRepository.findOne({
			where: {account: {id: account.id}, status: 'PENDING_AUTHORIZATION'},
			order: {createdAt: 'DESC'},
		});
		if (!pendingConnection) throw new Error('Pending connection was not persisted.');
		const stateKey = `banking:authorization:${state}`;

		try {
			expect(await redis.exists(stateKey)).toBe(1);
			await verifiedAgent.delete(`/bank-connections/${pendingConnection.id}`).expect(204);
			expect(await redis.exists(stateKey)).toBe(0);
			expect(await bankConnectionRepository.findOneBy({id: pendingConnection.id})).toBeNull();
		} finally {
			await bankConnectionRepository.delete(pendingConnection.id);
			await redis.del(stateKey);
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

	async function authorize(agent: TestAgent = verifiedAgent): Promise<string> {
		await agent.post('/bank-connections/authorize').send({aspspName: 'ABN AMRO', aspspCountry: 'NL'}).expect(201);
		const state = startAuthorization.mock.calls.at(-1)?.[0].state;
		if (!state) throw new Error('Authorization state was not created.');
		return state;
	}

	function callback(query: Record<string, string | undefined>, result: BankConnectionCallbackResult) {
		return request(httpServer)
			.get('/bank-connections/callback')
			.query(query)
			.expect(302)
			.expect('Location', `http://localhost:5173/accounts?result=${result}`);
	}

	function createIncompleteConnection(status: BankConnectionStatus) {
		return fixtures.createConnection(account, {status, consentValidUntil: null});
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
