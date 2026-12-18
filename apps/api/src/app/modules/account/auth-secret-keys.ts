import Redis from 'ioredis';
import {createHash} from 'node:crypto';

import {Account} from '@modules/account/account.entity';

export function hashSecret(secret: string) {
	return createHash('sha256').update(secret).digest('hex');
}

export function emailChangeKey(prefix: string, accountId: Account['id']) {
	return `${prefix}:change:${accountId}`;
}

export function signupCodeKey(prefix: string, accountId: Account['id']) {
	return `${prefix}:signup:${accountId}`;
}

export function signupCodeSendsKey(prefix: string, email: Account['email']) {
	return `${prefix}:signup-sends:${hashSecret(email)}`;
}

export function addressInUseNoticesKey(prefix: string, email: Account['email']) {
	return `${prefix}:address-in-use-notices:${hashSecret(email)}`;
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

export function twoFactorSetupKey(prefix: string, accountId: Account['id']) {
	return `${prefix}:two-factor-setup:${accountId}`;
}

export function accountCodeKeys(prefix: string, accountId: Account['id']) {
	return [signupCodeKey(prefix, accountId), emailChangeKey(prefix, accountId), twoFactorSetupKey(prefix, accountId)];
}
