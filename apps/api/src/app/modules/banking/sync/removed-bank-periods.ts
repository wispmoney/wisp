import {calendarDate} from '@wisp/contracts';

export type PeriodBalance = {amount: string; day: string; booked: boolean};

export type SyncedPeriod = {from: string; through: string; balances: PeriodBalance[]};

export type RemovedBankPeriod = SyncedPeriod & {shown: PeriodBalance | null; before: SyncedPeriod | null};

type StoredPeriod = {from: string; through: string; balances?: unknown; shown?: unknown; before?: unknown};

const DAY = calendarDate();
const AMOUNT = /^-?\d+(\.\d{1,8})?$/;

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": an entry that can't be read counts as not stored.
export function readRemovedBankPeriods(stored: unknown): RemovedBankPeriod[] {
	if (!Array.isArray(stored)) return [];
	return stored.filter(isPeriod).map((period) => ({
		...toSyncedPeriod(period),
		shown: isBalance(period.shown) ? period.shown : null,
		before: isPeriod(period.before) ? toSyncedPeriod(period.before) : null,
	}));
}

export function syncedPeriodsOf(removed: readonly RemovedBankPeriod[]): SyncedPeriod[] {
	return removed.flatMap(({before, ...own}) => (before ? [before, own] : [own]));
}

function toSyncedPeriod({from, through, balances}: StoredPeriod): SyncedPeriod {
	return {from, through, balances: Array.isArray(balances) ? balances.filter(isBalance) : []};
}

export function withoutPeriods(
	periods: readonly RemovedBankPeriod[],
	taken: readonly RemovedBankPeriod[],
): RemovedBankPeriod[] {
	const left = [...periods];
	for (const period of taken) {
		const index = left.findLastIndex((other) => isSamePeriod(other, period));
		if (index >= 0) left.splice(index, 1);
	}
	return left;
}

function isSamePeriod(one: RemovedBankPeriod, other: RemovedBankPeriod): boolean {
	return periodKey(one) === periodKey(other);
}

function periodKey(removed: RemovedBankPeriod): string {
	const balanceKey = ({amount, day, booked}: PeriodBalance) => [amount, day, booked];
	const periods = syncedPeriodsOf([removed]).map(({from, through, balances}) => [
		from,
		through,
		...balances.map(balanceKey),
	]);
	return JSON.stringify([removed.shown && balanceKey(removed.shown), ...periods]);
}

function isPeriod(value: unknown): value is StoredPeriod {
	const {from, through} = asRecord(value);
	return isDay(from) && isDay(through) && from <= through;
}

function isBalance(value: unknown): value is PeriodBalance {
	const {amount, day, booked} = asRecord(value);
	return typeof amount === 'string' && AMOUNT.test(amount) && isDay(day) && typeof booked === 'boolean';
}

function isDay(value: unknown): value is string {
	return DAY.safeParse(value).success;
}

function asRecord(value: unknown): Record<string, unknown> {
	return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}
