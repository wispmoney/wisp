import {jest} from '@jest/globals';
import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication} from '@nestjs/common';
import {Queue} from 'bullmq';
import Redis from 'ioredis';
import {Server} from 'node:net';
import request from 'supertest';
import {DataSource, EntityManager, IsNull} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {BANK_DISCONNECT_QUEUE} from '@core/queue/queue.constants';
import {REDIS} from '@core/redis/redis.constants';
import {ACCOUNT_DELETED_EMAIL_SUBJECT, ACCOUNT_DELETED_MESSAGE} from '@modules/account/account-deletion.service';
import {Account} from '@modules/account/account.entity';
import {INVALID_PASSWORD, PASSWORD_RESET_INVALID_TOKEN} from '@modules/auth/api/constants/api-messages.constants';
import {BankAccountBalance} from '@modules/banking/bank-account-balance.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankingSyncOwnershipLostError} from '@modules/banking/errors/banking-sync-ownership-lost.error';
import {PendingProviderDelete} from '@modules/banking/pending-provider-delete.entity';
import {AccountHistoryWriterService} from '@modules/banking/services/account-history-writer.service';
import {BankingAuthorizationStateService} from '@modules/banking/services/banking-authorization-state.service';
import {CONSENT_REVOCATION_TIMEOUT_MS} from '@modules/banking/services/banking-consent-revocation.service';
import {BankingEncryptionService} from '@modules/banking/services/banking-encryption.service';
import {BankingSyncService} from '@modules/banking/services/banking-sync.service';
import {DerivedDataRefreshService} from '@modules/banking/services/derived-data-refresh.service';
import {EnableBankingClient, EnableBankingClientError} from '@modules/banking/services/enable-banking.client';
import {
	BANK_DISCONNECT_ATTEMPTS,
	BANK_DISCONNECT_FAILED_SUBJECT,
	PendingProviderDeleteService,
} from '@modules/banking/services/pending-provider-delete.service';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {seedBankingData} from '../../../scripts/seed-data/seed-banking-data';
import {VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD} from '../../../scripts/seed-data/seed.constants';
import {OPERATOR_ALERT_E2E_EMAIL, enableOperatorAlertsE2e, getApp, loginAgent, webOrigin} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {fetchedTransactions, pendingProviderDeletes, sweepPendingProviderDeletes} from '../../utils/banking-utils';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {lockWaits, waitFor} from '../../utils/wait-utils';

enableOperatorAlertsE2e();

