import Redis from 'ioredis';
import {createHash} from 'node:crypto';

import {Account} from '@modules/account/account.entity';

/** Emailed tokens and codes are stored and looked up by this hash, so Redis never holds a usable one. */
export function hashSecret(secret: string) {
	return createHash('sha256').update(secret).digest('hex');
}

/** Redis key of an account's pending email change; one per account, so a new request replaces the last. */
export function emailChangeKey(prefix: string, accountId: Account['id']) {
	return `${prefix}:change:${accountId}`;
}

/** Redis hash of an account's signup code and its wrong attempts; one per account, so a resend replaces it. */
export function signupCodeKey(prefix: string, accountId: Account['id']) {
	return `${prefix}:signup:${accountId}`;
}

/** Redis sorted set of when the account was last sent a new signup code, for the resend limits. */
export function signupCodeSendsKey(prefix: string, accountId: Account['id']) {
	return `${prefix}:signup-sends:${accountId}`;
}

export function passwordResetAccountKey(prefix: string, accountId: Account['id']) {
	return `${prefix}:account:${accountId}`;
}

export function passwordResetTokenKey(prefix: string, tokenHash: string) {
	return `${prefix}:token:${tokenHash}`;
}

export async function revokePasswordResetToken(redis: Redis, prefix: string, accountId: Account['id']) {
	const tokenHash = await redis.getdel(passwordResetAccountKey(prefix, accountId));
	if (tokenHash) await redis.del(passwordResetTokenKey(prefix, tokenHash));
}

/** Redis key of an account's unfinished two-factor setup: the new secret, encrypted, until the app's first code. */
export function twoFactorSetupKey(prefix: string, accountId: Account['id']) {
	return `${prefix}:two-factor-setup:${accountId}`;
}

/** Every per-account key under the email verification prefix; the password reset link has its own prefix. */
export function accountCodeKeys(prefix: string, accountId: Account['id']) {
	return [
		signupCodeKey(prefix, accountId),
		signupCodeSendsKey(prefix, accountId),
		emailChangeKey(prefix, accountId),
		twoFactorSetupKey(prefix, accountId),
	];
}
