import {jest} from '@jest/globals';
import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication, Logger} from '@nestjs/common';
import {AUTH_ERROR_MESSAGES} from '@wisp/contracts';
import {Queue} from 'bullmq';
import Redis from 'ioredis';
import {Server} from 'node:net';
import request from 'supertest';
import {DataSource, EntityManager, In, IsNull} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {EmailJobData, EmailService} from '@core/email/email.service';
import {EMAIL_QUEUE} from '@core/queue/queue.constants';
import {REDIS} from '@core/redis/redis.constants';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays} from '@core/time/days';
import {ACCOUNT_DELETED_EMAIL_SUBJECT} from '@modules/account/account-deletion.service';
import {accountRedisKeys} from '@modules/account/account-redis-keys';
import {Account} from '@modules/account/account.entity';
import {signupCodeKey} from '@modules/account/auth-secret-keys';
import {ADD_DATA_REMINDER_QUEUE} from '@modules/add-data-reminder/add-data-reminder-queue.constants';
import {AfterAnswerService} from '@modules/auth/services/after-answer.service';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BANK_TRANSACTION_CATEGORIZATION_QUEUE} from '@modules/banking/categorization/categorization-queue.constants';
import {CONSENT_REVOCATION_TIMEOUT_MS} from '@modules/banking/connections/banking-consent-revocation.service';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {PendingProviderDelete} from '@modules/banking/connections/pending-provider-delete.entity';
import {
	BANK_DISCONNECT_ATTEMPTS,
	BANK_DISCONNECT_FAILED_SUBJECT,
} from '@modules/banking/connections/pending-provider-delete.service';
import {BankingSyncOwnershipLostError} from '@modules/banking/errors/banking-sync-ownership-lost.error';
import {MERCHANT_LOGO_QUEUE} from '@modules/banking/merchant-logos/merchant-logo-queue.constants';
import {BankAccountBalance} from '@modules/banking/sync/bank-account-balance.entity';
import {BankingSyncService} from '@modules/banking/sync/banking-sync.service';
import {EnableBankingClientError} from '@modules/banking/sync/enable-banking.client';
import {PUSH_NOTIFICATION_QUEUE} from '@modules/notifications/push-notification-queue.constants';

import {
	OPERATOR_ALERT_E2E_EMAIL,
	enableOperatorAlertsE2e,
	enableWebPushE2e,
	getApp,
	loginAgent,
	webOrigin,
} from '../../setup/e2e.setup';
import {
	alertFailingSyncs,
	askForReminder,
	createOwnerWithFailingSync,
	failCategoryFollowUp,
	jobsNamingAccount,
	queueMerchantSiteCheck,
} from '../../utils/account-jobs';
import {expectValidationMessage, stopListening} from '../../utils/auth-utils';
import {BankProvider, authorizeBank, connectBank, mockBankProvider} from '../../utils/bank-provider';
import {bankRow} from '../../utils/bank-rows';
import {fetchedTransactions, pendingProviderDeletes, sweepPendingProviderDeletes} from '../../utils/banking-utils';
import {deadlockOnce} from '../../utils/deadlock';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {listenOnLoopback} from '../../utils/http-server';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';
import {holdRow, rowLock, waitFor, waitForLocks} from '../../utils/wait-utils';

