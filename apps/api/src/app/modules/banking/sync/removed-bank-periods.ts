export type PeriodBalance = {amount: string; day: string; booked: boolean};

export type RemovedBankPeriod = {from: string; through: string; balance: PeriodBalance | null};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const AMOUNT = /^-?\d+(\.\d{1,8})?$/;

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": an entry that can't be read counts as not stored.
export function readRemovedBankPeriods(stored: unknown): RemovedBankPeriod[] {
	if (!Array.isArray(stored)) return [];
	return stored
		.filter(isPeriod)
		.map(({from, through, balance}) => ({from, through, balance: isBalance(balance) ? balance : null}));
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
	return (
		one.from === other.from &&
		one.through === other.through &&
		one.balance?.amount === other.balance?.amount &&
		one.balance?.day === other.balance?.day &&
		one.balance?.booked === other.balance?.booked
	);
}

function isPeriod(value: unknown): value is {from: string; through: string; balance?: unknown} {
	const {from, through} = asRecord(value);
	return isDay(from) && isDay(through) && from <= through;
}

function isBalance(value: unknown): value is PeriodBalance {
	const {amount, day, booked} = asRecord(value);
	return typeof amount === 'string' && AMOUNT.test(amount) && isDay(day) && typeof booked === 'boolean';
}

function isDay(value: unknown): value is string {
	return typeof value === 'string' && DAY.test(value) && !Number.isNaN(Date.parse(value));
}

function asRecord(value: unknown): Record<string, unknown> {
	return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}