describe('AccountController - DELETE /accounts/me', () => {
	let app: INestApplication;
	let httpServer: Server;
	let mailpitApiUrl: string;
	let dataSource: DataSource;
	let connectionRepository: ReturnType<DataSource['getRepository']>;
	let bankAccountRepository: ReturnType<DataSource['getRepository']>;
	let balanceRepository: ReturnType<DataSource['getRepository']>;
	let transactionRepository: ReturnType<DataSource['getRepository']>;
	let redis: Redis;
	let fixtures: BankingFixtures;
	let encryption: BankingEncryptionService;
	let enableBankingClient: EnableBankingClient;
	let deleteSession: jest.SpiedFunction<EnableBankingClient['deleteSession']>;

	beforeAll(async () => {
		app = getApp();
		httpServer = app.getHttpServer();
		mailpitApiUrl = MAILPIT_API_URL;
		dataSource = app.get(DataSource);
		connectionRepository = dataSource.getRepository(BankConnection);
		bankAccountRepository = dataSource.getRepository(BankAccount);
		balanceRepository = dataSource.getRepository(BankAccountBalance);
		transactionRepository = dataSource.getRepository(BankTransaction);
		redis = app.get<Redis>(REDIS);
		fixtures = new BankingFixtures(app);
		encryption = app.get(BankingEncryptionService);
		enableBankingClient = app.get(EnableBankingClient);
		deleteSession = jest.spyOn(enableBankingClient, 'deleteSession');
	});

	beforeEach(async () => {
		await EmailUtils.clearEmails(mailpitApiUrl);
		deleteSession.mockReset();
		deleteSession.mockResolvedValue(undefined);
	});

	afterAll(() => {
		jest.restoreAllMocks();
	});

	async function countOwnedAccounts(repository: ReturnType<DataSource['getRepository']>, accountId: string) {
		return repository.count({where: {account: {id: accountId}}});
	}

	it('deletes a verified account with password confirmation, revokes its bank consents and cascades all bank data', async () => {
		const {
			id: accountId,
			credentials: {email, password},
			agent,
		} = await createVerifiedAccount(httpServer, mailpitApiUrl);

		const {body: pat} = await agent
			.post('/personal-access-tokens')
			.set('Origin', 'http://localhost:5173')
			.send({name: 'Example deletion client', password})
			.expect(201);
		await seedBankingData(app, {accountEmail: email});
		await connectionRepository.update(
			{accountId},
			{providerSessionId: encryption.encrypt('account-delete-session-one')},
		);
		await fixtures.createConnection(
			{id: accountId},
			{aspspName: 'Example Bank', providerSessionId: encryption.encrypt('account-delete-session-two')},
		);
		await fixtures.createConnection({id: accountId}, {status: 'PENDING_AUTHORIZATION', providerSessionId: null});
		expect(await countOwnedAccounts(connectionRepository, accountId)).toBe(3);
		expect(
			await dataSource.query('SELECT 1 FROM bank_history_changes WHERE "accountId" = $1', [accountId]),
		).not.toEqual([]);
		// What file import keeps about the banks the owner picked and asked for.
		await dataSource.query(
			`INSERT INTO "bank_import_layout_misses" ("accountId", "bankId", "outcome") VALUES ($1, 'ing-nl', 'mapper')`,
			[accountId],
		);
		await dataSource.query(
			`INSERT INTO "bank_requests" ("accountId", "bankName", "country", "fileTypes") VALUES ($1, 'Example Bank', 'DE', '["csv"]')`,
			[accountId],
		);
		const connectionsAtRevocation: number[] = [];
		let sessionTwoFailures = 0;
		deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId === 'account-delete-session-two' && sessionTwoFailures > 0) return;
			connectionsAtRevocation.push(await countOwnedAccounts(connectionRepository, accountId));
			// One failing provider call must not stop the account's deletion; the disconnect is tried again later.
			if (sessionId === 'account-delete-session-two') {
				sessionTwoFailures++;
				throw new EnableBankingClientError('provider_request_failed', 500);
			}
		});

		// A second session of the same account must die with the account too.
		const secondSessionAgent = await loginAgent(httpServer, email, password);
		await secondSessionAgent.get('/accounts/me').expect(200);

		// Pending bank authorization states are cleaned up per account, not globally.
		const authorizationStates = app.get(BankingAuthorizationStateService);
		const ownedState = await authorizationStates.create({
			accountId,
			connectionId: 'e2e-connection',
			aspspName: 'ABN AMRO',
			aspspCountry: 'NL',
			replacesConnectionId: null,
		});
		const otherState = await authorizationStates.create({
			accountId: 'someone-else',
			connectionId: 'e2e-connection-2',
			aspspName: 'Rabobank',
			aspspCountry: 'NL',
			replacesConnectionId: null,
		});
		const ownedStateKey = `banking:authorization:${ownedState}`;
		const otherStateKey = `banking:authorization:${otherState}`;

		// A pending email change and a password reset link are cancelled with the account.
		await agent
			.post('/auth/change-email/request')
			.set('Origin', new URL(app.get(ConfigurationService).get('WEB_BASE_URL')).origin)
			.send({newEmail: `pending-${accountId}@example.test`, currentPassword: password})
			.expect(200);
		const emailChangeKey = `${app.get(ConfigurationService).get('EMAIL_VERIFICATION_REDIS_KEY')}:change:${accountId}`;
		expect(await redis.get(emailChangeKey)).not.toBeNull();
		await request(httpServer)
			.post('/auth/reset-password/request')
			.set('Origin', webOrigin())
			.send({email})
			.expect(200);
		const resetEmail = await EmailUtils.findEmailByRecipient(email, mailpitApiUrl, 'Reset your Wisp password');
		const resetToken = EmailUtils.extractToken(resetEmail?.Text);

		const wrongPasswordResponse = await agent.delete('/accounts/me').send({password: 'wrong-password'}).expect(401);
		expect(wrongPasswordResponse.body.message).toBe(INVALID_PASSWORD);
		expect(await countOwnedAccounts(connectionRepository, accountId)).toBe(3);
		expect(deleteSession).not.toHaveBeenCalled();
		expect(await redis.get(ownedStateKey)).not.toBeNull();

		// The old bank disconnect queue is closed, so a write to it fails.
		await app.get<Queue>(getQueueToken(BANK_DISCONNECT_QUEUE)).close();
		const deleteResponse = await agent.delete('/accounts/me').send({password}).expect(200);
		expect(deleteResponse.body.message).toEqual(ACCOUNT_DELETED_MESSAGE);
		expect(connectionsAtRevocation).toEqual([3, 3]);
		expect(deleteSession.mock.calls.map(([sessionId]) => sessionId).sort()).toEqual([
			'account-delete-session-one',
			'account-delete-session-two',
		]);
		expect(await pendingProviderDeletes(app, 'account-delete-session-one')).toEqual([]);
		expect(await pendingProviderDeletes(app, 'account-delete-session-two')).toEqual([
			expect.objectContaining({provider: 'enable-banking', kind: 'session', tries: 0, givenUpAt: null}),
		]);
		await sweepPendingProviderDeletes(app);
		expect(deleteSession.mock.calls.map(([sessionId]) => sessionId).sort()).toEqual([
			'account-delete-session-one',
			'account-delete-session-two',
			'account-delete-session-two',
		]);
		expect(await pendingProviderDeletes(app, 'account-delete-session-two')).toEqual([]);
		expect(
			await dataSource.query('SELECT id FROM personal_access_tokens WHERE "accountId" = $1', [accountId]),
		).toEqual([]);
		await request(httpServer).get('/bank-transactions').auth(pat.token, {type: 'bearer'}).expect(401);
		const sessionKey = app.get(ConfigurationService).get('SESSION_REDIS_KEY');
		expect(await redis.exists(`${sessionKey}-generation:${accountId}`)).toBe(0);

		// FK cascades must have removed every bank-owned row.
		expect(await countOwnedAccounts(connectionRepository, accountId)).toBe(0);
		expect(await bankAccountRepository.count({where: {bankConnection: {account: {id: accountId}}}})).toBe(0);
		expect(
			await balanceRepository.count({where: {bankAccount: {bankConnection: {account: {id: accountId}}}}}),
		).toBe(0);
		expect(
			await transactionRepository.count({where: {bankAccount: {bankConnection: {account: {id: accountId}}}}}),
		).toBe(0);
		expect(
			await dataSource.query('SELECT 1 FROM bank_history_changes WHERE "accountId" = $1', [accountId]),
		).toEqual([]);
		for (const table of ['bank_import_layout_misses', 'bank_requests'])
			expect(await dataSource.query(`SELECT 1 FROM "${table}" WHERE "accountId" = $1`, [accountId])).toEqual([]);

		expect(await redis.get(ownedStateKey)).toBeNull();
		expect(await redis.get(otherStateKey)).not.toBeNull();
		await redis.del(otherStateKey);
		expect(await redis.get(emailChangeKey)).toBeNull();
		const resetResponse = await request(httpServer)
			.post('/auth/reset-password/verify')
			.set('Origin', webOrigin())
			.send({token: resetToken, newPassword: `${password}-new`})
			.expect(400);
		expect(resetResponse.body.message).toBe(PASSWORD_RESET_INVALID_TOKEN);

		await agent.get('/accounts/me').expect(401);
		await secondSessionAgent.get('/accounts/me').expect(401);

		await request(httpServer).post('/auth/login').set('Origin', webOrigin()).send({email, password}).expect(401);

		const farewellEmail = await EmailUtils.findEmailByRecipient(
			email,
			mailpitApiUrl,
			ACCOUNT_DELETED_EMAIL_SUBJECT,
		);
		expect(farewellEmail?.Subject).toEqual(ACCOUNT_DELETED_EMAIL_SUBJECT);
		expect(await EmailUtils.findEmailsByRecipient(OPERATOR_ALERT_E2E_EMAIL, mailpitApiUrl)).toEqual([]);
	}, 30_000);

	it('keeps retrying a bank disconnect the provider refuses, then gives it up, keeps it and tells the operator once', async () => {
		const {
			id: accountId,
			credentials: {password},
			agent,
		} = await createVerifiedAccount(httpServer, mailpitApiUrl);
		await fixtures.createConnection(
			{id: accountId},
			{providerSessionId: encryption.encrypt('account-delete-lasting-failure')},
		);
		deleteSession.mockRejectedValue(new EnableBankingClientError('ASPSP_ERROR', 503));

		await agent.delete('/accounts/me').send({password}).expect(200);

		const closes = () =>
			deleteSession.mock.calls.filter(([sessionId]) => sessionId === 'account-delete-lasting-failure');
		await sweepPendingProviderDeletes(app, 86_400_000);
		expect(closes()).toHaveLength(2);
		// Two seconds on, the retry's wait (the call's time limit plus the delay) has not passed.
		await sweepPendingProviderDeletes(app, 86_400_000 + 2_000);
		expect(closes()).toHaveLength(2);
		// One sweep a day is past every doubled wait; the sweep after the last retry finds nothing due.
		for (let day = 2; day <= BANK_DISCONNECT_ATTEMPTS + 1; day++) {
			const sweptAt = await sweepPendingProviderDeletes(app, day * 86_400_000);
			if (day !== BANK_DISCONNECT_ATTEMPTS - 1) continue;
			// After retry 11 the wait is the call's time limit plus the delay (1 ms in tests) times 2^10.
			const [row] = await dataSource
				.getRepository(PendingProviderDelete)
				.find({where: {tries: BANK_DISCONNECT_ATTEMPTS - 1, givenUpAt: IsNull()}});
			const wait = row.nextTryAt.getTime() - sweptAt.getTime();
			expect(wait).toBeGreaterThanOrEqual(CONSENT_REVOCATION_TIMEOUT_MS + 1_024);
			expect(wait).toBeLessThan(CONSENT_REVOCATION_TIMEOUT_MS + 1_024 + 5_000);
		}

		expect(closes()).toHaveLength(1 + BANK_DISCONNECT_ATTEMPTS);
		expect(await pendingProviderDeletes(app, 'account-delete-lasting-failure')).toEqual([
			expect.objectContaining({tries: BANK_DISCONNECT_ATTEMPTS, givenUpAt: expect.any(Date)}),
		]);
		const alert = await waitFor(
			() =>
				EmailUtils.findEmailByRecipient(
					OPERATOR_ALERT_E2E_EMAIL,
					mailpitApiUrl,
					BANK_DISCONNECT_FAILED_SUBJECT,
				),
			(email) => email !== undefined && email !== null,
			20_000,
		);
		expect(alert?.Text).toContain('pending_provider_deletes');
		expect(alert?.Text).not.toContain('account-delete-lasting-failure');
		const alerts = await EmailUtils.findEmailsByRecipient(OPERATOR_ALERT_E2E_EMAIL, mailpitApiUrl);
		expect(alerts.filter(({Subject}) => Subject === BANK_DISCONNECT_FAILED_SUBJECT)).toHaveLength(1);
	}, 30_000);

	it('closes a bank session saved while the deletion closed the others', async () => {
		const {
			id: accountId,
			credentials: {password},
			agent,
		} = await createVerifiedAccount(httpServer, mailpitApiUrl);
		await fixtures.createConnection(
			{id: accountId},
			{providerSessionId: encryption.encrypt('account-delete-closed-first')},
		);
		// A bank callback locks the owner's account row and saves a new session while the provider answers the
		// deletion's close; it commits only once the deletion waits on that lock.
		const callback = dataSource.createQueryRunner();
		deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId !== 'account-delete-closed-first') return;
			await callback.connect();
			await callback.startTransaction();
			await callback.query('SELECT "id" FROM "accounts" WHERE "id" = $1 FOR UPDATE', [accountId]);
			const connections = callback.manager.getRepository(BankConnection);
			await connections.save(
				connections.create({
					account: {id: accountId},
					provider: 'enable-banking',
					aspspName: 'Example Bank',
					aspspCountry: 'NL',
					status: 'AUTHORIZED',
					consentValidUntil: new Date('2030-01-01T00:00:00.000Z'),
					providerSessionId: encryption.encrypt('account-delete-saved-meanwhile'),
				}),
			);
		});

		try {
			const deletion = agent
				.delete('/accounts/me')
				.send({password})
				.then((response) => response.status);
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting === 1,
			);
			await callback.commitTransaction();
			expect(await deletion).toBe(200);
		} finally {
			if (callback.isTransactionActive) await callback.rollbackTransaction();
			await callback.release();
		}

		expect(await connectionRepository.countBy({accountId})).toBe(0);
		await waitFor(
			() => pendingProviderDeletes(app, 'account-delete-saved-meanwhile'),
			(rows) => rows.length === 0,
		);
		expect(deleteSession.mock.calls.map(([sessionId]) => sessionId)).toEqual([
			'account-delete-closed-first',
			'account-delete-saved-meanwhile',
		]);
		expect(await pendingProviderDeletes(app, 'account-delete-closed-first')).toEqual([]);
	});

	it('gives up a row whose last retry never stored its outcome, without trying it again', async () => {
		await dataSource.getRepository(PendingProviderDelete).insert({
			provider: 'enable-banking',
			kind: 'session',
			reference: encryption.encrypt('account-delete-last-outcome-lost'),
			tries: BANK_DISCONNECT_ATTEMPTS,
			nextTryAt: new Date(Date.now() - 1_000),
		});

		await sweepPendingProviderDeletes(app);

		expect(deleteSession).not.toHaveBeenCalledWith('account-delete-last-outcome-lost', expect.anything());
		expect(await pendingProviderDeletes(app, 'account-delete-last-outcome-lost')).toEqual([
			expect.objectContaining({tries: BANK_DISCONNECT_ATTEMPTS, givenUpAt: expect.any(Date)}),
		]);
	});

	it('retries a due row once when two sweeps overlap', async () => {
		await dataSource.getRepository(PendingProviderDelete).insert({
			provider: 'enable-banking',
			kind: 'session',
			reference: encryption.encrypt('account-delete-overlapping-sweeps'),
			nextTryAt: new Date(Date.now() - 1_000),
		});
		deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId !== 'account-delete-overlapping-sweeps') return;
			await new Promise((resolve) => setTimeout(resolve, 200));
			throw new EnableBankingClientError('ASPSP_ERROR', 503);
		});
		const sweeps = app.get(PendingProviderDeleteService);

		await Promise.all([sweeps.sweep(), sweeps.sweep()]);

		expect(
			deleteSession.mock.calls.filter(([sessionId]) => sessionId === 'account-delete-overlapping-sweeps'),
		).toHaveLength(1);
		const rows = await pendingProviderDeletes(app, 'account-delete-overlapping-sweeps');
		expect(rows).toEqual([expect.objectContaining({tries: 1, givenUpAt: null})]);
		await dataSource.getRepository(PendingProviderDelete).delete(rows[0].id);
	});

	it('passes over a due row another sweep holds', async () => {
		const {identifiers} = await dataSource.getRepository(PendingProviderDelete).insert({
			provider: 'enable-banking',
			kind: 'session',
			reference: encryption.encrypt('account-delete-held-row'),
			nextTryAt: new Date(Date.now() - 1_000),
		});
		const otherSweep = dataSource.createQueryRunner();
		await otherSweep.connect();
		try {
			await otherSweep.startTransaction();
			await otherSweep.query('SELECT "id" FROM "pending_provider_deletes" WHERE "id" = $1 FOR UPDATE', [
				identifiers[0].id,
			]);

			const outcome = await Promise.race([
				app
					.get(PendingProviderDeleteService)
					.sweep()
					.then(() => 'finished'),
				new Promise((resolve) => setTimeout(() => resolve('waiting on the lock'), 3_000)),
			]);

			expect(outcome).toBe('finished');
			expect(deleteSession.mock.calls.filter(([sessionId]) => sessionId === 'account-delete-held-row')).toEqual(
				[],
			);
		} finally {
			await otherSweep.rollbackTransaction();
			await otherSweep.release();
			await dataSource.getRepository(PendingProviderDelete).delete(identifiers[0].id);
		}
	});

	it('deletes the account while a bank sync is running, and the sync writes nothing back', async () => {
		const {
			id: accountId,
			credentials: {password},
			agent,
		} = await createVerifiedAccount(httpServer, mailpitApiUrl);
		const connection = await fixtures.createConnection(
			{id: accountId},
			{providerSessionId: encryption.encrypt('account-delete-sync-session'), nextSyncAt: new Date(0)},
		);
		const bankAccount = await fixtures.createBankAccount(connection, {providerAccountId: 'account-delete-sync'});
		let fetchStarted!: () => void;
		const started = new Promise<void>((resolve) => (fetchStarted = resolve));
		let releaseFetch!: () => void;
		const released = new Promise<void>((resolve) => (releaseFetch = resolve));
		const syncSpies = [
			jest
				.spyOn(enableBankingClient, 'getSessionAccounts')
				.mockResolvedValue({status: 'AUTHORIZED', accountIds: ['account-delete-sync']}),
			jest.spyOn(enableBankingClient, 'getAccountBalances').mockResolvedValue([]),
			jest.spyOn(enableBankingClient, 'getAccountTransactions').mockImplementation(async () => {
				fetchStarted();
				await released;
				return fetchedTransactions([
					{amount: '10.00', currency: 'EUR', creditDebitIndicator: 'DBIT', bookingDate: '2026-08-20'},
				]);
			}),
		];

		try {
			const sync = app.get(BankingSyncService).synchronizeAutomatically(connection.id);
			const syncOutcome = sync.then(
				() => 'finished',
				(error: unknown) => error,
			);
			await started;
			expect(await redis.exists(`banking:sync:${connection.id}`)).toBe(1);

			// Deletion does not wait for the sync's lease.
			await agent.delete('/accounts/me').send({password}).expect(200);
			expect(deleteSession).toHaveBeenCalledWith('account-delete-sync-session', expect.any(AbortSignal));
			releaseFetch();

			expect(await syncOutcome).toMatchObject({status: 409});
			expect(await connectionRepository.countBy({id: connection.id})).toBe(0);
			expect(await bankAccountRepository.countBy({id: bankAccount.id})).toBe(0);
			expect(await transactionRepository.countBy({bankAccountId: bankAccount.id})).toBe(0);
			expect(await redis.exists(`banking:sync:${connection.id}`)).toBe(0);
		} finally {
			releaseFetch();
			for (const spy of syncSpies) spy.mockRestore();
		}
	}, 30_000);

	it('holds the account deletion until a sync write that started first commits, then deletes what it wrote', async () => {
		const {
			id: accountId,
			credentials: {password},
			agent,
		} = await createVerifiedAccount(httpServer, mailpitApiUrl);
		const connection = await fixtures.createConnection(
			{id: accountId},
			{providerSessionId: encryption.encrypt('account-delete-write-session'), nextSyncAt: new Date(0)},
		);
		// Inactive until the provider lists it again: the write updates the account before it records the fetch.
		const bankAccount = await fixtures.createBankAccount(connection, {
			providerAccountId: 'account-delete-write',
			isActive: false,
		});
		const writer = app.get(AccountHistoryWriterService);
		const recordBankFetch = writer.recordBankFetch.bind(writer);
		let fetchReached!: () => void;
		const reachedFetch = new Promise<void>((resolve) => (fetchReached = resolve));
		let releaseWrite!: () => void;
		const released = new Promise<void>((resolve) => (releaseWrite = resolve));
		const refresh = jest.spyOn(app.get(DerivedDataRefreshService), 'refresh');
		const syncSpies = [
			refresh,
			jest
				.spyOn(enableBankingClient, 'getSessionAccounts')
				.mockResolvedValue({status: 'AUTHORIZED', accountIds: ['account-delete-write']}),
			jest.spyOn(enableBankingClient, 'getAccountBalances').mockResolvedValue([]),
			jest
				.spyOn(enableBankingClient, 'getAccountTransactions')
				.mockResolvedValue(
					fetchedTransactions([
						{amount: '10.00', currency: 'EUR', creditDebitIndicator: 'DBIT', bookingDate: '2026-08-20'},
					]),
				),
			jest.spyOn(writer, 'recordBankFetch').mockImplementation(async (write, fetch) => {
				fetchReached();
				await released;
				return recordBankFetch(write, fetch);
			}),
		];

		try {
			const sync = app.get(BankingSyncService).synchronizeAutomatically(connection.id);
			const syncOutcome = sync.then(
				() => 'finished',
				(error: unknown) => error,
			);
			await Promise.race([reachedFetch, syncOutcome]);
			const deletion = agent
				.delete('/accounts/me')
				.send({password})
				.then((response) => response);
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting > 0,
			);
			releaseWrite();

			expect(await syncOutcome).toBeInstanceOf(BankingSyncOwnershipLostError);
			expect((await deletion).status).toBe(200);
			// The sync's write committed before the deletion went on.
			expect(
				refresh.mock.calls.filter(([ownerId]) => ownerId === accountId).map(([, change]) => change.kind),
			).toEqual(['sync-write']);
			expect(await connectionRepository.countBy({id: connection.id})).toBe(0);
			expect(await bankAccountRepository.countBy({id: bankAccount.id})).toBe(0);
			expect(await transactionRepository.countBy({bankAccountId: bankAccount.id})).toBe(0);
		} finally {
			releaseWrite();
			for (const spy of syncSpies) spy.mockRestore();
		}
	}, 30_000);

	it('makes a sync write wait for an account deletion still in progress, then refuses it as no longer the run owner', async () => {
		const {
			id: accountId,
			credentials: {password},
			agent,
		} = await createVerifiedAccount(httpServer, mailpitApiUrl);
		const connection = await fixtures.createConnection(
			{id: accountId},
			{providerSessionId: encryption.encrypt('account-delete-first-session'), nextSyncAt: new Date(0)},
		);
		const bankAccount = await fixtures.createBankAccount(connection, {providerAccountId: 'account-delete-first'});
		let fetchStarted!: () => void;
		const started = new Promise<void>((resolve) => (fetchStarted = resolve));
		let releaseFetch!: () => void;
		const fetchReleased = new Promise<void>((resolve) => (releaseFetch = resolve));
		let accountDeleted!: () => void;
		const deleted = new Promise<void>((resolve) => (accountDeleted = resolve));
		let releaseDeletion!: () => void;
		const deletionReleased = new Promise<void>((resolve) => (releaseDeletion = resolve));
		const deleteRows = EntityManager.prototype.delete;
		const spies = [
			jest
				.spyOn(enableBankingClient, 'getSessionAccounts')
				.mockResolvedValue({status: 'AUTHORIZED', accountIds: ['account-delete-first']}),
			jest.spyOn(enableBankingClient, 'getAccountBalances').mockResolvedValue([]),
			jest.spyOn(enableBankingClient, 'getAccountTransactions').mockImplementation(async () => {
				fetchStarted();
				await fetchReleased;
				return fetchedTransactions([
					{amount: '10.00', currency: 'EUR', creditDebitIndicator: 'DBIT', bookingDate: '2026-08-20'},
				]);
			}),
			// Holds the deletion's transaction open after its delete, before it commits.
			jest.spyOn(EntityManager.prototype, 'delete').mockImplementation(async function (
				this: EntityManager,
				...args: Parameters<EntityManager['delete']>
			) {
				const result = await deleteRows.apply(this, args);
				if (args[0] === Account) {
					accountDeleted();
					await deletionReleased;
				}
				return result;
			}),
		];

		try {
			const sync = app.get(BankingSyncService).synchronizeAutomatically(connection.id);
			const syncOutcome = sync.then(
				() => 'finished',
				(error: unknown) => error,
			);
			await Promise.race([started, syncOutcome]);
			const deletion = agent
				.delete('/accounts/me')
				.send({password})
				.then((response) => response);
			// A deletion refused before its delete ends the race here instead of leaving the sync paused.
			await Promise.race([deleted, deletion]);
			releaseFetch();
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting > 0,
			);
			releaseDeletion();

			expect((await deletion).status).toBe(200);
			expect(await syncOutcome).toBeInstanceOf(BankingSyncOwnershipLostError);
			expect(await bankAccountRepository.countBy({id: bankAccount.id})).toBe(0);
			expect(await transactionRepository.countBy({bankAccountId: bankAccount.id})).toBe(0);
		} finally {
			releaseFetch();
			releaseDeletion();
			for (const spy of spies) spy.mockRestore();
		}
	}, 30_000);

	it('returns 400 Bad Request if the password is missing', async () => {
		const agent = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);

		await agent
			.delete('/accounts/me')
			.send({})
			.expect(400)
			.expect((res) => {
				expect(res.body.message).toEqual(
					expect.arrayContaining([
						expect.stringMatching(/password must be longer than or equal to 8 characters/i),
					]),
				);
			});
	});
});
