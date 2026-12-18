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

export type SyncCall = {
	kind: BankSyncRetryCall['kind'];
	bankAccountId: string | null;
	error?: unknown;
	transactionsReceived?: number;
	unparseableTransactions?: number;
};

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

type NextSync =
	| {kind: 'expired'}
	| {kind: 'cooldown'; retryAfterSeconds: number}
	| {kind: 'interval'; syncStatus: SyncRunStatus; failed: boolean}
	| {kind: 'backoff'; syncStatus: SyncRunStatus; retryCalls: BankSyncRetryCall[] | null}
	| {kind: 'restore'};

function schedule(previous: PreviousSyncState, next: NextSync, timing: SyncTiming): SyncSchedule {
	const previousFailureCount = Number.isFinite(previous.syncFailureCount) ? previous.syncFailureCount : 0;
	const at = (ms: number) => new Date(timing.finishedAt.getTime() + ms);
	switch (next.kind) {
		case 'restore':
			return {
				nextSyncAt: previous.nextSyncAt,
				syncStartedAt: null,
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

export function consentExpiredConnectionUpdate() {
	return {status: BANK_CONNECTION_STATUSES.EXPIRED, lastSyncError: BANKING_CONSENT_EXPIRED, ...EXPIRED_SCHEDULE};
}

type SyncCallFailureClass = ProviderFailureClass | 'unexpected';

export function syncCallFailureClass(error: unknown): SyncCallFailureClass {
	return error instanceof EnableBankingClientError ? classifyProviderFailure(error) : 'unexpected';
}

const STOPPING_CLASSES: ReadonlySet<SyncCallFailureClass> = new Set([
	'session_ended',
	'rate_limited',
	'application_auth',
]);

export function syncRunStopped(calls: readonly SyncCall[]): boolean {
	return calls.some((call) => call.error !== undefined && STOPPING_CLASSES.has(syncCallFailureClass(call.error)));
}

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

type RunFacts = {
	failures: BankSyncFailure[];
	failedCalls: FailedCall[];
	succeededSomewhere: boolean;
	connectionExpired: boolean;
	rateLimit: SyncRateLimit | null;
	fullRetry: boolean;
};

function findRunFacts(evidence: SyncRunEvidence): RunFacts {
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

export function decideCancelledRunOutcome(evidence: SyncRunEvidence, previous: PreviousSyncState, timing: SyncTiming) {
	const run: SyncRunUpdate = {
		status: BANK_SYNC_STATUSES.FAILED,
		errorMessage: BANKING_FAILED_SYNC_ERROR,
		failures: [
			...runFailures(evidence),
			{kind: 'cancelled', bankAccountId: null, code: 'request_aborted', httpStatus: null, retryAfter: false},
		],
	};
	const {nextSyncAt, syncStartedAt, syncStatus} = schedule(previous, {kind: 'restore'}, timing);
	return {run, connection: {nextSyncAt, syncStartedAt, syncStatus}};
}

export function decideUnsavedRun(evidence: SyncRunEvidence, error: unknown): SyncRunUpdate {
	return {
		status: BANK_SYNC_STATUSES.FAILED,
		errorMessage: BANKING_PERSISTENCE_SYNC_ERROR,
		failures: [...runFailures(evidence), toBankSyncFailure(error, 'internal')],
	};
}

export function unsavedRunConnectionUpdate(previous: PreviousSyncState, timing: SyncTiming) {
	return {
		lastSyncError: BANKING_PERSISTENCE_SYNC_ERROR,
		...schedule(previous, {kind: 'backoff', syncStatus: BANK_SYNC_STATUSES.FAILED, retryCalls: null}, timing),
	};
}
