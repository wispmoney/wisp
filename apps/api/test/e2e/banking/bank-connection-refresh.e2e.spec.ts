import {jest} from '@jest/globals';
import {Logger} from '@nestjs/common';
import {BANK_CONNECTION_ERROR_MESSAGES, TOO_MANY_REQUESTS_CODE, type TooManyRequestsError} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';

import {ConfigurationService} from '@core/config/config.service';
import {addDays} from '@core/time/days';
import {resolveDurationMs} from '@modules/banking/banking-sync.constants';
import {
	BANK_CONNECTION_SYNC_QUEUE,
	DISPATCH_BANK_CONNECTION_SYNCS_JOB,
	SYNC_BANK_CONNECTION_JOB,
} from '@modules/banking/sync/banking-sync-queue.constants';
import {BankingSyncService} from '@modules/banking/sync/banking-sync.service';
import {EnableBankingClientError} from '@modules/banking/sync/enable-banking.client';

import {enableQueuedJobsE2e, getApp} from '../../setup/e2e.setup';
import {
	BankProvider,
	PROVIDER_BANK,
	answerTransactionPages,
	connectBank,
	enableBankProviderHttpE2e,
	finishedSyncs,
	mockBankProvider,
	providerRequests,
	sampleBalances,
	sampleTransactions,
	synchronizeDue,
	synchronizeFromBrowser,
} from '../../utils/bank-provider';
import {BankingRepositories, bankingRepositories} from '../../utils/banking-repositories';
import {fetchedTransactions} from '../../utils/banking-utils';
import {listenOnLoopback} from '../../utils/http-server';
import {runJob} from '../../utils/job-utils';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {holdSyncLease, syncLeaseHeld} from '../../utils/sync-lease';
import {holdRow, waitFor, waitForLocks} from '../../utils/wait-utils';

enableBankProviderHttpE2e();
enableQueuedJobsE2e();

const DISPATCH_JOB = {queue: BANK_CONNECTION_SYNC_QUEUE, job: DISPATCH_BANK_CONNECTION_SYNCS_JOB};

