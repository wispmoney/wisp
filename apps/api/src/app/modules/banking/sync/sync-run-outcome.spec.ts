import {EnableBankingClientError} from './enable-banking.client';
import {
	PreviousSyncState,
	SyncCall,
	decideCancelledRunOutcome,
	decideSyncRunOutcome,
	decideUnsavedRun,
	syncRunStopped,
	unsavedRunConnectionUpdate,
} from './sync-run-outcome';

const ACCOUNT = 'bank-account-1';
const OTHER_ACCOUNT = 'bank-account-2';
const FINISHED_AT = new Date('2026-03-02T10:00:00.000Z');
const PREVIOUS_SYNC = new Date('2026-03-01T10:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const timing = {finishedAt: FINISHED_AT, backgroundIntervalMs: 6 * HOUR_MS};
const after = (ms: number) => new Date(FINISHED_AT.getTime() + ms);
const previous = {
	status: 'AUTHORIZED',
	lastSyncedAt: PREVIOUS_SYNC,
	syncStatus: 'RUNNING',
	nextSyncAt: PREVIOUS_SYNC,
	syncFailureCount: 2,
	syncRetryCalls: null,
} satisfies PreviousSyncState;

const session = (error?: unknown): SyncCall => ({kind: 'session', bankAccountId: null, error});
const balances = (error?: unknown, bankAccountId = ACCOUNT): SyncCall => ({kind: 'balances', bankAccountId, error});
const transactions = (
	error?: unknown,
	extra: Pick<SyncCall, 'transactionsReceived' | 'unparseableTransactions'> = {},
	bankAccountId = ACCOUNT,
): SyncCall => ({kind: 'transactions', bankAccountId, error, ...extra});
const providerError = (code: string, status?: number, retryAfterSeconds?: number) =>
	new EnableBankingClientError(code, status, retryAfterSeconds);

describe('decideSyncRunOutcome', () => {
	it.each([
		['every call succeeded', [session(), balances(), transactions()], 'SUCCEEDED'],
		[
			'one call failed and another succeeded',
			[session(), balances(providerError('ASPSP_ERROR', 503)), transactions()],
			'PARTIAL',
		],
		['every call failed', [session(providerError('ASPSP_ERROR', 503))], 'FAILED'],
		[
			'a failed transactions call still read some pages',
			[transactions(providerError('provider_pagination_loop'), {transactionsReceived: 3})],
			'PARTIAL',
		],
		[
			'a failed transactions call read no rows',
			[transactions(providerError('provider_pagination_loop'), {transactionsReceived: 0})],
			'FAILED',
		],
		[
			'every call succeeded but some rows were unreadable',
			[balances(), transactions(undefined, {transactionsReceived: 4, unparseableTransactions: 1})],
			'PARTIAL',
		],
		['the session ended', [session(providerError('EXPIRED_SESSION', 401))], 'FAILED'],
		[
			'the bank rate-limited a call after another succeeded',
			[session(), balances(providerError('ASPSP_RATE_LIMIT_EXCEEDED', 429, 3600))],
			'PARTIAL',
		],
		["the provider refused Wisp's application", [session(providerError('UNAUTHORIZED_ACCESS', 401))], 'FAILED'],
		['no call was made', [], 'SUCCEEDED'],
	])('when %s, the run is %s', (_case, calls, status) => {
		expect(decideSyncRunOutcome({calls}, false, previous, timing).run.status).toBe(status);
	});

	it.each([
		[
			'a successful run waits the background interval and clears the failure count',
			[session(), balances(), transactions()],
			false,
			{nextSyncAt: after(6 * HOUR_MS), syncStatus: 'SUCCEEDED', syncFailureCount: 0, syncRetryCalls: null},
		],
		[
			'an ended session expires the connection with no next sync and keeps the failure count',
			[session(providerError('REVOKED_SESSION', 401))],
			false,
			{nextSyncAt: null, syncStatus: 'EXPIRED', syncFailureCount: 2, syncRetryCalls: null},
		],
		[
			"a rate limit waits the bank's clamped Retry-After and keeps the failure count",
			[session(), balances(providerError('ASPSP_RATE_LIMIT_EXCEEDED', 429, 60))],
			false,
			{nextSyncAt: after(15 * 60 * 1000), syncStatus: 'RATE_LIMITED', syncFailureCount: 2, syncRetryCalls: null},
		],
		[
			'a rate limit without Retry-After waits the default cooldown',
			[session(providerError('provider_temporarily_unavailable', 429))],
			false,
			{nextSyncAt: after(6 * HOUR_MS), syncStatus: 'RATE_LIMITED', syncFailureCount: 2, syncRetryCalls: null},
		],
		[
			'calls that failed on their own are retried alone after a backoff that doubles with each failure',
			[
				session(),
				balances(providerError('ASPSP_ERROR', 503)),
				transactions(),
				balances(undefined, OTHER_ACCOUNT),
				transactions(providerError('ASPSP_ERROR', 503), {}, OTHER_ACCOUNT),
			],
			false,
			{
				nextSyncAt: after(60 * 60 * 1000),
				syncStatus: 'PARTIAL',
				syncFailureCount: 3,
				syncRetryCalls: [
					{kind: 'balances', bankAccountId: ACCOUNT},
					{kind: 'transactions', bankAccountId: OTHER_ACCOUNT},
				],
			},
		],
		[
			'a failed session read is retried alone',
			[session(providerError('ASPSP_ERROR', 503))],
			false,
			{
				nextSyncAt: after(60 * 60 * 1000),
				syncStatus: 'FAILED',
				syncFailureCount: 3,
				syncRetryCalls: [{kind: 'session', bankAccountId: null}],
			},
		],
		[
			'a call failing again in its own retry waits for the next ordinary sync',
			[balances(providerError('ASPSP_ERROR', 503))],
			true,
			{nextSyncAt: after(6 * HOUR_MS), syncStatus: 'FAILED', syncFailureCount: 3, syncRetryCalls: null},
		],
		[
			'unreadable rows alone wait for the next ordinary sync',
			[balances(), transactions(undefined, {transactionsReceived: 4, unparseableTransactions: 2})],
			false,
			{nextSyncAt: after(6 * HOUR_MS), syncStatus: 'PARTIAL', syncFailureCount: 3, syncRetryCalls: null},
		],
		[
			"a refusal of Wisp's application retries the full sync after the backoff",
			[session(providerError('UNAUTHORIZED_ACCESS', 401))],
			false,
			{nextSyncAt: after(60 * 60 * 1000), syncStatus: 'FAILED', syncFailureCount: 3, syncRetryCalls: null},
		],
		[
			'an unexpected exception from a call retries the full sync, even in a targeted retry',
			[session(), balances(new TypeError('example')), transactions(providerError('ASPSP_ERROR', 503))],
			true,
			{nextSyncAt: after(60 * 60 * 1000), syncStatus: 'PARTIAL', syncFailureCount: 3, syncRetryCalls: null},
		],
	])('%s', (_case, calls, targeted, schedule) => {
		expect(decideSyncRunOutcome({calls}, targeted, previous, timing).connection).toMatchObject({
			status: schedule.syncStatus === 'EXPIRED' ? 'EXPIRED' : 'AUTHORIZED',
			syncStartedAt: null,
			...schedule,
		});
	});

	it.each([
		{retryAfter: 'inside the window', code: 'ASPSP_RATE_LIMIT_EXCEEDED', status: 429, given: 7_200, waits: 7_200},
		{retryAfter: 'left out', code: 'ASPSP_RATE_LIMIT_EXCEEDED', status: 400, given: undefined, waits: 21_600},
		{retryAfter: 'of zero', code: 'ASPSP_RATE_LIMIT_EXCEEDED', status: 400, given: 0, waits: 900},
		{
			retryAfter: 'beyond a day',
			code: 'ASPSP_RATE_LIMIT_EXCEEDED',
			status: 429,
			given: 8_000_000_000_000,
			waits: 86_400,
		},
		{
			retryAfter: 'under another code',
			code: 'provider_temporarily_unavailable',
			status: 429,
			given: 120,
			waits: 900,
		},
	])(
		'a rate limit with a Retry-After $retryAfter waits $waits seconds, whatever the background interval',
		({code, status, given, waits}) => {
			const outcome = decideSyncRunOutcome(
				{calls: [session(), balances(providerError(code, status, given))]},
				false,
				previous,
				{...timing, backgroundIntervalMs: HOUR_MS},
			);

			expect(outcome.rateLimit).toEqual({source: 'enable-banking', retryAfterSeconds: waits});
			expect(outcome.connection).toMatchObject({syncStatus: 'RATE_LIMITED', nextSyncAt: after(waits * 1000)});
		},
	);

	it('caps the backoff at the background interval', () => {
		const outcome = decideSyncRunOutcome(
			{calls: [session(providerError('ASPSP_ERROR', 503))]},
			false,
			{...previous, syncFailureCount: 9},
			timing,
		);

		expect(outcome.connection).toMatchObject({syncFailureCount: 10, nextSyncAt: after(6 * HOUR_MS)});
	});

	it('records a successful or partial run as the last sync and keeps the previous one after a failed run', () => {
		const partial = decideSyncRunOutcome(
			{calls: [session(), balances(providerError('ASPSP_ERROR', 503))]},
			false,
			previous,
			timing,
		);
		const failed = decideSyncRunOutcome(
			{calls: [session(providerError('ASPSP_ERROR', 503))]},
			false,
			previous,
			timing,
		);

		expect(partial.connection.lastSyncedAt).toEqual(FINISHED_AT);
		expect(failed.connection.lastSyncedAt).toEqual(PREVIOUS_SYNC);
	});

	it('lists each failure in call order, with its unreadable rows after it', () => {
		const outcome = decideSyncRunOutcome(
			{
				calls: [
					session(),
					balances(providerError('ASPSP_ERROR', 503)),
					transactions(providerError('provider_pagination_loop'), {
						transactionsReceived: 2,
						unparseableTransactions: 1,
					}),
				],
			},
			false,
			previous,
			timing,
		);

		expect(outcome.run.failures).toEqual([
			{kind: 'balances', bankAccountId: ACCOUNT, code: 'ASPSP_ERROR', httpStatus: 503, retryAfter: false},
			{
				kind: 'transactions',
				bankAccountId: ACCOUNT,
				code: 'provider_pagination_loop',
				httpStatus: null,
				retryAfter: false,
			},
			{
				kind: 'transactions',
				bankAccountId: ACCOUNT,
				code: 'unparseable_transactions',
				httpStatus: null,
				retryAfter: false,
				droppedTransactions: 1,
			},
		]);
	});

	it('fails a run whose fetch threw and retries it in full, keeping the failures recorded before the exception', () => {
		const outcome = decideSyncRunOutcome(
			{
				calls: [session(), balances(providerError('REVOKED_SESSION', 401))],
				fetchError: new TypeError('Cannot read 12.34'),
			},
			true,
			previous,
			timing,
		);

		expect(outcome).toEqual({
			run: {
				status: 'FAILED',
				failures: [
					{
						kind: 'balances',
						bankAccountId: ACCOUNT,
						code: 'REVOKED_SESSION',
						httpStatus: 401,
						retryAfter: false,
					},
					{kind: 'internal', bankAccountId: null, code: 'TypeError', httpStatus: null, retryAfter: false},
				],
			},
			rateLimit: null,
			connection: {
				status: 'AUTHORIZED',
				lastSyncedAt: PREVIOUS_SYNC,
				nextSyncAt: after(60 * 60 * 1000),
				syncStartedAt: null,
				syncStatus: 'FAILED',
				syncFailureCount: 3,
				syncRetryCalls: null,
			},
		});
	});
});

describe('decideCancelledRunOutcome', () => {
	it('fails the run and restores the schedule the connection had before it', () => {
		const outcome = decideCancelledRunOutcome(
			{calls: [session(), balances(providerError('ASPSP_ERROR', 503))]},
			{...previous, syncStatus: 'PARTIAL', syncRetryCalls: [{kind: 'session', bankAccountId: null}]},
			timing,
		);

		expect(outcome).toEqual({
			run: {
				status: 'FAILED',
				failures: [
					{kind: 'balances', bankAccountId: ACCOUNT, code: 'ASPSP_ERROR', httpStatus: 503, retryAfter: false},
					{
						kind: 'cancelled',
						bankAccountId: null,
						code: 'request_aborted',
						httpStatus: null,
						retryAfter: false,
					},
				],
			},
			connection: {
				syncStatus: 'PARTIAL',
				syncStartedAt: null,
				nextSyncAt: PREVIOUS_SYNC,
			},
		});
	});

	it('leaves a connection that was taken over from an interrupted run FAILED', () => {
		expect(decideCancelledRunOutcome({calls: []}, previous, timing).connection.syncStatus).toBe('FAILED');
	});
});

describe('decideUnsavedRun', () => {
	it('fails the run with every failure so far and the one that stopped the save', () => {
		expect(
			decideUnsavedRun(
				{calls: [session(), balances(providerError('ASPSP_ERROR', 503))]},
				new TypeError('Cannot read 12.34'),
			),
		).toEqual({
			status: 'FAILED',
			failures: [
				{kind: 'balances', bankAccountId: ACCOUNT, code: 'ASPSP_ERROR', httpStatus: 503, retryAfter: false},
				{kind: 'internal', bankAccountId: null, code: 'TypeError', httpStatus: null, retryAfter: false},
			],
		});
	});
});

describe('unsavedRunConnectionUpdate', () => {
	it('retries the full sync after the backoff', () => {
		expect(unsavedRunConnectionUpdate({...previous, syncFailureCount: 1}, timing)).toEqual({
			nextSyncAt: after(30 * 60 * 1000),
			syncStartedAt: null,
			syncStatus: 'FAILED',
			syncFailureCount: 2,
			syncRetryCalls: null,
		});
	});
});

describe('syncRunStopped', () => {
	it.each([
		['an ended session', [session(providerError('CLOSED_SESSION', 400))], true],
		['a rate limit', [session(), balances(providerError('ASPSP_RATE_LIMIT_EXCEEDED', 400))], true],
		["a refusal of Wisp's application", [session(providerError('UNAUTHORIZED_IP', 403))], true],
		[
			'a call that failed on its own',
			[session(), balances(providerError('ASPSP_ACCOUNT_NOT_ACCESSIBLE', 403))],
			false,
		],
		['an unexpected exception', [session(), balances(new TypeError('example'))], false],
		['successful calls', [session(), balances(), transactions()], false],
	])('after %s: %s', (_case, calls, stopped) => {
		expect(syncRunStopped(calls)).toBe(stopped);
	});
});
