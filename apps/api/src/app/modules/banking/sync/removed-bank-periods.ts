import {calendarDate} from '@wisp/contracts';

export type RemovedBankPeriod = {
	from: string;
	through: string;
	lastBalance: string | null;
	firstBalance?: string;
	onlyBalance?: true;
};

const DAY = calendarDate();
const AMOUNT = /^-?\d+(\.\d{1,8})?$/;

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": an entry that can't be read counts as not stored.
export function readRemovedBankPeriods(stored: unknown): RemovedBankPeriod[] {
	if (!Array.isArray(stored)) return [];
	return stored.map(asRecord).flatMap(({from, through, lastBalance, firstBalance, onlyBalance}) => {
		if (!isDay(from) || !isDay(through) || from > through) return [];
		return {
			from,
			through,
			lastBalance: isAmount(lastBalance) ? lastBalance : null,
			...(isAmount(firstBalance) && {firstBalance}),
			...(onlyBalance === true && {onlyBalance}),
		};
	});
}

export function periodsWithPayments(periods: readonly RemovedBankPeriod[]): RemovedBankPeriod[] {
	return periods.filter(({onlyBalance}) => !onlyBalance);
}

export function settledPeriods(periods: readonly RemovedBankPeriod[]): RemovedBankPeriod[] {
	return periods.map(({firstBalance: _, ...period}) => period);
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

function periodKey({from, through, lastBalance, onlyBalance}: RemovedBankPeriod): string {
	return JSON.stringify([from, through, lastBalance, onlyBalance]);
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
