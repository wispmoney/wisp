import {
	BANKING_CONSENT_EXPIRED,
	BANKING_FAILED_SYNC_ERROR,
	BANKING_PARTIAL_SYNC_ERROR,
	BANKING_PERSISTENCE_SYNC_ERROR,
	BANKING_RATE_LIMITED_SYNC_ERROR,
} from './api/constants/banking-messages.constants';
import type {BankConnection} from './bank-connection.entity';
import {
	BankSyncFailure,
	BankSyncRetryCall,
	ProviderFailureClass,
	UNPARSEABLE_TRANSACTIONS_CODE,
	classifyProviderFailure,
	toBankSyncFailure,
} from './bank-sync-failure';
import {
	BANKING_TRANSIENT_RETRY_BASE_MS,
	BANK_CONNECTION_STATUSES,
	BANK_SYNC_STATUSES,
	rateLimitCooldownSeconds,
} from './services/banking-sync.constants';
import {EnableBankingClientError} from './services/enable-banking.client';

/** One provider call of a sync run, as it ended. */
export type SyncCall = {
	kind: BankSyncRetryCall['kind'];
	/** Wisp's bank account id; null for the session read. */
	bankAccountId: string | null;
	/** What the call threw; absent when it succeeded. */
	error?: unknown;
	/** Rows the call returned, including the pages read before a later page failed. */
	transactionsReceived?: number;
	/** Rows the provider sent that could not be read, so were not imported. */
	unparseableTransactions?: number;
};

/** What a run has seen so far: its provider calls in order, and an exception that ended the fetch early. */
export type SyncRunEvidence = {
	calls: readonly SyncCall[];
	fetchError?: unknown;
};

export type SyncRateLimit = {
	source: 'enable-banking';
	retryAfterSeconds: number;
};

type SyncRunStatus =
	typeof BANK_SYNC_STATUSES.SUCCEEDED | typeof BANK_SYNC_STATUSES.PARTIAL | typeof BANK_SYNC_STATUSES.FAILED;

export type PreviousSyncState = Pick<
	BankConnection,
	'status' | 'lastSyncedAt' | 'syncStatus' | 'nextSyncAt' | 'syncFailureCount' | 'syncRetryCalls'
>;

export type SyncTiming = {
	finishedAt: Date;
	backgroundIntervalMs: number;
};

export type SyncRunUpdate = {status: SyncRunStatus; errorMessage: string | null; failures: BankSyncFailure[]};

type SyncSchedule = Pick<
	BankConnection,
	'nextSyncAt' | 'syncStartedAt' | 'syncStatus' | 'syncFailureCount' | 'syncRetryCalls'
>;

/** What the connection does next once a run ends. */
type NextSync =
	| {kind: 'expired'}
	| {kind: 'cooldown'; retryAfterSeconds: number}
	| {kind: 'interval'; syncStatus: SyncRunStatus; failed: boolean}
	| {kind: 'backoff'; syncStatus: SyncRunStatus; retryCalls: BankSyncRetryCall[] | null}
	| {kind: 'restore'};

/**
 * The one schedule rule for every way a run ends. A failure counts toward the backoff; an ended session or a rate
 * limit leaves the count as it was, and success clears it. A cancelled refresh restores the schedule it found.
 */
function schedule(previous: PreviousSyncState, next: NextSync, timing: SyncTiming): SyncSchedule {
	const previousFailureCount = Number.isFinite(previous.syncFailureCount) ? previous.syncFailureCount : 0;
	const at = (ms: number) => new Date(timing.finishedAt.getTime() + ms);
	switch (next.kind) {
		case 'restore':
			return {
				nextSyncAt: previous.nextSyncAt,
				syncStartedAt: null,
				// A taken-over RUNNING row was an interrupted run, not a state to return to.
				syncStatus:
					previous.syncStatus === BANK_SYNC_STATUSES.RUNNING
						? BANK_SYNC_STATUSES.FAILED
						: previous.syncStatus,
				syncFailureCount: previousFailureCount,
				syncRetryCalls: previous.syncRetryCalls,
			};
		case 'expired':
			return {...EXPIRED_SCHEDULE, syncFailureCount: previousFailureCount, syncRetryCalls: null};
		case 'cooldown':
			return {
				nextSyncAt: at(next.retryAfterSeconds * 1000),
				syncStartedAt: null,
				syncStatus: BANK_SYNC_STATUSES.RATE_LIMITED,
				syncFailureCount: previousFailureCount,
				syncRetryCalls: null,
			};
		case 'interval':
			return {
				nextSyncAt: at(timing.backgroundIntervalMs),
				syncStartedAt: null,
				syncStatus: next.syncStatus,
				syncFailureCount: next.failed ? previousFailureCount + 1 : 0,
				syncRetryCalls: null,
			};
		case 'backoff': {
			const syncFailureCount = previousFailureCount + 1;
			return {
				nextSyncAt: at(
					Math.min(
						timing.backgroundIntervalMs,
						BANKING_TRANSIENT_RETRY_BASE_MS * 2 ** (syncFailureCount - 1),
					),
				),
				syncStartedAt: null,
				syncStatus: next.syncStatus,
				syncFailureCount,
				syncRetryCalls: next.retryCalls,
			};
		}
	}
}

