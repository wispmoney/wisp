import {jest} from '@jest/globals';
import {INestApplication} from '@nestjs/common';
import Redis from 'ioredis';
import {Server} from 'node:net';
import request from 'supertest';
import {DataSource, EntityManager, IsNull} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {REDIS} from '@core/redis/redis.constants';
import {ACCOUNT_DELETED_EMAIL_SUBJECT, ACCOUNT_DELETED_MESSAGE} from '@modules/account/account-deletion.service';
import {accountRedisKeys} from '@modules/account/account-redis-keys';
import {Account} from '@modules/account/account.entity';
import {signupCodeKey} from '@modules/account/auth-secret-keys';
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

const KEPT_WITHOUT_ACCOUNT: Record<string, string> = {
	'ai_usage_records.accountId': 'An AI usage record stays without its account, because the money was spent.',
	'operator_changes.accountId': "The operator's change log keeps what changed and when, naming no account.",
	'operator_changes.operatorId': "The operator's change log keeps what changed and when, naming no operator.",
};

type AccountColumn = {table: string; column: string; onDelete: string};

function accountColumns(dataSource: DataSource): Promise<AccountColumn[]> {
	return dataSource.query(
		`SELECT tables.relname AS "table", columns.attname AS "column",
			CASE WHEN fk.oid IS NULL THEN 'no foreign key' WHEN fk.confdeltype = 'c' THEN 'cascade'
				WHEN fk.confdeltype = 'n' THEN 'set null' ELSE fk.confdeltype::text END AS "onDelete"
		FROM pg_attribute columns
		JOIN pg_class tables ON tables.oid = columns.attrelid
		LEFT JOIN pg_constraint fk ON fk.contype = 'f' AND fk.conrelid = tables.oid
			AND fk.conkey = ARRAY[columns.attnum] AND fk.confrelid = '"accounts"'::regclass
		WHERE tables.relkind = 'r' AND tables.relnamespace = current_schema()::regnamespace
			AND columns.attnum > 0 AND NOT columns.attisdropped
			AND (fk.oid IS NOT NULL OR columns.attname = 'accountId')
		ORDER BY 1, 2`,
	);
}

async function tablesHoldingAccount(dataSource: DataSource, columns: AccountColumn[], accountId: string) {
	const holding: string[] = [];
	for (const table of new Set(columns.map((column) => column.table))) {
		const where = columns
			.filter((column) => column.table === table)
			.map(({column}) => `"${column}" = $1`)
			.join(' OR ');
		const [{held}] = await dataSource.query(`SELECT EXISTS (SELECT 1 FROM "${table}" WHERE ${where}) AS "held"`, [
			accountId,
		]);
		if (held) holding.push(table);
	}
	return holding;
}

async function redisKeysHoldingAccount(redis: Redis, accountId: string) {
	const holding: string[] = [];
	for await (const keys of redis.scanStream({count: 250})) {
		for (const key of keys as string[]) {
			const value = (await redis.type(key)) === 'string' ? await redis.get(key) : null;
			if (key.includes(accountId) || value?.includes(accountId)) holding.push(key);
		}
	}
	return holding.sort();
}

