import type {BankConnectionStatus, BankSyncStatus} from '@wisp/contracts';
import ms from 'ms';

export const BANK_CONNECTION_STATUSES = {
	AUTHORIZED: 'AUTHORIZED',
	EXPIRED: 'EXPIRED',
	RUNNING: 'RUNNING',
	PENDING_AUTHORIZATION: 'PENDING_AUTHORIZATION',
	CANCELLED: 'CANCELLED',
	FAILED: 'FAILED',
} as const satisfies {[S in BankConnectionStatus]: S};

export const DESTRUCTIVE_CONNECTION_STATUSES = [
	BANK_CONNECTION_STATUSES.AUTHORIZED,
	BANK_CONNECTION_STATUSES.EXPIRED,
] as const;

export const UNFINISHED_AUTHORIZATION_STATUSES = [
	BANK_CONNECTION_STATUSES.PENDING_AUTHORIZATION,
	BANK_CONNECTION_STATUSES.CANCELLED,
	BANK_CONNECTION_STATUSES.FAILED,
] as const;

export const BANK_SYNC_STATUSES = {
	IDLE: 'IDLE',
	QUEUED: 'QUEUED',
	RUNNING: 'RUNNING',
	SUCCEEDED: 'SUCCEEDED',
	PARTIAL: 'PARTIAL',
	FAILED: 'FAILED',
	RATE_LIMITED: 'RATE_LIMITED',
	EXPIRED: 'EXPIRED',
} as const satisfies {[S in BankSyncStatus]: S};

export const BANK_CONNECTION_PROVIDERS = {
	ENABLE_BANKING: 'enable-banking',
	FILE: 'file',
} as const;

export const FILE_CONNECTION_ASPSP = {name: 'Imported files', country: 'ZZ'} as const;

export const BANKING_DEFAULT_RETRY_AFTER_SECONDS = 6 * 60 * 60;
// apps/api/docs/banking-invariants.md, "Background and foreground sync": the Retry-After cooldown is clamped, so no value retries in a tight loop.
export const BANKING_MIN_RETRY_AFTER_SECONDS = 15 * 60;
export const BANKING_MAX_RETRY_AFTER_SECONDS = 24 * 60 * 60;
export const BANKING_TRANSIENT_RETRY_BASE_MS = 15 * 60 * 1000;
// Enable Banking: its FAQ says many banks serve about 90 days of transactions without the user present, once the
// first hour after authorization has passed. No bank publishes its own limit.
export const BANKING_UNATTENDED_HISTORY_DAYS = 90;
export const BANKING_FOREGROUND_REFRESH_MIN_INTERVAL_MS = 5 * 60 * 1000;

export function resolveDurationMs(value: string, key: string): number {
	const parsed = ms(value as ms.StringValue);
	if (typeof parsed !== 'number' || !Number.isFinite(parsed) || parsed <= 0) {
		throw new Error(`${key} must be a positive duration.`);
	}
	return parsed;
}

export function rateLimitCooldownSeconds(retryAfterSeconds: number | null | undefined): number {
	if (retryAfterSeconds === undefined || retryAfterSeconds === null || !Number.isFinite(retryAfterSeconds)) {
		return BANKING_DEFAULT_RETRY_AFTER_SECONDS;
	}
	return Math.min(BANKING_MAX_RETRY_AFTER_SECONDS, Math.max(BANKING_MIN_RETRY_AFTER_SECONDS, retryAfterSeconds));
}