describe('Refreshing a bank connection', () => {
	let provider: BankProvider;
	let connectionRows: BankingRepositories['connectionRows'];
	let accountRows: BankingRepositories['accountRows'];
	let transactionRows: BankingRepositories['transactionRows'];
	let syncRuns: BankingRepositories['syncRuns'];
	let balanceRows: BankingRepositories['balanceRows'];

	beforeAll(() => {
		({connectionRows, accountRows, transactionRows, syncRuns, balanceRows} = bankingRepositories());
	});

	beforeEach(async () => {
		jest.restoreAllMocks();
		provider = await mockBankProvider();
	});

	it('refreshes an owned connection before its automatic due time, skips a repeat within five minutes and returns the persisted finished run', async () => {
		const {agent, connection, bankAccount, sessionId} = await connectBank(provider);
		await connectionRows.update(connection.id, {
			nextSyncAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
			syncStatus: 'SUCCEEDED',
		});
		provider.getAccountBalances.mockResolvedValue(sampleBalances());
		const rows = sampleTransactions('manual-refresh').map((transaction, index) => ({
			transaction_id: transaction.providerTransactionId,
			transaction_amount: {amount: transaction.amount, currency: index === 1 ? 'USD' : 'EUR'},
			...(index === 1 ? {exchange_rate: {instructed_amount: {amount: '3.50', currency: 'EUR'}}} : {}),
			credit_debit_indicator: transaction.creditDebitIndicator,
			booking_date: transaction.bookingDate,
			remittance_information: [transaction.description],
		}));
		const laterPages = new Map<string | null, object>([
			['last-page', {transactions: rows.slice(2)}],
			['empty-page', {transactions: [], continuation_key: 'last-page'}],
		]);
		const transport = answerTransactionPages(
			provider,
			(key) => laterPages.get(key) ?? {transactions: rows.slice(0, 2), continuation_key: 'empty-page'},
		);

		const response = await agent
			.post(`/bank-connections/${connection.id}/refresh`)
			.set('User-Agent', 'ExampleBrowser/1.0')
			.set('X-Forwarded-For', '192.0.2.77')
			.set('Psu-Ip-Address', '192.0.2.88')
			.send({psuIpAddress: '192.0.2.99', psuUserAgent: 'ForgedBrowser/1.0'})
			.expect(200);
		const expectedPresence = {
			ipAddress: expect.stringMatching(/^(::ffff:)?127\.0\.0\.1$|^::1$/),
			userAgent: 'ExampleBrowser/1.0',
		};
		expect(provider.getSessionAccounts).toHaveBeenLastCalledWith(
			sessionId,
			expect.any(AbortSignal),
			expectedPresence,
		);
		expect(provider.getAccountBalances).toHaveBeenLastCalledWith(
			bankAccount.providerAccountId,
			expect.any(AbortSignal),
			expectedPresence,
		);
		expect(provider.getAccountTransactions).toHaveBeenLastCalledWith(
			bankAccount.providerAccountId,
			{strategy: 'longest'},
			expect.any(AbortSignal),
			expectedPresence,
		);
		const requests = providerRequests(transport);
		expect(requests).toHaveLength(3);
		for (const [, init] of requests) {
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
		expect(await syncRuns.findOneByOrFail({id: response.body.id})).toMatchObject({
			status: 'SUCCEEDED',
			finishedAt: expect.any(Date),
			transactionsFetched: 5,
		});
		expect(await transactionRows.countBy({bankAccountId: bankAccount.id})).toBe(5);
		expect(await accountRows.findOneByOrFail({id: bankAccount.id})).toMatchObject({
			transactionsFetchedThrough: response.body.requestedTo,
			syncCoveredFrom: '2026-08-23',
			syncCoveredThrough: response.body.requestedTo,
		});
		const savedConnection = await connectionRows.findOneByOrFail({id: connection.id});
		expect(savedConnection).toMatchObject({syncStatus: 'SUCCEEDED'});
		expect(savedConnection.nextSyncAt!.getTime() - savedConnection.lastSyncedAt!.getTime()).toBe(
			6 * 60 * 60 * 1000,
		);
		expect(
			await waitFor(
				() => transactionRows.findOneByOrFail({bankAccountId: bankAccount.id, currency: 'USD'}),
				({amountInBaseCurrency}) => amountInBaseCurrency !== null,
			),
		).toMatchObject({amountInBaseCurrency: '3.50', baseAmountMethod: 'INSTRUCTED'});
		const readback = await agent.get(`/bank-connections/${connection.id}/transactions`).expect(200);
		expect(readback.body.transactions).toHaveLength(5);
		transport.mockClear();
		provider.getAspsps.mockClear();
		provider.getAccountBalances.mockClear();
		const runsBefore = await syncRuns.countBy({bankConnection: {id: connection.id}});
		const skipped = await agent
			.post(`/bank-connections/${connection.id}/refresh`)
			.set('User-Agent', 'ExampleBrowser/1.0')
			.expect(204);
		expect(skipped.text).toBe('');
		expect(provider.getAspsps).not.toHaveBeenCalled();
		expect(provider.getAccountBalances).not.toHaveBeenCalled();
		expect(providerRequests(transport)).toEqual([]);
		expect(await syncRuns.countBy({bankConnection: {id: connection.id}})).toBe(runsBefore);
		await connectionRows.update(connection.id, {
			lastSyncedAt: new Date(Date.now() - 5 * 60 * 1000 - 1000),
			syncRetryCalls: [{kind: 'balances', bankAccountId: bankAccount.id}],
		});
		const second = await agent
			.post(`/bank-connections/${connection.id}/refresh`)
			.set('User-Agent', 'ExampleBrowser/1.0')
			.expect(200);
		const incrementalFrom = addDays(response.body.requestedTo, -7);
		expect(second.body).toMatchObject({
			status: 'SUCCEEDED',
			requestedFrom: incrementalFrom,
			transactionsAdded: 0,
			transactionsFetched: 5,
		});
		expect(provider.getAccountTransactions).toHaveBeenLastCalledWith(
			bankAccount.providerAccountId,
			{strategy: 'default', dateFrom: incrementalFrom},
			expect.any(AbortSignal),
			expectedPresence,
		);
		expect(provider.getAspsps).not.toHaveBeenCalled();
		expect(await transactionRows.countBy({bankAccountId: bankAccount.id})).toBe(5);
		expect(await accountRows.findOneByOrFail({id: bankAccount.id})).toMatchObject({
			syncCoveredFrom: '2026-08-23',
			syncCoveredThrough: second.body.requestedTo,
		});
	});

	it.each([undefined, 'null', 'https://other.example.test'])(
		'rejects manual refresh with Origin %s',
		async (origin) => {
			const {agent, connection} = await connectBank(provider);
			const refresh = agent.post(`/bank-connections/${connection.id}/refresh`);
			if (origin === undefined) refresh.unset('Origin');
			else refresh.set('Origin', origin);
			await refresh.expect(403);
			expect(provider.getSessionAccounts).not.toHaveBeenCalled();
			expect(await syncRuns.countBy({bankConnection: {id: connection.id}})).toBe(0);
		},
	);

	it('hides manual refresh lease state from another owner', async () => {
		const {agent, connection} = await connectBank(provider);
		const other = await createOwner();
		await holdSyncLease(connection.id);
		const response = await other.agent.post(`/bank-connections/${connection.id}/refresh`).expect(404);
		expect(response.body).toEqual({
			statusCode: 404,
			code: 'connection_not_found',
			message: BANK_CONNECTION_ERROR_MESSAGES.connection_not_found,
		});
		expect(provider.getSessionAccounts).not.toHaveBeenCalled();
		expect(await syncRuns.countBy({bankConnection: {id: connection.id}})).toBe(0);
		await agent.post('/bank-connections/not-a-uuid/refresh').expect(400);
		await agent.post(`/bank-connections/${randomUUID()}/refresh`).expect(404);
	});

	it.each([
		{requiredPsuHeaders: ['Psu-Ip-Address', 'Psu-User-Agent'], userAgent: ''},
		{requiredPsuHeaders: ['Psu-Ip-Address', 'Psu-User-Agent'], userAgent: '   '},
		{requiredPsuHeaders: ['Psu-Ip-Address', 'Psu-Accept'], userAgent: 'ExampleBrowser/1.0'},
		{requiredPsuHeaders: ['constructor'], userAgent: 'ExampleBrowser/1.0'},
	])('rejects manual refresh without genuine required context %j', async ({requiredPsuHeaders, userAgent}) => {
		const {agent, connection} = await connectBank(provider);
		provider.getAspsps.mockResolvedValueOnce([
			{name: 'ABN AMRO', country: 'NL', maximumConsentValiditySeconds: 86_400, requiredPsuHeaders},
		]);
		const response = await agent
			.post(`/bank-connections/${connection.id}/refresh`)
			.set('User-Agent', userAgent)
			.set('Psu-User-Agent', 'ForgedBrowser/1.0')
			.set('Psu-Accept', 'application/json')
			.send({userAgent: 'ForgedBrowser/1.0'})
			.expect(400, refusal(400, 'browser_details_needed'));
		expect(response.body.message).toBe(
			'This bank needs details from your browser to sync. Start the sync from Wisp in your browser.',
		);
		expect(provider.getSessionAccounts).not.toHaveBeenCalled();
		expect(await syncRuns.countBy({bankConnection: {id: connection.id}})).toBe(0);
	});

	it.each([{ipAddress: ''}, {ipAddress: 'not-an-ip'}, {ipAddress: '192.0.2.42, 192.0.2.43'}])(
		'refuses a manual refresh whose derived IP address is $ipAddress',
		async ({ipAddress}) => {
			const {owner, connection} = await connectBank(provider);

			await expect(
				getApp()
					.get(BankingSyncService)
					.synchronizeManually(
						owner.id,
						connection.id,
						{ipAddress, userAgent: 'ExampleBrowser/1.0'},
						new AbortController().signal,
					),
			).rejects.toMatchObject({status: 400, code: 'browser_details_needed'});

			expect(await connectionRows.findOneByOrFail({id: connection.id})).toEqual(connection);
			expect(await syncRuns.countBy({bankConnection: {id: connection.id}})).toBe(0);
			expect(provider.getSessionAccounts).not.toHaveBeenCalled();
		},
	);

	it('cancels a disconnected manual refresh without importing data or replaying presence', async () => {
		await listenOnLoopback();
		const {agent, connection, bankAccount} = await connectBank(provider);
		const nextSyncAt = new Date(Date.now() + 6 * 60 * 60 * 1000);
		await connectionRows.update(connection.id, {nextSyncAt, syncStatus: 'SUCCEEDED'});
		provider.getAccountBalances.mockResolvedValue(sampleBalances());
		let providerSignal: AbortSignal | undefined;
		let releaseProvider!: () => void;
		let enterProvider!: () => void;
		const entered = new Promise<void>((resolve) => {
			enterProvider = resolve;
		});
		provider.getAccountTransactions.mockImplementationOnce(
			(_accountId, _options, signal) =>
				new Promise((resolve, reject) => {
					providerSignal = signal;
					releaseProvider = () => resolve(fetchedTransactions(sampleTransactions('cancelled-refresh')));
					signal?.addEventListener(
						'abort',
						() => reject(new EnableBankingClientError('provider_unreachable')),
						{once: true},
					);
					enterProvider();
				}),
		);
		const pending = agent
			.post(`/bank-connections/${connection.id}/refresh`)
			.set('User-Agent', 'ExampleBrowser/1.0');
		const completed = pending.then(
			() => undefined,
			() => undefined,
		);
		try {
			await entered;
			pending.abort();
			await waitFor(
				async () => providerSignal?.aborted,
				(aborted) => aborted === true,
			);
			await waitFor(
				() => syncLeaseHeld(connection.id),
				(held) => !held,
			);
			expect(await transactionRows.countBy({bankAccountId: bankAccount.id})).toBe(0);
			expect(await balanceRows.countBy({bankAccountId: bankAccount.id})).toBe(0);
			expect(await connectionRows.findOneByOrFail({id: connection.id})).toMatchObject({
				nextSyncAt,
				syncStatus: 'SUCCEEDED',
				syncStartedAt: null,
			});
			expect(await syncRuns.findOneByOrFail({bankConnection: {id: connection.id}})).toMatchObject({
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
		}
	});

	it('starts no run for a manual refresh whose client disconnects before the run is claimed', async () => {
		const {owner, connection, crashedRunId} = await crashedSync();
		const before = await connectionRows.findOneByOrFail({id: connection.id});

		await expect(synchronizeFromBrowser(owner.id, connection.id, AbortSignal.abort())).rejects.toMatchObject({
			status: 408,
			code: 'sync_failed',
		});
		expect(provider.getAspsps).not.toHaveBeenCalled();

		const clientGoneMidRequest = new AbortController();
		provider.getAspsps.mockImplementationOnce(async () => {
			clientGoneMidRequest.abort();
			throw new EnableBankingClientError('provider_unreachable');
		});
		await expect(
			synchronizeFromBrowser(owner.id, connection.id, clientGoneMidRequest.signal),
		).rejects.toMatchObject({status: 408, code: 'sync_failed'});

		const client = new AbortController();
		provider.getAspsps.mockImplementationOnce(async () => {
			client.abort();
			return [{...PROVIDER_BANK, maximumConsentValiditySeconds: 86_400}];
		});
		await expect(synchronizeFromBrowser(owner.id, connection.id, client.signal)).rejects.toMatchObject({
			status: 408,
			code: 'sync_failed',
		});

		expect(client.signal.aborted).toBe(true);
		expect(provider.getAspsps).toHaveBeenCalledTimes(2);
		expect(await connectionRows.findOneByOrFail({id: connection.id})).toEqual(before);
		expect(await syncRuns.findBy({bankConnection: {id: connection.id}})).toEqual([
			expect.objectContaining({id: crashedRunId, status: 'RUNNING'}),
		]);
		expect(provider.getSessionAccounts).not.toHaveBeenCalled();
	});

	it('refuses a manual refresh without starting a run when the list of banks cannot be loaded', async () => {
		const {agent, connection} = await connectBank(provider);
		provider.getAspsps.mockRejectedValueOnce(new EnableBankingClientError('provider_unreachable'));

		await agent
			.post(`/bank-connections/${connection.id}/refresh`)
			.set('User-Agent', 'ExampleBrowser/1.0')
			.expect(502, refusal(502, 'banks_unavailable'));

		expect(await connectionRows.findOneByOrFail({id: connection.id})).toEqual(connection);
		expect(await syncRuns.countBy({bankConnection: {id: connection.id}})).toBe(0);
		expect(provider.getSessionAccounts).not.toHaveBeenCalled();
	});

	it.each([
		{failure: null, refused: {status: 408, code: 'sync_failed'}},
		{failure: new Error('database read failed'), refused: {status: 500, code: 'sync_not_saved'}},
	])(
		'restores the schedule without asking the bank when the client disconnects as the run is claimed (then: $failure)',
		async ({failure, refused}) => {
			const {owner, connection} = await connectBank(provider);
			const nextSyncAt = new Date(Date.now() + 6 * 60 * 60 * 1000);
			await connectionRows.update(connection.id, {nextSyncAt, syncStatus: 'SUCCEEDED'});
			const client = new AbortController();
			if (failure) {
				jest.spyOn(accountRows, 'find').mockImplementationOnce(async () => {
					client.abort();
					throw failure;
				});
			} else {
				const update = connectionRows.update.bind(connectionRows);
				jest.spyOn(connectionRows, 'update').mockImplementationOnce(async (...claim) => {
					const claimed = await update(...claim);
					client.abort();
					return claimed;
				});
			}
			const warn = jest.spyOn(Logger.prototype, 'warn');

			await expect(synchronizeFromBrowser(owner.id, connection.id, client.signal)).rejects.toMatchObject(refused);

			expect(await connectionRows.findOneByOrFail({id: connection.id})).toMatchObject({
				nextSyncAt,
				syncStatus: 'SUCCEEDED',
				syncStartedAt: null,
				syncFailureCount: 0,
			});
			expect(await syncRuns.countBy({bankConnection: {id: connection.id}})).toBe(0);
			expect(provider.getSessionAccounts).not.toHaveBeenCalled();
			expect(warn).not.toHaveBeenCalled();
		},
	);

	it('saves a manual refresh whose client disconnects while the run is written', async () => {
		const {owner, connection, bankAccount} = await connectBank(provider);
		const dataSource = connectionRows.manager.connection;
		const client = new AbortController();
		let releaseConnection = async () => {};
		provider.getAccountTransactions.mockImplementationOnce(async () => {
			releaseConnection = await holdRow(dataSource, 'bank_connections', connection.id);
			return fetchedTransactions(sampleTransactions('disconnected-late'));
		});

		const refresh = synchronizeFromBrowser(owner.id, connection.id, client.signal).catch((error: unknown) => error);
		try {
			await waitForLocks(dataSource, 1);
			client.abort();
		} finally {
			await releaseConnection();
		}

		expect(await refresh).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 5});
		expect(await transactionRows.countBy({bankAccountId: bankAccount.id})).toBe(5);
		expect(await connectionRows.findOneByOrFail({id: connection.id})).toMatchObject({syncStatus: 'SUCCEEDED'});
	});

	it('returns provider cooldown metadata and refuses manual refresh during Retry-After', async () => {
		const {agent, connection} = await connectBank(provider);
		provider.getAccountBalances.mockResolvedValue(sampleBalances());
		provider.getAccountBalances.mockRejectedValueOnce(
			new EnableBankingClientError('ASPSP_RATE_LIMIT_EXCEEDED', 429, 1_800),
		);
		const response = await agent
			.post(`/bank-connections/${connection.id}/refresh`)
			.set('User-Agent', 'ExampleBrowser/1.0')
			.expect(200);
		expect(response.body).toMatchObject({
			status: 'PARTIAL',
			finishedAt: expect.any(String),
			rateLimitSource: 'enable-banking',
			retryAfterSeconds: 1_800,
		});
		expect(provider.getAccountTransactions).not.toHaveBeenCalled();
		const saved = await connectionRows.findOneByOrFail({id: connection.id});
		expect(saved.syncStatus).toBe('RATE_LIMITED');
		expect(saved.nextSyncAt!.getTime() - new Date(response.body.finishedAt).getTime()).toBe(1_800_000);
		provider.getAspsps.mockClear();
		provider.getSessionAccounts.mockClear();
		const cooldown = await agent
			.post(`/bank-connections/${connection.id}/refresh`)
			.set('User-Agent', 'ExampleBrowser/1.0')
			.expect(429);
		expect(Number(cooldown.headers['retry-after'])).toBeGreaterThan(0);
		expect(Number(cooldown.headers['retry-after'])).toBeLessThanOrEqual(1_800);
		expect(cooldown.body).toEqual({
			statusCode: 429,
			code: TOO_MANY_REQUESTS_CODE,
			message: 'Too many requests. Try again in 30 minutes.',
			rateLimitSource: 'enable-banking',
			retryAfterSeconds: Number(cooldown.headers['retry-after']),
		} satisfies TooManyRequestsError);
		expect(provider.getAspsps).not.toHaveBeenCalled();
		expect(provider.getSessionAccounts).not.toHaveBeenCalled();
		expect(await syncRuns.countBy({bankConnection: {id: connection.id}})).toBe(1);
		await connectionRows.update(connection.id, {
			nextSyncAt: new Date(Date.now() - 1),
			lastSyncedAt: new Date(Date.now() - 5 * 60 * 1000 - 1000),
		});
		provider.getAccountTransactions.mockResolvedValue(fetchedTransactions([]));
		const retry = await agent
			.post(`/bank-connections/${connection.id}/refresh`)
			.set('User-Agent', 'ExampleBrowser/1.0')
			.expect(200);
		expect(retry.body.status).toBe('SUCCEEDED');
	});

	it.each([
		['manual', 4],
		['automatic', 3],
	] as const)(
		'serializes an active %s sync with manual refresh, automatic sync and deletion',
		async (entry, providerArguments) => {
			await listenOnLoopback();
			const {agent, connection} = await connectBank(provider);
			provider.getAccountBalances.mockResolvedValue(sampleBalances());
			let enterProvider!: () => void;
			let releaseProvider!: () => void;
			const entered = new Promise<void>((resolve) => {
				enterProvider = resolve;
			});
			provider.getAccountTransactions.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						releaseProvider = () => resolve(fetchedTransactions([]));
						enterProvider();
					}),
			);
			const active =
				entry === 'manual'
					? agent
							.post(`/bank-connections/${connection.id}/refresh`)
							.set('User-Agent', 'ExampleBrowser/1.0')
							.expect(200)
							.then(({body}) => body)
					: synchronizeDue(connection.id);
			try {
				await entered;
				const conflict = await agent
					.post(`/bank-connections/${connection.id}/refresh`)
					.expect(409, refusal(409, 'sync_running'));
				expect(conflict.body.message).toBe('This bank is syncing right now.');
				await expect(
					getApp().get(BankingSyncService).synchronizeAutomatically(connection.id),
				).rejects.toMatchObject({
					status: 409,
					message: 'This bank is syncing right now.',
				});
				await agent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(409);
				expect(provider.getAccountTransactions).toHaveBeenCalledTimes(1);
				expect(provider.getAccountTransactions.mock.calls[0]).toHaveLength(providerArguments);
				expect(await syncRuns.findBy({bankConnection: {id: connection.id}})).toEqual([
					expect.objectContaining({status: 'RUNNING', finishedAt: null}),
				]);
				releaseProvider();
				expect(await active).toMatchObject({status: 'SUCCEEDED', finishedAt: expect.anything()});
				expect(await syncRuns.countBy({bankConnection: {id: connection.id}})).toBe(1);
			} finally {
				releaseProvider?.();
				await active;
			}
		},
	);

	async function crashedSync() {
		const connected = await connectBank(provider);
		const {id} = connected.connection;
		const crashedRun = await syncRuns.save({bankConnection: {id}, status: 'RUNNING'});
		const runningTimeoutMs = resolveDurationMs(
			getApp().get(ConfigurationService).get('BANKING_SYNC_RUNNING_TIMEOUT'),
			'BANKING_SYNC_RUNNING_TIMEOUT',
		);
		const startedBeforeTimeout = (ms: number) =>
			connectionRows.update(id, {
				syncStatus: 'RUNNING',
				syncStartedAt: new Date(Date.now() - runningTimeoutMs - ms),
				nextSyncAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
			});
		await startedBeforeTimeout(-60_000);
		return {...connected, crashedRunId: crashedRun.id, startedBeforeTimeout};
	}

	async function expectTakenOver(connectionId: string, crashedRunId: string, finishedRunId: string) {
		expect(finishedRunId).not.toBe(crashedRunId);
		expect(await syncRuns.findOneByOrFail({id: finishedRunId})).toMatchObject({status: 'SUCCEEDED'});
		expect(await syncRuns.findOneByOrFail({id: crashedRunId})).toMatchObject({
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
		expect(await connectionRows.findOneByOrFail({id: connectionId})).toMatchObject({
			status: 'AUTHORIZED',
			syncStatus: 'SUCCEEDED',
			syncStartedAt: null,
		});
	}

	it('takes over a sync left RUNNING by a crashed process on a manual refresh and finishes its run as interrupted', async () => {
		const {agent, connection, crashedRunId} = await crashedSync();

		const run = await agent
			.post(`/bank-connections/${connection.id}/refresh`)
			.set('User-Agent', 'ExampleBrowser/1.0')
			.expect(200);

		expect(run.body).toMatchObject({status: 'SUCCEEDED'});
		await expectTakenOver(connection.id, crashedRunId, run.body.id);
	});

	it('dispatches a sync left RUNNING by a crashed process, ahead of its next sync, only once the run outlasts the running timeout, finishing it as interrupted', async () => {
		const {connection, crashedRunId, startedBeforeTimeout} = await crashedSync();
		const syncJob = {
			queue: BANK_CONNECTION_SYNC_QUEUE,
			job: SYNC_BANK_CONNECTION_JOB,
			data: {connectionId: connection.id},
		};

		await runJob(syncJob);
		await runJob(DISPATCH_JOB);
		expect(await syncRuns.findBy({bankConnection: {id: connection.id}})).toEqual([
			expect.objectContaining({id: crashedRunId, status: 'RUNNING', finishedAt: null}),
		]);
		expect(await connectionRows.findOneByOrFail({id: connection.id})).toMatchObject({syncStatus: 'RUNNING'});

		await startedBeforeTimeout(60_000);
		await runJob(DISPATCH_JOB);

		const [run] = await finishedSyncs(connection.id);
		await expectTakenOver(connection.id, crashedRunId, run.id);
	});

	it('refuses manual refresh when consent has expired, even right after a sync', async () => {
		const {agent, connection} = await connectBank(provider);
		await connectionRows.update(connection.id, {
			consentValidUntil: new Date(Date.now() - 1000),
			nextSyncAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
			lastSyncedAt: new Date(),
		});
		const response = await agent
			.post(`/bank-connections/${connection.id}/refresh`)
			.expect(409, refusal(409, 'bank_access_ended'));
		expect(response.body.message).toBe("Wisp's access to this bank has ended. Reconnect the bank.");
		expect(await connectionRows.findOneByOrFail({id: connection.id})).toMatchObject({
			status: 'EXPIRED',
			syncStatus: 'EXPIRED',
			nextSyncAt: null,
		});
		expect(await syncRuns.countBy({bankConnection: {id: connection.id}})).toBe(0);
		expect(provider.getAspsps).not.toHaveBeenCalled();
		expect(provider.getSessionAccounts).not.toHaveBeenCalled();
	});

	it.each(['PARTIAL', 'FAILED'] as const)(
		'returns a finished %s manual refresh with stored successful endpoint data',
		async (status) => {
			const {agent, connection, bankAccount} = await connectBank(provider);
			if (status === 'FAILED')
				provider.getSessionAccounts.mockRejectedValueOnce(
					new EnableBankingClientError('provider_unreachable', 502),
				);
			provider.getAccountBalances.mockRejectedValueOnce(
				new EnableBankingClientError('provider_unreachable', 502),
			);
			if (status === 'PARTIAL')
				provider.getAccountTransactions.mockResolvedValueOnce(
					fetchedTransactions(sampleTransactions('manual-partial')),
				);
			else
				provider.getAccountTransactions.mockRejectedValueOnce(
					new EnableBankingClientError('provider_unreachable', 502),
				);
			const response = await agent
				.post(`/bank-connections/${connection.id}/refresh`)
				.set('User-Agent', 'ExampleBrowser/1.0')
				.expect(200);
			expect(response.body).toMatchObject({
				status,
				finishedAt: expect.any(String),
				transactionsAdded: status === 'PARTIAL' ? 5 : 0,
				rateLimitSource: null,
				retryAfterSeconds: null,
			});
			expect(await syncRuns.findOneByOrFail({id: response.body.id})).toMatchObject({
				status,
				finishedAt: expect.any(Date),
			});
			expect(await transactionRows.countBy({bankAccountId: bankAccount.id})).toBe(status === 'PARTIAL' ? 5 : 0);
			const saved = await connectionRows.findOneByOrFail({id: connection.id});
			expect(saved.syncStatus).toBe(status);
			expect(JSON.stringify(saved)).not.toContain('ExampleBrowser/1.0');
		},
	);
});
