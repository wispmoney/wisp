import Redis from 'ioredis';

import {ConfigurationService} from '@core/config/config.service';
import {sessionGenerationKey} from '@core/session/session.service';
import {Account} from '@modules/account/account.entity';
import {bankAuthorizationAccountIndexKey} from '@modules/banking/connections/banking-authorization-state.service';

import {
	emailChangeKey,
	passwordResetAccountKey,
	passwordResetTokenKey,
	signupCodeKey,
	twoFactorSetupKey,
} from './auth-secret-keys';

type Configuration = Pick<ConfigurationService, 'get'>;

type AccountRedisKey = {
	key(config: Configuration, accountId: Account['id']): string;
	dependentKeys?(redis: Redis, key: string, config: Configuration): Promise<string[]>;
};

const ACCOUNT_REDIS_KEYS = {
	signupCode: {key: (config, accountId) => signupCodeKey(config.get('EMAIL_VERIFICATION_REDIS_KEY'), accountId)},
	emailChange: {key: (config, accountId) => emailChangeKey(config.get('EMAIL_VERIFICATION_REDIS_KEY'), accountId)},
	twoFactorSetup: {
		key: (config, accountId) => twoFactorSetupKey(config.get('EMAIL_VERIFICATION_REDIS_KEY'), accountId),
	},
	passwordReset: {
		key: (config, accountId) => passwordResetAccountKey(config.get('PASSWORD_RESET_REDIS_KEY'), accountId),
		dependentKeys: async (redis, key, config) => {
			const tokenHash = await redis.get(key);
			return tokenHash ? [passwordResetTokenKey(config.get('PASSWORD_RESET_REDIS_KEY'), tokenHash)] : [];
		},
	},
	sessionGeneration: {key: (config, accountId) => sessionGenerationKey(config.get('SESSION_REDIS_KEY'), accountId)},
	bankAuthorizations: {
		key: (_config, accountId) => bankAuthorizationAccountIndexKey(accountId),
		dependentKeys: (redis, key) => redis.smembers(key),
	},
} satisfies Record<string, AccountRedisKey>;

type AccountRedisKeyName = keyof typeof ACCOUNT_REDIS_KEYS;

export function accountRedisKeys(config: Configuration, accountId: Account['id']): Record<AccountRedisKeyName, string> {
	const names = Object.keys(ACCOUNT_REDIS_KEYS) as AccountRedisKeyName[];
	return Object.fromEntries(names.map((name) => [name, ACCOUNT_REDIS_KEYS[name].key(config, accountId)])) as Record<
		AccountRedisKeyName,
		string
	>;
}

export async function removeAccountRedisKeys(redis: Redis, config: Configuration, accountId: Account['id']) {
	const entries: AccountRedisKey[] = Object.values(ACCOUNT_REDIS_KEYS);
	const keys = entries.map((entry) => entry.key(config, accountId));
	const dependents = await Promise.allSettled(
		entries.map((entry, index) => entry.dependentKeys?.(redis, keys[index], config) ?? Promise.resolve([])),
	);
	await redis.del(...keys, ...dependents.flatMap((found) => (found.status === 'fulfilled' ? found.value : [])));
	const failed = dependents.find((found) => found.status === 'rejected');
	if (failed) throw failed.reason;
}