const EXPIRED_SCHEDULE = {
	nextSyncAt: null,
	syncStartedAt: null,
	syncStatus: BANK_SYNC_STATUSES.EXPIRED,
} as const satisfies Partial<SyncSchedule>;

/** The connection update when its consent ran out before the run could start. */
export function consentExpiredConnectionUpdate() {
	return {status: BANK_CONNECTION_STATUSES.EXPIRED, lastSyncError: BANKING_CONSENT_EXPIRED, ...EXPIRED_SCHEDULE};
}

/** How a call that threw affects the run: an exception that is not a provider error is `unexpected`. */
type SyncCallFailureClass = ProviderFailureClass | 'unexpected';

export function syncCallFailureClass(error: unknown): SyncCallFailureClass {
	return error instanceof EnableBankingClientError ? classifyProviderFailure(error) : 'unexpected';
}

const STOPPING_CLASSES: ReadonlySet<SyncCallFailureClass> = new Set([
	'session_ended',
	'rate_limited',
	'application_auth',
]);

/** An ended session, a rate limit or a refusal of Wisp's own application stops the run's remaining calls. */
export function syncRunStopped(calls: readonly SyncCall[]): boolean {
	return calls.some((call) => call.error !== undefined && STOPPING_CLASSES.has(syncCallFailureClass(call.error)));
}

/** The stored order: each call's own failure, then its unreadable rows, then the exception that ended the fetch. */
function runFailures(evidence: SyncRunEvidence): BankSyncFailure[] {
	const failures = evidence.calls.flatMap((call): BankSyncFailure[] => [
		...(call.error === undefined ? [] : [toBankSyncFailure(call.error, call.kind, call.bankAccountId)]),
		...(call.unparseableTransactions
			? [
					{
						kind: 'transactions' as const,
						bankAccountId: call.bankAccountId,
						code: UNPARSEABLE_TRANSACTIONS_CODE,
						httpStatus: null,
						retryAfter: false,
						droppedTransactions: call.unparseableTransactions,
					},
				]
			: []),
	]);
	if (evidence.fetchError !== undefined) failures.push(toBankSyncFailure(evidence.fetchError, 'internal'));
	return failures;
}

export type SyncRunOutcome = {
	run: SyncRunUpdate;
	rateLimit: SyncRateLimit | null;
	connection: Pick<BankConnection, 'status' | 'lastSyncedAt' | 'lastSyncError'> & SyncSchedule;
};

type FailedCall = {call: SyncCall; failureClass: SyncCallFailureClass};

/** What a run's calls established: the facts every outcome rule below reads. */
type RunFacts = {
	failures: BankSyncFailure[];
	failedCalls: FailedCall[];
	succeededSomewhere: boolean;
	connectionExpired: boolean;
	rateLimit: SyncRateLimit | null;
	/** Wisp's own credentials, an unexpected exception or a fetch that threw: only a full sync can retry them. */
	fullRetry: boolean;
};

function findRunFacts(evidence: SyncRunEvidence): RunFacts {
	// An exception that ended the fetch discards what the calls brought, so nothing of the run succeeded.
	const calls = evidence.fetchError === undefined ? evidence.calls : [];
	const failedCalls = calls.flatMap((call): FailedCall[] =>
		call.error === undefined ? [] : [{call, failureClass: syncCallFailureClass(call.error)}],
	);
	const hasClass = (failureClass: SyncCallFailureClass) =>
		failedCalls.some((failed) => failed.failureClass === failureClass);
	return {
		failures: runFailures(evidence),
		failedCalls,
		succeededSomewhere: calls.some((call) => call.error === undefined || (call.transactionsReceived ?? 0) > 0),
		connectionExpired: hasClass('session_ended'),
		rateLimit: runRateLimit(failedCalls),
		fullRetry: evidence.fetchError !== undefined || hasClass('application_auth') || hasClass('unexpected'),
	};
}

