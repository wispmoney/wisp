import {addDays} from '../../banking.utils';

/** What an account pays for; it decides the size of its AI allowance. */
export type AiPlan = 'FREE' | 'SUBSCRIBER';

/** How many rows an allowance holds when full, and how many it gets back each day. */
export type AllowanceSize = {max: number; dailyRefill: number};

/** The balance as last written, on the day (Amsterdam time) it was written; null for an account that never used any. */
export type StoredAllowance = {balance: number; updatedOn: string} | null;

/**
 * Until subscription state exists, an account with live bank sync is a subscriber and every other account is free.
 * This is the only place that decides an account's plan.
 */
export function aiPlanOf(account: {bankSyncEnabled: boolean}): AiPlan {
	return account.bankSyncEnabled ? 'SUBSCRIBER' : 'FREE';
}

/**
 * The rows an account may have categorized on `today`: the stored balance plus one daily refill for every day since
 * it was written, never refilled past the maximum. A balance above the maximum (left from a larger plan) is kept until
 * it is used.
 */
export function allowanceOn(stored: StoredAllowance, size: AllowanceSize, today: string): number {
	if (!stored) return size.max;
	if (stored.balance >= size.max) return stored.balance;
	const days = Math.max(0, daysBetween(stored.updatedOn, today));
	return Math.min(size.max, stored.balance + days * size.dailyRefill);
}

/**
 * The day a waiting row fits, for the row at `position` (0 for the newest) among those waiting once today's allowance
 * is used up: each day's refill takes the next newest rows.
 */
export function refillDateFor(position: number, size: AllowanceSize, today: string): string {
	return addDays(today, Math.floor(position / size.dailyRefill) + 1);
}

function daysBetween(from: string, to: string): number {
	return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