async function insertAccountRows(
	dataSource: DataSource,
	accountId: string,
	{connectionId, importedId, syncedId}: {connectionId: string; importedId: string; syncedId: string},
) {
	const [[aiUsage], [operatorChange]] = await Promise.all([
		dataSource.query(
			`INSERT INTO "ai_usage_records" ("accountId", "kind", "model", "inputTokens", "cacheReadTokens",
				"cacheWriteTokens", "outputTokens", "searches")
			VALUES ($1, 'CATEGORIZE', 'test-model', 1, 0, 0, 1, 0) RETURNING "id"`,
			[accountId],
		),
		dataSource.query(
			`INSERT INTO "operator_changes" ("accountId", "control", "value") VALUES ($1, 'not_counted', 'set') RETURNING "id"`,
			[accountId],
		),
	]);
	const rows: Array<[string, unknown[]]> = [
		[
			`INSERT INTO "bank_account_join_undos" ("accountId", "importedBankAccountId", "syncedBankAccountId") VALUES ($1, $2, $3)`,
			[accountId, importedId, syncedId],
		],
		[
			`INSERT INTO "bank_account_kept_apart" ("accountId", "importedBankAccountId", "syncedBankAccountId") VALUES ($1, $2, $3)`,
			[accountId, importedId, syncedId],
		],
		[
			`INSERT INTO "bank_import_layout_misses" ("accountId", "bankId", "outcome") VALUES ($1, 'ing-nl', 'mapper')`,
			[accountId],
		],
		[
			`INSERT INTO "bank_import_layout_proposals" ("accountId", "fileHash", "status", "expiresAt")
			VALUES ($1, 'example-file-hash', 'proposed', now() + interval '1 day')`,
			[accountId],
		],
		[
			`INSERT INTO "bank_import_layouts" ("accountId", "layout", "bankName") VALUES ($1, '{}', 'Example Bank')`,
			[accountId],
		],
		[
			`INSERT INTO "bank_imports" ("accountId", "bankConnectionId", "fileHash", "format", "filesCount", "rowsParsed",
				"rowsAdded", "rowsAlreadyPresent", "bankAccountIds", "createdBankAccountIds")
			VALUES ($1, $2, 'example-file-hash', 'csv', 1, 0, 0, 0, '{}', '{}')`,
			[accountId, connectionId],
		],
		[
			`INSERT INTO "bank_requests" ("accountId", "bankName", "country", "fileTypes") VALUES ($1, 'Example Bank', 'DE', '["csv"]')`,
			[accountId],
		],
		[`INSERT INTO "correction_undos" ("accountId") VALUES ($1)`, [accountId]],
		[`INSERT INTO "data_exports" ("accountId") VALUES ($1)`, [accountId]],
		[`INSERT INTO "merchants" ("accountId", "key") VALUES ($1, 'DBIT:example shop')`, [accountId]],
		[`INSERT INTO "push_preferences" ("accountId") VALUES ($1)`, [accountId]],
		[
			`INSERT INTO "push_subscriptions" ("accountId", "endpoint", "p256dh", "auth", "sessionId")
			VALUES ($1, 'https://push.example.test/e2e', 'example-key', 'example-auth', 'example-session')`,
			[accountId],
		],
		[
			`INSERT INTO "recurring_continuation_unlinks" ("accountId", "olderTransactionIds", "newerTransactionIds")
			VALUES ($1, '{}', '{}')`,
			[accountId],
		],
		[`INSERT INTO "recurring_series_hides" ("accountId", "seriesKey") VALUES ($1, 'example-series')`, [accountId]],
		[
			`INSERT INTO "recurring_snapshots" ("accountId", "inputVersion", "rulesVersion", "payload") VALUES ($1, '1', '1', '{}')`,
			[accountId],
		],
		[`INSERT INTO "tags" ("accountId", "name") VALUES ($1, 'Example tag')`, [accountId]],
	];
	for (const [sql, parameters] of rows) await dataSource.query(sql, parameters);
	return {aiUsageId: aiUsage.id as string, operatorChangeId: operatorChange.id as string};
}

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

	it('deletes a verified account with password confirmation, revokes its bank consents and leaves no row or Redis key that names it', async () => {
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
		const secondConnection = await fixtures.createConnection(
			{id: accountId},
			{aspspName: 'Example Bank', providerSessionId: encryption.encrypt('account-delete-session-two')},
		);
		await fixtures.createConnection({id: accountId}, {status: 'PENDING_AUTHORIZATION', providerSessionId: null});
		expect(await countOwnedAccounts(connectionRepository, accountId)).toBe(3);
		const [synced] = await bankAccountRepository.find({where: {bankConnection: {account: {id: accountId}}}});
		const imported = await fixtures.createBankAccount(secondConnection, {
			providerAccountId: 'account-delete-imported',
		});
		const {aiUsageId, operatorChangeId} = await insertAccountRows(dataSource, accountId, {
			connectionId: secondConnection.id,
			importedId: imported.id,
			syncedId: synced.id,
		});
		const columns = await accountColumns(dataSource);
		expect(
			columns
				.filter(({onDelete}) => onDelete !== 'cascade' && onDelete !== 'no foreign key')
				.map(({table, column, onDelete}) => `${table}.${column}: ${onDelete}`),
		).toEqual(Object.keys(KEPT_WITHOUT_ACCOUNT).map((column) => `${column}: set null`));
		const accountTables = [...new Set(columns.map(({table}) => table))];
		expect(await tablesHoldingAccount(dataSource, columns, accountId)).toEqual(accountTables);
		const connectionsAtRevocation: number[] = [];
		let sessionTwoFailures = 0;
		deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId === 'account-delete-session-two' && sessionTwoFailures > 0) return;
			connectionsAtRevocation.push(await countOwnedAccounts(connectionRepository, accountId));
			if (sessionId === 'account-delete-session-two') {
				sessionTwoFailures++;
				throw new EnableBankingClientError('provider_request_failed', 500);
			}
		});

		const secondSessionAgent = await loginAgent(httpServer, email, password);
		await secondSessionAgent.get('/accounts/me').expect(200);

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

		await agent
			.post('/auth/change-email/request')
			.set('Origin', new URL(app.get(ConfigurationService).get('WEB_BASE_URL')).origin)
			.send({newEmail: `pending-${accountId}@example.test`, currentPassword: password})
			.expect(200);
		await request(httpServer)
			.post('/auth/reset-password/request')
			.set('Origin', webOrigin())
			.send({email})
			.expect(200);
		const resetEmail = await EmailUtils.findEmailByRecipient(email, mailpitApiUrl, 'Reset your Wisp password');
		const resetToken = EmailUtils.extractToken(resetEmail?.Text);
		await agent.post('/auth/two-factor/setup').send({password}).expect(201);
		const accountKeys = accountRedisKeys(app.get(ConfigurationService), accountId);
		const signupCode = signupCodeKey(app.get(ConfigurationService).get('EMAIL_VERIFICATION_REDIS_KEY'), accountId);
		await redis.set(signupCode, 'pending', 'EX', 600);
		expect(await redisKeysHoldingAccount(redis, accountId)).toEqual(
			expect.arrayContaining([
				signupCode,
				accountKeys.emailChange,
				accountKeys.twoFactorSetup,
				accountKeys.passwordReset,
				accountKeys.bankAuthorizations,
				ownedStateKey,
			]),
		);

		const wrongPasswordResponse = await agent.delete('/accounts/me').send({password: 'wrong-password'}).expect(401);
		expect(wrongPasswordResponse.body).toMatchObject({code: 'invalid_password', message: INVALID_PASSWORD});
		expect(await countOwnedAccounts(connectionRepository, accountId)).toBe(3);
		expect(deleteSession).not.toHaveBeenCalled();
		expect(await redis.get(ownedStateKey)).not.toBeNull();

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
		expect(await tablesHoldingAccount(dataSource, columns, accountId)).toEqual([]);
		expect(
			await dataSource.query('SELECT "accountId" FROM "ai_usage_records" WHERE "id" = $1', [aiUsageId]),
		).toEqual([{accountId: null}]);
		expect(
			await dataSource.query('SELECT "accountId" FROM "operator_changes" WHERE "id" = $1', [operatorChangeId]),
		).toEqual([{accountId: null}]);
		await request(httpServer).get('/bank-transactions').auth(pat.token, {type: 'bearer'}).expect(401);
		expect(await redisKeysHoldingAccount(redis, accountId)).toEqual([]);

		expect(await countOwnedAccounts(connectionRepository, accountId)).toBe(0);
		expect(await bankAccountRepository.count({where: {bankConnection: {account: {id: accountId}}}})).toBe(0);
		expect(
			await balanceRepository.count({where: {bankAccount: {bankConnection: {account: {id: accountId}}}}}),
		).toBe(0);
		expect(
			await transactionRepository.count({where: {bankAccount: {bankConnection: {account: {id: accountId}}}}}),
		).toBe(0);

		expect(await redis.get(otherStateKey)).not.toBeNull();
		await redis.del(otherStateKey);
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
		deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId === 'account-delete-lasting-failure') throw new EnableBankingClientError('ASPSP_ERROR', 503);
		});

		await agent.delete('/accounts/me').send({password}).expect(200);

		const closes = () =>
			deleteSession.mock.calls.filter(([sessionId]) => sessionId === 'account-delete-lasting-failure');
		await sweepPendingProviderDeletes(app, 86_400_000);
		expect(closes()).toHaveLength(2);
		await sweepPendingProviderDeletes(app, 86_400_000 + 2_000);
		expect(closes()).toHaveLength(2);
		for (let day = 2; day <= BANK_DISCONNECT_ATTEMPTS + 1; day++) {
			const sweptAt = await sweepPendingProviderDeletes(app, day * 86_400_000);
			if (day !== BANK_DISCONNECT_ATTEMPTS - 1) continue;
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

	it('keeps a refused bank consent close and closes the session a reconnection saved while the account was being deleted', async () => {
		const {
			id: accountId,
			credentials: {password},
			agent,
		} = await createVerifiedAccount(httpServer, mailpitApiUrl);
		const connection = await fixtures.createConnection(
			{id: accountId},
			{providerSessionId: encryption.encrypt('account-delete-closed-first')},
		);
		const callback = dataSource.createQueryRunner();
		deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId !== 'account-delete-closed-first') return;
			await callback.connect();
			await callback.startTransaction();
			await callback.query('SELECT "id" FROM "accounts" WHERE "id" = $1 FOR UPDATE', [accountId]);
			await callback.manager
				.getRepository(BankConnection)
				.update(connection.id, {providerSessionId: encryption.encrypt('account-delete-saved-meanwhile')});
			throw new EnableBankingClientError('ASPSP_ERROR', 503);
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
		expect(await pendingProviderDeletes(app, 'account-delete-closed-first')).toEqual([
			expect.objectContaining({tries: 0, givenUpAt: null}),
		]);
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

			await sweepPendingProviderDeletes(app);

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