/** The first rate limit stops the run, so it is the only one. */
function runRateLimit(failedCalls: FailedCall[]): SyncRateLimit | null {
	const error = failedCalls.find((failed) => failed.failureClass === 'rate_limited')?.call.error;
	if (!(error instanceof EnableBankingClientError)) return null;
	return {source: 'enable-banking', retryAfterSeconds: rateLimitCooldownSeconds(error.retryAfterSeconds)};
}

function runStatus(facts: RunFacts): SyncRunStatus {
	if (!facts.failures.length) return BANK_SYNC_STATUSES.SUCCEEDED;
	if (facts.succeededSomewhere) return BANK_SYNC_STATUSES.PARTIAL;
	return BANK_SYNC_STATUSES.FAILED;
}

function runMessage(facts: RunFacts, status: SyncRunStatus): string | null {
	if (facts.connectionExpired) return BANKING_CONSENT_EXPIRED;
	if (facts.rateLimit) return BANKING_RATE_LIMITED_SYNC_ERROR;
	if (status === BANK_SYNC_STATUSES.PARTIAL) return BANKING_PARTIAL_SYNC_ERROR;
	if (status === BANK_SYNC_STATUSES.FAILED) return BANKING_FAILED_SYNC_ERROR;
	return null;
}

function nextSync(facts: RunFacts, status: SyncRunStatus, targeted: boolean): NextSync {
	if (facts.connectionExpired) return {kind: 'expired'};
	if (facts.rateLimit) return {kind: 'cooldown', retryAfterSeconds: facts.rateLimit.retryAfterSeconds};
	if (status === BANK_SYNC_STATUSES.SUCCEEDED) return {kind: 'interval', syncStatus: status, failed: false};
	if (facts.fullRetry) return {kind: 'backoff', syncStatus: status, retryCalls: null};
	const retryCalls = facts.failedCalls
		.filter((failed) => failed.failureClass === 'failed')
		.map(({call}): BankSyncRetryCall => ({kind: call.kind, bankAccountId: call.bankAccountId}));
	// A call that failed again in its own retry, or a failure no retry can fix (unreadable rows), waits for the next
	// ordinary sync instead of spending more of the bank's daily allowance.
	if (targeted || !retryCalls.length) return {kind: 'interval', syncStatus: status, failed: true};
	return {kind: 'backoff', syncStatus: status, retryCalls};
}

export function decideSyncRunOutcome(
	evidence: SyncRunEvidence,
	targeted: boolean,
	previous: PreviousSyncState,
	timing: SyncTiming,
): SyncRunOutcome {
	const facts = findRunFacts(evidence);
	const status = runStatus(facts);
	const errorMessage = runMessage(facts, status);
	return {
		run: {status, errorMessage, failures: facts.failures},
		rateLimit: facts.rateLimit,
		connection: {
			status: facts.connectionExpired ? BANK_CONNECTION_STATUSES.EXPIRED : previous.status,
			lastSyncedAt: status === BANK_SYNC_STATUSES.FAILED ? previous.lastSyncedAt : timing.finishedAt,
			lastSyncError: errorMessage,
			...schedule(previous, nextSync(facts, status, targeted), timing),
		},
	};
}

/** A foreground refresh the user cancelled before it saved: the run fails and the automatic schedule stays. */
export function decideCancelledRunOutcome(evidence: SyncRunEvidence, previous: PreviousSyncState, timing: SyncTiming) {
	const run: SyncRunUpdate = {
		status: BANK_SYNC_STATUSES.FAILED,
		errorMessage: BANKING_FAILED_SYNC_ERROR,
		failures: [
			...runFailures(evidence),
			{kind: 'cancelled', bankAccountId: null, code: 'request_aborted', httpStatus: null, retryAfter: false},
		],
	};
	// The failure count and retry calls are the stored ones already, so only the schedule is written back.
	const {nextSyncAt, syncStartedAt, syncStatus} = schedule(previous, {kind: 'restore'}, timing);
	return {run, connection: {nextSyncAt, syncStartedAt, syncStatus}};
}

/** A run that could not finish saving, whatever stopped it. */
export function decideUnsavedRun(evidence: SyncRunEvidence, error: unknown): SyncRunUpdate {
	return {
		status: BANK_SYNC_STATUSES.FAILED,
		errorMessage: BANKING_PERSISTENCE_SYNC_ERROR,
		failures: [...runFailures(evidence), toBankSyncFailure(error, 'internal')],
	};
}

/** The connection an unsaved run still owns retries the full sync after the backoff. */
export function unsavedRunConnectionUpdate(previous: PreviousSyncState, timing: SyncTiming) {
	return {
		lastSyncError: BANKING_PERSISTENCE_SYNC_ERROR,
		...schedule(previous, {kind: 'backoff', syncStatus: BANK_SYNC_STATUSES.FAILED, retryCalls: null}, timing),
	};
}
