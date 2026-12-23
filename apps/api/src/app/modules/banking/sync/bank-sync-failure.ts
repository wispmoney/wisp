import {safeErrorName} from '@core/errors/safe-error-name';
import {WispError} from '@core/errors/wisp.error';

import {EnableBankingClientError} from './enable-banking.client';

export type BankSyncFailure = {
	kind: 'session' | 'balances' | 'transactions' | 'internal' | 'cancelled' | 'interrupted';
	bankAccountId: string | null;
	code: string;
	httpStatus: number | null;
	retryAfter: boolean;
	droppedTransactions?: number;
};

export type BankSyncRetryCall = {
	kind: 'session' | 'balances' | 'transactions';
	bankAccountId: string | null;
};

export const UNPARSEABLE_TRANSACTIONS_CODE = 'unparseable_transactions';
export const INTERRUPTED_SYNC_CODE = 'sync_interrupted';

// Enable Banking: error codes (API reference, `ErrorCode`) meaning the session no longer grants access.
const SESSION_ENDED_CODES = new Set(['CLOSED_SESSION', 'EXPIRED_SESSION', 'REVOKED_SESSION', 'SESSION_DOES_NOT_EXIST']);
const WISP_SESSION_ENDED_CODE = 'PROVIDER_SESSION_NOT_AUTHORIZED';
// Enable Banking: error codes for rate limits.
const RATE_LIMIT_CODES = new Set(['ASPSP_RATE_LIMIT_EXCEEDED']);
// Enable Banking: error codes refusing Wisp's application credentials (JWT, key, clock or allowed IP), not the session.
const APPLICATION_AUTH_CODES = new Set(['AUTHORIZATION_NOT_PROVIDED', 'UNAUTHORIZED_ACCESS', 'UNAUTHORIZED_IP']);
const WISP_APPLICATION_AUTH_CODE = 'PROVIDER_AUTHENTICATION_FAILED';

const WISP_CLIENT_CODES = new Set([
	'banking_integration_disabled',
	'invalid_provider_response',
	'provider_authentication_failed',
	'provider_pagination_limit_exceeded',
	'provider_pagination_loop',
	'provider_request_failed',
	'provider_response_unreadable',
	'provider_session_not_authorized',
	'provider_unreachable',
]);
const PROVIDER_CODE_SHAPE = /^[A-Z][A-Z0-9_]{1,63}$/;

export type ProviderFailureClass = 'session_ended' | 'rate_limited' | 'application_auth' | 'failed';

export function classifyProviderFailure(error: unknown): ProviderFailureClass {
	if (!(error instanceof EnableBankingClientError)) return 'failed';
	const code = error.code
		.trim()
		.toUpperCase()
		.replace(/[\s-]+/g, '_');
	if (SESSION_ENDED_CODES.has(code) || code === WISP_SESSION_ENDED_CODE) return 'session_ended';
	if (error.providerStatus === 429 || RATE_LIMIT_CODES.has(code)) return 'rate_limited';
	if (error.providerStatus === 401 || APPLICATION_AUTH_CODES.has(code) || code === WISP_APPLICATION_AUTH_CODE)
		return 'application_auth';
	return 'failed';
}

// Enable Banking: an error's code field can hold free text.
export function providerErrorCode(error: EnableBankingClientError): string {
	if (WISP_CLIENT_CODES.has(error.code) || PROVIDER_CODE_SHAPE.test(error.code)) return error.code;
	return `provider_${classifyProviderFailure(error)}`;
}

export function toBankSyncFailure(
	error: unknown,
	kind: BankSyncFailure['kind'],
	bankAccountId: string | null = null,
): BankSyncFailure {
	if (error instanceof EnableBankingClientError) {
		return {
			kind,
			bankAccountId,
			code: providerErrorCode(error),
			httpStatus: error.providerStatus ?? null,
			retryAfter: error.retryAfterPresent,
		};
	}
	return {
		kind,
		bankAccountId,
		code: error instanceof WispError ? error.code : safeErrorName(error),
		httpStatus: null,
		retryAfter: false,
	};
}

export function describeBankSyncFailures(failures: readonly BankSyncFailure[]): string {
	return failures
		.map((failure) =>
			[
				failure.bankAccountId ? `${failure.kind}[${failure.bankAccountId}]` : failure.kind,
				failure.code,
				...(failure.httpStatus ? [`HTTP ${failure.httpStatus}`] : []),
				...(failure.retryAfter ? ['Retry-After'] : []),
				...(failure.droppedTransactions ? [`dropped ${failure.droppedTransactions}`] : []),
			].join(' '),
		)
		.join(', ');
}

export function safeErrorStack(error: unknown): string {
	const name = safeErrorName(error);
	if (!(error instanceof Error) || typeof error.stack !== 'string') return name;
	const messageEnd = error.message ? error.stack.indexOf(error.message) : -1;
	if (error.message && messageEnd < 0) return name;
	const frames = (
		messageEnd < 0
			? error.stack.slice(error.stack.indexOf('\n') + 1)
			: error.stack.slice(messageEnd + error.message.length)
	)
		.split('\n')
		.filter((line) => /^\s+at /.test(line));
	return [name, ...frames].join('\n');
}
