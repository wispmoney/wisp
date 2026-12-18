import {addDays} from '../../banking.utils';

export type AiPlan = 'FREE' | 'SUBSCRIBER';

export type AllowanceSize = {max: number; dailyRefill: number};

export type StoredAllowance = {balance: number; updatedOn: string} | null;

export function aiPlanOf(account: {bankSyncEnabled: boolean}): AiPlan {
	return account.bankSyncEnabled ? 'SUBSCRIBER' : 'FREE';
}

export function allowanceOn(stored: StoredAllowance, size: AllowanceSize, today: string): number {
	if (!stored) return size.max;
	const days = Math.max(0, daysBetween(stored.updatedOn, today));
	return Math.min(size.max, stored.balance + days * size.dailyRefill);
}

export function refillDateFor(position: number, size: AllowanceSize, today: string): string {
	return addDays(today, Math.floor(position / size.dailyRefill) + 1);
}

function daysBetween(from: string, to: string): number {
	return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
