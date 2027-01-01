import {EntityManager, IsNull, Not} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';

import {Account} from './account.entity';

export const USE_IS_SAVED_EVERY_MS = 60_000;

export const IS_DEMO = {demoLastUsedAt: Not(IsNull())};

export function isDemo({demoLastUsedAt}: Pick<Account, 'demoLastUsedAt'>): boolean {
	return Boolean(demoLastUsedAt);
}

export const newDemo = (now: Date, timeZone: string): Partial<Account> => ({
	email: null,
	password: null,
	demoLastUsedAt: now,
	isEmailVerified: true,
	notCounted: true,
	bankSyncEnabled: false,
	aiCategorizationEnabled: false,
	importReminderStep: false,
	timeZone,
});

export const isDemoSql = (account: string) => `${account}."demoLastUsedAt" IS NOT NULL`;

export function isDemoUseDue({demoLastUsedAt}: Pick<Account, 'demoLastUsedAt'>, now: Date): boolean {
	return demoLastUsedAt != null && now.getTime() - demoLastUsedAt.getTime() >= USE_IS_SAVED_EVERY_MS;
}

export async function recordDemoUse(manager: EntityManager, accountId: string, now: Date): Promise<void> {
	await manager.getRepository(Account).update({id: accountId, ...IS_DEMO}, {...KEEP_UPDATED_AT, demoLastUsedAt: now});
}