enableOperatorAlertsE2e();
enableWebPushE2e();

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
			`INSERT INTO "recurring_series_cancellations" ("accountId", "seriesKey", "cancelledOn", "cadence", "amountKind") VALUES ($1, 'example-series', '2026-10-17', 'MONTHLY', 'FIXED')`,
			[accountId],
		],
		[
			`INSERT INTO "recurring_snapshots" ("accountId", "inputVersion", "rulesVersion", "payload") VALUES ($1, '1', '1', '{}')`,
			[accountId],
		],
		[
			`INSERT INTO "closed_tasks" ("accountId", "kind", "subjectId", "state", "closedAt") VALUES ($1, 'homeScreen', $1, '{}', now())`,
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
	let dataSource: DataSource;
	let connectionRepository: ReturnType<DataSource['getRepository']>;
	let bankAccountRepository: ReturnType<DataSource['getRepository']>;
	let balanceRepository: ReturnType<DataSource['getRepository']>;
	let transactionRepository: ReturnType<DataSource['getRepository']>;
	let redis: Redis;
	let encryption: BankingEncryptionService;
	let provider: BankProvider;
	let deleteSession: BankProvider['deleteSession'];

	beforeAll(async () => {
		app = getApp();
		httpServer = app.getHttpServer();
		dataSource = app.get(DataSource);
		connectionRepository = dataSource.getRepository(BankConnection);
		bankAccountRepository = dataSource.getRepository(BankAccount);
		balanceRepository = dataSource.getRepository(BankAccountBalance);
		transactionRepository = dataSource.getRepository(BankTransaction);
		redis = app.get<Redis>(REDIS);
		encryption = app.get(BankingEncryptionService);
	});

	beforeEach(async () => {
		await EmailUtils.clearEmails(MAILPIT_API_URL);
		provider = await mockBankProvider();
		({deleteSession} = provider);
	});

	afterEach(async () => {
		jest.restoreAllMocks();
		await stopListening(httpServer);
	});

	function bookedToday() {
		return fetchedTransactions([
			{
				amount: '10.00',
				currency: 'EUR',
				creditDebitIndicator: 'DBIT',
				bookingDate: dateInAppTimeZone(new Date()),
			},
		]);
	}

	function startSync(connectionId: BankConnection['id']) {
		return app
			.get(BankingSyncService)
			.synchronizeAutomatically(connectionId)
			.then(
				() => 'finished',
				(error: unknown) => error,
			);
	}

	async function countOwnedAccounts(repository: ReturnType<DataSource['getRepository']>, accountId: string) {
		return repository.count({where: {account: {id: accountId}}});
	}

	it('deletes a verified account with password confirmation, revokes its bank consents and leaves no row or Redis key that names it', async () => {
		const owner = await createOwner();
		const {
			id: accountId,
			credentials: {email, password},
			agent,
		} = owner;

		const {body: pat} = await agent
			.post('/personal-access-tokens')
			.set('Origin', ORIGIN)
			.send({name: 'Example deletion client', password})
			.expect(201);
		const accounts = [
			{
				balance: '125.00',
				transactions: [{amount: '-12.50', bookingDate: addDays(dateInAppTimeZone(new Date()), -3)}],
			},
		];
		const first = await connectBank(provider, {owner, sessionId: 'account-delete-session-one', accounts});
		const second = await connectBank(provider, {owner, sessionId: 'account-delete-session-two', accounts});
		const ownedStateKey = `banking:authorization:${await authorizeBank(agent, provider)}`;
		const otherStateKey = `banking:authorization:${await authorizeBank((await createOwner()).agent, provider)}`;
		const bankAccountIds = [first.bankAccount.id, second.bankAccount.id];
		const countBankRows = () =>
			Promise.all([
				bankAccountRepository.countBy({id: In(bankAccountIds)}),
				balanceRepository.countBy({bankAccount: {id: In(bankAccountIds)}}),
				transactionRepository.countBy({bankAccountId: In(bankAccountIds)}),
			]);
		expect(await countOwnedAccounts(connectionRepository, accountId)).toBe(3);
		expect(await countBankRows()).toEqual([2, 2, 2]);
		const {aiUsageId, operatorChangeId} = await insertAccountRows(dataSource, accountId, {
			connectionId: second.connection.id,
			importedId: second.bankAccount.id,
			syncedId: first.bankAccount.id,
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

		await agent
			.post('/auth/change-email/request')
			.set('Origin', webOrigin())
			.send({newEmail: `pending-${accountId}@example.test`, currentPassword: password})
			.expect(204);
		await request(httpServer)
			.post('/auth/reset-password/request')
			.set('Origin', webOrigin())
			.send({email})
			.expect(204);
		const resetEmail = await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL, 'Reset your Wisp password');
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
		expect(wrongPasswordResponse.body).toMatchObject({
			code: 'invalid_password',
			message: AUTH_ERROR_MESSAGES.invalid_password,
		});
		expect(await countOwnedAccounts(connectionRepository, accountId)).toBe(3);
		expect(deleteSession).not.toHaveBeenCalled();
		expect(await redis.get(ownedStateKey)).not.toBeNull();

		await agent.delete('/accounts/me').send({password}).expect(204);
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
		expect(await countBankRows()).toEqual([0, 0, 0]);

		expect(await redis.get(otherStateKey)).not.toBeNull();
		const resetResponse = await request(httpServer)
			.post('/auth/reset-password/verify')
			.set('Origin', webOrigin())
			.send({token: resetToken, newPassword: `${password}-new`})
			.expect(400);
		expect(resetResponse.body.message).toBe(AUTH_ERROR_MESSAGES.invalid_token);

		await agent.get('/accounts/me').expect(401);
		await secondSessionAgent.get('/accounts/me').expect(401);

		await request(httpServer).post('/auth/login').set('Origin', webOrigin()).send({email, password}).expect(401);

		const farewellEmail = await EmailUtils.findEmailByRecipient(
			email,
			MAILPIT_API_URL,
			ACCOUNT_DELETED_EMAIL_SUBJECT,
		);
		expect(farewellEmail?.Subject).toEqual(ACCOUNT_DELETED_EMAIL_SUBJECT);
		expect(await EmailUtils.findEmailsByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL)).toEqual([]);
	}, 30_000);

	it("removes the deleted account's waiting, finished and failed jobs from every queue, keeps another account's, and sends the farewell", async () => {
		const owner = await createOwnerWithFailingSync();
		const other = await createOwnerWithFailingSync();
		const {id: accountId, credentials, agent} = owner;
		await alertFailingSyncs();
		await failCategoryFollowUp(accountId);
		await askForReminder(owner);
		await queueMerchantSiteCheck(accountId);
		const otherJobs = await jobsNamingAccount(other.id);
		expect(otherJobs).toEqual([`${EMAIL_QUEUE}: completed`, `${PUSH_NOTIFICATION_QUEUE}: completed`]);
		const {email, password} = credentials;
		await EmailUtils.clearEmails(MAILPIT_API_URL);
		const emailQueue = app.get<Queue<EmailJobData>>(getQueueToken(EMAIL_QUEUE));
		await emailQueue.pause();
		try {
			await request(httpServer)
				.post('/auth/reset-password/request')
				.set('Origin', webOrigin())
				.send({email})
				.expect(204);
			await app.get(AfterAnswerService).settled();
			expect((await emailQueue.getWaiting()).map(({data}) => data.to)).toEqual([email]);
			expect(await jobsNamingAccount(accountId)).toEqual(
				[
					`${ADD_DATA_REMINDER_QUEUE}: delayed`,
					`${BANK_TRANSACTION_CATEGORIZATION_QUEUE}: failed`,
					`${EMAIL_QUEUE}: completed`,
					`${EMAIL_QUEUE}: waiting`,
					`${MERCHANT_LOGO_QUEUE}: delayed`,
					`${PUSH_NOTIFICATION_QUEUE}: completed`,
				].sort(),
			);

			await agent.delete('/accounts/me').send({password}).expect(204);
			const farewell = `${EMAIL_QUEUE}: waiting`;
			expect(await jobsNamingAccount(accountId)).toEqual([farewell]);
		} finally {
			await emailQueue.resume();
		}

		const sent = await EmailUtils.findEmailsByRecipient(email, MAILPIT_API_URL);
		expect(sent.map(({Subject}) => Subject)).toEqual([ACCOUNT_DELETED_EMAIL_SUBJECT]);
		expect(await jobsNamingAccount(accountId)).toEqual([]);
		expect(await jobsNamingAccount(other.id)).toEqual(otherJobs);
	}, 30_000);

	it('deletes the account when removing its Redis keys, emptying a queue and queueing the farewell email fail', async () => {
		const owner = await createOwner();
		const {id: accountId, credentials, agent} = owner;
		const {email, password} = credentials;
		const {emailChange} = accountRedisKeys(app.get(ConfigurationService), accountId);
		const removeKeys = redis.del.bind(redis) as (...keys: unknown[]) => Promise<number>;
		let refusedRemovals = 0;
		jest.spyOn(redis, 'del').mockImplementation((async (...keys: unknown[]) => {
			if (!keys.includes(emailChange)) return removeKeys(...keys);
			refusedRemovals++;
			throw new Error('Synthetic Redis failure');
		}) as never);
		const send = jest.spyOn(app.get(EmailService), 'send').mockRejectedValue(new Error('Synthetic queue failure'));

		await askForReminder(owner);
		const pushQueue = app.get<Queue>(getQueueToken(PUSH_NOTIFICATION_QUEUE));
		const readPushJobs = jest
			.spyOn(pushQueue, 'getJobs')
			.mockRejectedValueOnce(new Error('Synthetic queue failure'));

		await agent.delete('/accounts/me').send({password}).expect(204);

		expect(refusedRemovals).toBe(1);
		expect(readPushJobs).toHaveBeenCalledTimes(1);
		expect(await jobsNamingAccount(accountId)).toEqual([]);
		expect(send).toHaveBeenCalledTimes(1);
		expect(await dataSource.getRepository(Account).countBy({id: accountId})).toBe(0);
		await agent.get('/accounts/me').expect(401);
		await request(httpServer).post('/auth/login').set('Origin', webOrigin()).send({email, password}).expect(401);
	});

	it('keeps retrying a bank disconnect the provider refuses, then gives it up, keeps it and tells the operator once', async () => {
		const {
			owner: {credentials},
			agent,
		} = await connectBank(provider, {sessionId: 'account-delete-lasting-failure'});
		const {password} = credentials;
		deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId === 'account-delete-lasting-failure') throw new EnableBankingClientError('ASPSP_ERROR', 503);
		});

		await agent.delete('/accounts/me').send({password}).expect(204);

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
					MAILPIT_API_URL,
					BANK_DISCONNECT_FAILED_SUBJECT,
				),
			(email) => email !== undefined && email !== null,
			20_000,
		);
		expect(alert?.Text).toContain('pending_provider_deletes');
		expect(alert?.Text).not.toContain('account-delete-lasting-failure');
		const alerts = await EmailUtils.findEmailsByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL);
		expect(alerts.filter(({Subject}) => Subject === BANK_DISCONNECT_FAILED_SUBJECT)).toHaveLength(1);
	}, 30_000);

	it('keeps a refused bank consent close and closes the session a reconnection saved while the account was being deleted', async () => {
		const {
			owner: {id: accountId, credentials},
			agent,
			connection,
		} = await connectBank(provider, {sessionId: 'account-delete-closed-first'});
		const {password} = credentials;
		await listenOnLoopback();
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
			await waitForLocks(dataSource, 1);
			await callback.commitTransaction();
			expect(await deletion).toBe(204);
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

	it('deletes the account after Postgres cancelled the deletion once for a deadlock, closing its bank session once', async () => {
		const {owner, agent, transactionIds} = await connectBank(provider, {
			sessionId: 'account-delete-deadlock',
			accounts: [{transactions: [bankRow('2026-08-11', '-12.00')]}],
		});
		deleteSession.mockRejectedValue(new EnableBankingClientError('ASPSP_ERROR', 503));

		await deadlockOnce(
			{held: rowLock('bank_transactions', transactionIds[0][0]), wanted: rowLock('accounts', owner.id)},
			() => agent.delete('/accounts/me').send({password: owner.credentials.password}).expect(204),
		);

		expect(await dataSource.getRepository(Account).countBy({id: owner.id})).toBe(0);
		expect(deleteSession).toHaveBeenCalledTimes(1);
		expect(await pendingProviderDeletes(app, 'account-delete-deadlock')).toHaveLength(1);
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
			owner: {credentials},
			agent,
			connection,
			bankAccount,
		} = await connectBank(provider, {sessionId: 'account-delete-sync-session'});
		let fetchStarted!: () => void;
		const started = new Promise<void>((resolve) => (fetchStarted = resolve));
		let releaseFetch!: () => void;
		const released = new Promise<void>((resolve) => (releaseFetch = resolve));
		provider.getAccountTransactions.mockImplementation(async () => {
			fetchStarted();
			await released;
			return bookedToday();
		});

		try {
			const syncOutcome = startSync(connection.id);
			await started;
			expect(await redis.exists(`banking:sync:${connection.id}`)).toBe(1);

			await agent.delete('/accounts/me').send({password: credentials.password}).expect(204);
			expect(deleteSession).toHaveBeenCalledWith('account-delete-sync-session', expect.any(AbortSignal));
			releaseFetch();

			expect(await syncOutcome).toMatchObject({status: 409});
			expect(await connectionRepository.countBy({id: connection.id})).toBe(0);
			expect(await bankAccountRepository.countBy({id: bankAccount.id})).toBe(0);
			expect(await transactionRepository.countBy({bankAccountId: bankAccount.id})).toBe(0);
			expect(await redis.exists(`banking:sync:${connection.id}`)).toBe(0);
		} finally {
			releaseFetch();
		}
	}, 30_000);

	it('holds the account deletion until a sync write that started first commits, then deletes what it wrote', async () => {
		const {
			owner: {credentials},
			agent,
			connection,
			bankAccount,
		} = await connectBank(provider, {sessionId: 'account-delete-write-session', accounts: [{isActive: false}]});
		provider.getAccountTransactions.mockResolvedValue(bookedToday());
		const warnings = jest.spyOn(Logger.prototype, 'warn');
		await listenOnLoopback();
		const releaseBankAccount = await holdRow(dataSource, 'bank_accounts', bankAccount.id);

		try {
			const syncOutcome = startSync(connection.id);
			await waitForLocks(dataSource, 1);
			const deletion = agent
				.delete('/accounts/me')
				.send({password: credentials.password})
				.then(({status}) => status);
			await waitForLocks(dataSource, 2);
			await releaseBankAccount();

			expect(await syncOutcome).toBeInstanceOf(BankingSyncOwnershipLostError);
			expect(await deletion).toBe(204);
			expect(warnings).toHaveBeenCalledWith(
				expect.stringMatching(/^Bank synchronization run \S+ could not be reported: /),
			);
			expect(await connectionRepository.countBy({id: connection.id})).toBe(0);
			expect(await bankAccountRepository.countBy({id: bankAccount.id})).toBe(0);
			expect(await transactionRepository.countBy({bankAccountId: bankAccount.id})).toBe(0);
		} finally {
			await releaseBankAccount();
		}
	}, 30_000);

	it('makes a sync write wait for an account deletion still in progress, then refuses it as not the run owner', async () => {
		const {
			owner: {credentials},
			agent,
			connection,
			bankAccount,
		} = await connectBank(provider, {sessionId: 'account-delete-first-session'});
		let fetchStarted!: () => void;
		const started = new Promise<void>((resolve) => (fetchStarted = resolve));
		let releaseFetch!: () => void;
		const fetchReleased = new Promise<void>((resolve) => (releaseFetch = resolve));
		let accountDeleted!: () => void;
		const deleted = new Promise<void>((resolve) => (accountDeleted = resolve));
		let releaseDeletion!: () => void;
		const deletionReleased = new Promise<void>((resolve) => (releaseDeletion = resolve));
		const deleteRows = EntityManager.prototype.delete;
		provider.getAccountTransactions.mockImplementation(async () => {
			fetchStarted();
			await fetchReleased;
			return bookedToday();
		});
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
		});
		await listenOnLoopback();

		try {
			const syncOutcome = startSync(connection.id);
			await Promise.race([started, syncOutcome]);
			const deletion = agent
				.delete('/accounts/me')
				.send({password: credentials.password})
				.then(({status}) => status);
			await Promise.race([deleted, deletion]);
			releaseFetch();
			await waitForLocks(dataSource, 1);
			releaseDeletion();

			expect(await deletion).toBe(204);
			expect(await syncOutcome).toBeInstanceOf(BankingSyncOwnershipLostError);
			expect(await bankAccountRepository.countBy({id: bankAccount.id})).toBe(0);
			expect(await transactionRepository.countBy({bankAccountId: bankAccount.id})).toBe(0);
		} finally {
			releaseFetch();
			releaseDeletion();
		}
	}, 30_000);

	it('returns 400 Bad Request if the password is missing', async () => {
		const {agent} = await createOwner();

		await agent
			.delete('/accounts/me')
			.send({})
			.expect(400)
			.expect((res) =>
				expectValidationMessage(res, /password: Invalid input: expected string, received undefined/),
			);
	});
});
