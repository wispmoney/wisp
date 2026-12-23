import {jest} from '@jest/globals';
import {Logger} from '@nestjs/common';
import {In} from 'typeorm';

import {addDays} from '@core/time/days';
import {BankSyncCapabilityService} from '@modules/banking/connections/bank-sync-capability.service';
import {BankingSyncService} from '@modules/banking/sync/banking-sync.service';
import {EnableBankingClientError} from '@modules/banking/sync/enable-banking.client';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {getApp} from '../../setup/e2e.setup';
import {
	BankProvider,
	answerTransactionPages,
	connectBank,
	enableBankProviderHttpE2e,
	mockBankProvider,
	sampleBalances,
	sampleTransactions,
	synchronizeDue,
} from '../../utils/bank-provider';
import {BankingRepositories, bankingRepositories} from '../../utils/banking-repositories';
import {fetchedTransactions} from '../../utils/banking-utils';
import {storeBankData} from '../../utils/owner';
import {onSyncLeaseRequest, syncLeaseHeld} from '../../utils/sync-lease';

enableBankProviderHttpE2e();

describe('Bank sync failures and retries', () => {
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

	it('marks expired consent before synchronization', async () => {
		const {connection} = await connectBank(provider, {
			consentValidUntil: new Date(Date.now() - 1).toISOString(),
		});

		await expect(synchronizeDue(connection.id)).rejects.toMatchObject({
			status: 409,
		});

		expect(provider.getSessionAccounts).not.toHaveBeenCalled();
		expect(provider.getAccountBalances).not.toHaveBeenCalled();
		expect(provider.getAccountTransactions).not.toHaveBeenCalled();
		const expiredConnection = await connectionRows.findOneBy({id: connection.id});
		expect(expiredConnection).toMatchObject({
			status: 'EXPIRED',
			syncStatus: 'EXPIRED',
		});
		expect(await syncRuns.count({where: {bankConnection: {id: connection.id}}})).toBe(0);
	});

	it.each([
		{skipped: 'is not due yet', status: 'AUTHORIZED', dueInMs: 60_000},
		{skipped: 'has no scheduled sync', status: 'AUTHORIZED', dueInMs: null},
		{skipped: 'is not authorized', status: 'EXPIRED', dueInMs: -60_000},
	] as const)('skips a connection that $skipped', async ({status, dueInMs}) => {
		const {connection} = await connectBank(provider, {status});
		await connectionRows.update(connection.id, {
			nextSyncAt: dueInMs === null ? null : new Date(Date.now() + dueInMs),
		});
		const before = await connectionRows.findOneByOrFail({id: connection.id});

		expect(await getApp().get(BankingSyncService).synchronizeAutomatically(connection.id)).toBeNull();

		expect(await connectionRows.findOneByOrFail({id: connection.id})).toEqual(before);
		expect(await syncRuns.countBy({bankConnection: {id: connection.id}})).toBe(0);
		expect(provider.getSessionAccounts).not.toHaveBeenCalled();
	});

	it('answers 404 for a connection deleted while its sync waited to start', async () => {
		const {connection} = await connectBank(provider);
		onSyncLeaseRequest(connection.id, async () => {
			await connectionRows.delete(connection.id);
		});

		await expect(synchronizeDue(connection.id)).rejects.toMatchObject({
			status: 404,
			code: 'connection_not_found',
		});

		expect(provider.getSessionAccounts).not.toHaveBeenCalled();
	});

	it('answers 409 and starts no run when bank sync is switched off just before the run is claimed', async () => {
		const {owner, connection} = await connectBank(provider);
		await connectionRows.update(connection.id, {nextSyncAt: new Date(Date.now() - 1)});
		const update = connectionRows.update.bind(connectionRows);
		jest.spyOn(connectionRows, 'update').mockImplementationOnce(async (...claim) => {
			await getApp().get(BankSyncCapabilityService).setBankSync(owner.id, false);
			return update(...claim);
		});

		await expect(getApp().get(BankingSyncService).synchronizeAutomatically(connection.id)).rejects.toMatchObject({
			status: 409,
			message: 'The bank connection changed during the sync. Try again.',
		});

		expect(await connectionRows.findOneByOrFail({id: connection.id})).toMatchObject({
			status: 'EXPIRED',
			syncStatus: 'EXPIRED',
			nextSyncAt: null,
		});
		expect(await syncRuns.countBy({bankConnection: {id: connection.id}})).toBe(0);
		expect(provider.getSessionAccounts).not.toHaveBeenCalled();
	});

	it('schedules a retry when the accounts cannot be loaded after the run is claimed', async () => {
		const {connection} = await connectBank(provider);
		jest.spyOn(accountRows, 'find').mockRejectedValueOnce(new Error('database read failed'));
		const warn = jest.spyOn(Logger.prototype, 'warn');

		await expect(synchronizeDue(connection.id)).rejects.toMatchObject({
			status: 500,
			message: "Couldn't save this sync.",
		});
		expect(warn).toHaveBeenCalledWith(
			expect.stringMatching(
				new RegExp(`^Bank synchronization for connection ${connection.id} could not finish: Error\\n`),
			),
		);

		const saved = await connectionRows.findOneByOrFail({id: connection.id});
		expect(saved).toMatchObject({
			status: 'AUTHORIZED',
			syncStatus: 'FAILED',
			syncStartedAt: null,
			syncFailureCount: 1,
		});
		expect(saved.nextSyncAt!.getTime()).toBeGreaterThan(Date.now());
		expect(provider.getSessionAccounts).not.toHaveBeenCalled();
	});

	it('answers with the sync error when the failure itself cannot be recorded', async () => {
		const {connection} = await connectBank(provider);
		jest.spyOn(accountRows, 'find').mockImplementationOnce(async () => {
			jest.spyOn(connectionRows, 'findOne').mockRejectedValueOnce(new TypeError('database still down'));
			throw new Error('database read failed');
		});
		const warn = jest.spyOn(Logger.prototype, 'warn');

		await expect(synchronizeDue(connection.id)).rejects.toMatchObject({status: 500, code: 'sync_not_saved'});

		expect(warn).toHaveBeenCalledWith('Bank synchronization failure could not be recorded: TypeError');
		expect(await syncLeaseHeld(connection.id)).toBe(false);
	});

	it('waits out a rate limit on the session check without asking for any account', async () => {
		const {connection} = await connectBank(provider);
		provider.getSessionAccounts.mockRejectedValueOnce(
			new EnableBankingClientError('ASPSP_RATE_LIMIT_EXCEEDED', 400, 1_800),
		);

		const response = await synchronizeDue(connection.id);

		expect(response).toMatchObject({rateLimitSource: 'enable-banking', retryAfterSeconds: 1_800});
		expect(provider.getAccountBalances).not.toHaveBeenCalled();
		expect(provider.getAccountTransactions).not.toHaveBeenCalled();
		const saved = await connectionRows.findOneByOrFail({id: connection.id});
		expect(saved).toMatchObject({status: 'AUTHORIZED', syncStatus: 'RATE_LIMITED'});
		expect(saved.nextSyncAt!.getTime() - new Date(response!.finishedAt!).getTime()).toBe(1_800_000);
	});

	it('stops the run on HTTP 429 with any code and waits at least the minimum cooldown', async () => {
		const covered = {
			transactionsFetchedThrough: '2026-08-30',
			syncCoveredFrom: '2026-06-01',
			syncCoveredThrough: '2026-08-30',
		};
		const {connection} = await connectBank(provider, {accounts: [covered, covered]});
		provider.getAccountBalances.mockRejectedValueOnce(
			new EnableBankingClientError('TOO_MANY_REQUESTS_EXAMPLE', 429, 17),
		);
		provider.getAccountBalances.mockResolvedValue(sampleBalances());

		const response = await synchronizeDue(connection.id);

		expect(response).toMatchObject({
			status: 'PARTIAL',
			rateLimitSource: 'enable-banking',
			retryAfterSeconds: 15 * 60,
		});
		expect(provider.getAccountBalances).toHaveBeenCalledTimes(1);
		expect(provider.getAccountTransactions).not.toHaveBeenCalled();
		const saved = await connectionRows.findOneByOrFail({id: connection.id});
		expect(saved).toMatchObject({status: 'AUTHORIZED', syncStatus: 'RATE_LIMITED'});
		expect(saved.nextSyncAt!.getTime() - new Date(response!.finishedAt!).getTime()).toBe(15 * 60 * 1000);
		const bankAccounts = await accountRows.findBy({bankConnection: {id: connection.id}});
		expect(bankAccounts).toHaveLength(2);
		for (const bankAccount of bankAccounts) expect(bankAccount).toMatchObject(covered);
	});

	it.each([
		['EXPIRED_SESSION', 401],
		['REVOKED_SESSION', 401],
		['CLOSED_SESSION', 401],
		['SESSION_DOES_NOT_EXIST', 404],
	])('expires the connection when an account request reports the session ended with %s', async (code, httpStatus) => {
		const {connection} = await connectBank(provider, {accounts: [{}, {}]});
		provider.getAccountBalances.mockRejectedValueOnce(new EnableBankingClientError(code, httpStatus));
		provider.getAccountBalances.mockResolvedValue(sampleBalances());

		const response = await synchronizeDue(connection.id);

		expect(response).toMatchObject({status: 'PARTIAL'});
		expect(provider.getAccountBalances).toHaveBeenCalledTimes(1);
		expect(provider.getAccountTransactions).not.toHaveBeenCalled();
		expect(await connectionRows.findOneByOrFail({id: connection.id})).toMatchObject({
			status: 'EXPIRED',
			syncStatus: 'EXPIRED',
			nextSyncAt: null,
		});
	});

	it('expires the connection when the provider reports its session revoked', async () => {
		const {connection} = await connectBank(provider);
		provider.getSessionAccounts.mockResolvedValueOnce({status: 'REVOKED', accountIds: []});

		const response = await synchronizeDue(connection.id);

		expect(response).toMatchObject({status: 'FAILED'});
		expect(provider.getAccountBalances).not.toHaveBeenCalled();
		expect(await connectionRows.findOneByOrFail({id: connection.id})).toMatchObject({
			status: 'EXPIRED',
			syncStatus: 'EXPIRED',
			nextSyncAt: null,
		});
	});

	it('keeps the connection authorized for a retry and logs an error when the provider refuses Wisp itself', async () => {
		const {connection} = await connectBank(provider);
		// Enable Banking: a 401 without a session code means Wisp's own JWT, key or clock failed, not the user's consent.
		provider.getSessionAccounts.mockRejectedValueOnce(new EnableBankingClientError('UNAUTHORIZED_ACCESS', 401));
		const error = jest.spyOn(Logger.prototype, 'error');

		const response = await synchronizeDue(connection.id);

		expect(response).toMatchObject({status: 'FAILED'});
		expect(provider.getAccountBalances).not.toHaveBeenCalled();
		expect(provider.getAccountTransactions).not.toHaveBeenCalled();
		const saved = await connectionRows.findOneByOrFail({id: connection.id});
		expect(saved).toMatchObject({status: 'AUTHORIZED', syncStatus: 'FAILED', syncFailureCount: 1});
		expect(saved.nextSyncAt!.getTime()).toBeGreaterThan(Date.now());
		expect(error.mock.calls.map(([message]) => String(message))).toContain(
			`Enable Banking refused Wisp's application credentials during the session request for connection ${connection.id}: session UNAUTHORIZED_ACCESS HTTP 401`,
		);
	});

	it('marks a run partial when one call fails, even with HTTP 403, keeping the connection and successful account data, then retries only the failed calls once, whichever kind and account they were', async () => {
		const {agent, connection, bankAccounts} = await connectBank(provider, {accounts: [{}, {}, {}]});
		const [successful, balancesFailed, transactionsFailed] = bankAccounts.map(
			({providerAccountId}) => providerAccountId,
		);
		provider.getAccountBalances.mockImplementation(async (accountId) => {
			if (accountId === balancesFailed) {
				throw new EnableBankingClientError('ASPSP_ACCOUNT_NOT_ACCESSIBLE', 403);
			}
			return sampleBalances();
		});
		provider.getAccountTransactions.mockImplementation(async (accountId) =>
			accountId === successful ? fetchedTransactions(sampleTransactions('partial'), 2) : fetchedTransactions([]),
		);
		const warn = jest.spyOn(Logger.prototype, 'warn');
		const providerCalls = () => ({
			session: provider.getSessionAccounts.mock.calls.length,
			balances: provider.getAccountBalances.mock.calls.map(([accountId]) => accountId).sort(),
			transactions: provider.getAccountTransactions.mock.calls.map(([accountId, options]) => [
				accountId,
				options,
			]),
		});
		const clearProviderCalls = () => {
			provider.getSessionAccounts.mockClear();
			provider.getAccountBalances.mockClear();
			provider.getAccountTransactions.mockClear();
		};
		const runSummary = (runId: string) =>
			warn.mock.calls
				.map(([message]) => String(message))
				.find((message) => message.startsWith(`Bank synchronization run ${runId} `));

		const balancesFailedRun = await synchronizeDue(connection.id);
		expect(balancesFailedRun).toMatchObject({
			status: 'PARTIAL',
		});
		const findBankAccount = (providerAccountId: string) =>
			accountRows.findOneOrFail({
				where: {bankConnection: {id: connection.id}, providerAccountId},
			});
		const successfulBankAccount = await findBankAccount(successful);
		const balancesFailedBankAccount = await findBankAccount(balancesFailed);
		const transactionsFailedBankAccount = await findBankAccount(transactionsFailed);
		expect(await transactionRows.count({where: {bankAccountId: successfulBankAccount.id}})).toBe(5);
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
		const storedFailures = (await syncRuns.findOneByOrFail({id: balancesFailedRun!.id})).failures;
		expect(storedFailures).toHaveLength(failures.length);
		expect(storedFailures).toEqual(expect.arrayContaining(failures));
		const summary = runSummary(balancesFailedRun!.id);
		expect(summary).toContain(`for connection ${connection.id} finished PARTIAL: `);
		for (const part of [
			`transactions[${successfulBankAccount.id}] unparseable_transactions dropped 2`,
			`balances[${balancesFailedBankAccount.id}] ASPSP_ACCOUNT_NOT_ACCESSIBLE HTTP 403`,
		])
			expect(summary).toContain(part);
		const connectionsResponse = await agent.get('/bank-connections').expect(200);
		expect(connectionsResponse.body.find(({id}: {id: string}) => id === connection.id)).toMatchObject({
			status: 'AUTHORIZED',
			syncStatus: 'PARTIAL',
			lastSyncedAt: balancesFailedRun?.finishedAt,
			lastSuccessfulSyncAt: null,
		});

		const afterPartial = await connectionRows.findOneByOrFail({id: connection.id});
		expect(afterPartial.syncRetryCalls).toEqual([{kind: 'balances', bankAccountId: balancesFailedBankAccount.id}]);
		expect(afterPartial.nextSyncAt!.getTime() - new Date(balancesFailedRun!.finishedAt!).getTime()).toBe(
			15 * 60 * 1000,
		);
		clearProviderCalls();
		provider.getAccountBalances.mockResolvedValue([]);
		const balancesRetry = await synchronizeDue(connection.id);

		expect(providerCalls()).toEqual({
			session: 0,
			balances: [balancesFailed],
			transactions: [],
		});
		expect(balancesRetry).toMatchObject({status: 'SUCCEEDED', accountsFetched: 1, balancesFetched: 0});
		expect(await balanceRows.countBy({bankAccountId: balancesFailedBankAccount.id})).toBe(0);
		expect(await findBankAccount(balancesFailed)).toMatchObject({
			currentBalanceAmount: null,
			balanceUpdatedAt: null,
		});
		expect(await connectionRows.findOneByOrFail({id: connection.id})).toMatchObject({
			syncStatus: 'SUCCEEDED',
			syncRetryCalls: null,
		});

		const providerError = (retryAfterSeconds?: number) =>
			new EnableBankingClientError('ASPSP_ERROR', 503, retryAfterSeconds);
		provider.getAccountBalances.mockImplementation(async (accountId) => {
			if (accountId !== balancesFailed) throw providerError();
			return sampleBalances();
		});
		provider.getAccountTransactions.mockImplementation(async (accountId) => {
			if (accountId === transactionsFailed) throw providerError(60);
			return fetchedTransactions([]);
		});
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": an older cursor needs a sync on an earlier day, so it is set here.
		const earlierCursor = addDays(balancesFailedRun!.requestedTo!, -3);
		const earlierCoverage = {
			transactionsFetchedThrough: earlierCursor,
			syncCoveredFrom: addDays(earlierCursor, -30),
			syncCoveredThrough: earlierCursor,
		};
		await accountRows.update(transactionsFailedBankAccount.id, earlierCoverage);
		const bothKindsFailedRun = await synchronizeDue(connection.id);
		expect(bothKindsFailedRun).toMatchObject({status: 'PARTIAL'});
		expect((await syncRuns.findOneByOrFail({id: bothKindsFailedRun!.id})).failures).toEqual(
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
		const retryCalls = (await connectionRows.findOneByOrFail({id: connection.id})).syncRetryCalls;
		expect(retryCalls).toHaveLength(3);
		expect(retryCalls).toEqual(
			expect.arrayContaining([
				{kind: 'balances', bankAccountId: successfulBankAccount.id},
				{kind: 'balances', bankAccountId: transactionsFailedBankAccount.id},
				{kind: 'transactions', bankAccountId: transactionsFailedBankAccount.id},
			]),
		);
		clearProviderCalls();
		provider.getAccountBalances.mockResolvedValue(sampleBalances());
		provider.getAccountTransactions.mockImplementation(async (accountId) => {
			if (accountId === transactionsFailed) throw providerError();
			return fetchedTransactions([]);
		});
		const bothKindsRetry = await synchronizeDue(connection.id);

		expect(providerCalls()).toEqual({
			session: 0,
			balances: [successful, transactionsFailed].sort(),
			transactions: [[transactionsFailed, {strategy: 'default', dateFrom: addDays(earlierCursor, -7)}]],
		});
		expect(bothKindsRetry).toMatchObject({status: 'PARTIAL', accountsFetched: 2, balancesFetched: 4});
		const afterRetry = await connectionRows.findOneByOrFail({id: connection.id});
		expect(afterRetry).toMatchObject({syncStatus: 'PARTIAL', syncRetryCalls: null, syncFailureCount: 2});
		expect(afterRetry.nextSyncAt!.getTime() - new Date(bothKindsRetry!.finishedAt!).getTime()).toBe(
			6 * 60 * 60 * 1000,
		);
		expect(await findBankAccount(transactionsFailed)).toMatchObject(earlierCoverage);
	});

	it('records an unexpected exception during the provider fetch as an internal failure', async () => {
		const {connection} = await connectBank(provider);
		const defect = new TypeError('Cannot read 12.34\n    at Example Shop');
		provider.getSessionAccounts.mockRejectedValueOnce(defect);
		const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementationOnce(() => {
			throw defect;
		});

		const response = await synchronizeDue(connection.id);

		expect(response).toMatchObject({status: 'FAILED'});
		expect((await syncRuns.findOneByOrFail({id: response!.id})).failures).toEqual([
			{kind: 'session', bankAccountId: null, code: 'TypeError', httpStatus: null, retryAfter: false},
			{kind: 'internal', bankAccountId: null, code: 'TypeError', httpStatus: null, retryAfter: false},
		]);
		const logged = warn.mock.calls.map(([message]) => String(message));
		const unexpected = logged.find((message) =>
			message.startsWith(`Bank synchronization run ${response!.id} failed unexpectedly: TypeError\n`),
		);
		expect(unexpected).toMatch(/\n\s+at /);
		expect(logged).toContain(
			`Bank synchronization run ${response!.id} for connection ${connection.id} finished FAILED: session TypeError, internal TypeError`,
		);
		expect(logged.join('\n')).not.toContain('Example Shop');
		expect(await connectionRows.findOneByOrFail({id: connection.id})).toMatchObject({
			syncStatus: 'FAILED',
			syncFailureCount: 1,
		});
	});

	it('imports the pages fetched before a repeated continuation key and keeps the account window for a retry', async () => {
		const {connection, bankAccount} = await connectBank(provider);
		provider.getAccountBalances.mockResolvedValueOnce(sampleBalances());
		const rows = sampleTransactions('pagination-loop').map((transaction) => ({
			transaction_id: transaction.providerTransactionId,
			transaction_amount: {amount: transaction.amount, currency: transaction.currency},
			credit_debit_indicator: transaction.creditDebitIndicator,
			booking_date: transaction.bookingDate,
			remittance_information: [transaction.description],
		}));
		const transport = answerTransactionPages(provider, (key) => ({
			transactions: key === null ? rows.slice(0, 2) : rows.slice(2),
			continuation_key: 'same-page',
		}));

		const response = await synchronizeDue(connection.id);

		expect(transport).toHaveBeenCalledTimes(2);
		expect(response).toMatchObject({status: 'PARTIAL', transactionsFetched: 5, transactionsAdded: 5});
		expect(await transactionRows.countBy({bankAccountId: bankAccount.id})).toBe(5);
		expect((await syncRuns.findOneByOrFail({id: response!.id})).failures).toEqual([
			{
				kind: 'transactions',
				bankAccountId: bankAccount.id,
				code: 'provider_pagination_loop',
				httpStatus: null,
				retryAfter: false,
			},
		]);
		expect(await accountRows.findOneByOrFail({id: bankAccount.id})).toMatchObject({
			transactionsFetchedThrough: null,
			syncCoveredFrom: null,
			syncCoveredThrough: null,
		});
		expect(await connectionRows.findOneByOrFail({id: connection.id})).toMatchObject({
			syncStatus: 'PARTIAL',
			syncRetryCalls: [{kind: 'transactions', bankAccountId: bankAccount.id}],
		});
	});

	it('rolls back balance and transaction persistence when a transaction cannot be stored', async () => {
		const {agent, connection, bankAccount} = await connectBank(provider);
		provider.getAccountBalances.mockResolvedValueOnce(sampleBalances());
		provider.getAccountTransactions.mockResolvedValueOnce(
			fetchedTransactions([
				{
					...sampleTransactions('rollback')[0],
					amount: 'not-a-number',
				},
			]),
		);

		const transferLeg = (amount: string, counterpartyIban: string) => ({
			amount,
			bookingDate: '2026-08-14',
			description: 'Online banking transfer',
			counterpartyIban,
		});
		const {bankAccounts: otherAccounts} = await storeBankData(agent, {
			accounts: [
				{iban: EXAMPLE_IBAN, transactions: [transferLeg('-313.37', OTHER_EXAMPLE_IBAN)]},
				{iban: OTHER_EXAMPLE_IBAN, transactions: [transferLeg('313.37', EXAMPLE_IBAN)]},
			],
		});
		const legIds = otherAccounts.flatMap(({transactionIds}) => transactionIds);
		const unlabelled = {ownTransferEvidence: null, ownTransferCounterpartId: null};
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route labels what it stores, so the labels a refresh still owes are cleared here.
		await transactionRows.update(legIds, unlabelled);
		const warn = jest.spyOn(Logger.prototype, 'warn');

		await expect(synchronizeDue(connection.id)).rejects.toMatchObject({
			status: 500,
			message: "Couldn't save this sync.",
		});
		expect(
			(await transactionRows.findBy({id: In(legIds)})).map(({ownTransferEvidence}) => ownTransferEvidence),
		).toEqual(['IBAN', 'IBAN']);
		expect(await balanceRows.count({where: {bankAccountId: bankAccount.id}})).toBe(0);
		expect(await transactionRows.count({where: {bankAccountId: bankAccount.id}})).toBe(0);
		expect(await syncRuns.count({where: {bankConnection: {id: connection.id}}})).toBe(1);
		const {id: runId} = await syncRuns.findOneByOrFail({bankConnection: {id: connection.id}});
		expect(warn).toHaveBeenCalledWith(
			expect.stringMatching(
				new RegExp(
					`^Bank synchronization run ${runId} for connection ${connection.id} could not finish: QueryFailedError\\n`,
				),
			),
		);
		expect(await syncRuns.findOne({where: {bankConnection: {id: connection.id}}})).toMatchObject({
			status: 'FAILED',
			failures: [
				{kind: 'internal', bankAccountId: null, code: 'QueryFailedError', httpStatus: null, retryAfter: false},
			],
		});
		expect(await connectionRows.findOneByOrFail({id: connection.id})).toMatchObject({
			status: 'AUTHORIZED',
			syncStatus: 'FAILED',
		});
	});
});
