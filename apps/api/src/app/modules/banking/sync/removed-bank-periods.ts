import {calendarDate} from '@wisp/contracts';

export type RemovedBankPeriod = {from: string; through: string; balance: string | null; untilNewer?: string};

const DAY = calendarDate();
const AMOUNT = /^-?\d+(\.\d{1,8})?$/;

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": an entry that can't be read counts as not stored.
export function readRemovedBankPeriods(stored: unknown): RemovedBankPeriod[] {
	if (!Array.isArray(stored)) return [];
	return stored.map(asRecord).flatMap(({from, through, balance, untilNewer}) => {
		if (!isDay(from) || !isDay(through) || from > through) return [];
		const period = {from, through, balance: isAmount(balance) ? balance : null};
		return [isAmount(untilNewer) ? {...period, untilNewer} : period];
	});
}

export function settledPeriods(periods: readonly RemovedBankPeriod[]): RemovedBankPeriod[] {
	return periods.map(({from, through, balance}) => ({from, through, balance}));
}

export function withoutPeriods(
	periods: readonly RemovedBankPeriod[],
	taken: readonly RemovedBankPeriod[],
): RemovedBankPeriod[] {
	const left = [...periods];
	for (const period of taken) {
		const index = left.findLastIndex((other) => periodKey(other) === periodKey(period));
		if (index >= 0) left.splice(index, 1);
	}
	return left;
}

function periodKey({from, through, balance}: RemovedBankPeriod): string {
	return JSON.stringify([from, through, balance]);
}

function isAmount(value: unknown): value is string {
	return typeof value === 'string' && AMOUNT.test(value);
}

function isDay(value: unknown): value is string {
	return DAY.safeParse(value).success;
}

function asRecord(value: unknown): Record<string, unknown> {
	return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}
