import {calendarDate} from '@wisp/contracts';

export type OwnBalance = {opening: string; closing: string; kind: 'booked' | 'available'};

export type RemovedBankPeriod = {
	from: string | null;
	through: string;
	shown: string | null;
	own: OwnBalance | null;
	removedAt: string;
	holdsCurrent: boolean;
	isBookedOnly?: true;
	shownBy?: {day: string; amount: string};
};

export type CoveredByRemovedBank = RemovedBankPeriod & {from: string};

const DAY = calendarDate();
const AMOUNT = /^-?\d+(\.\d{1,8})?$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function readRemovedBankPeriods(stored: unknown): RemovedBankPeriod[] {
	if (!Array.isArray(stored)) return [];
	return stored
		.map(asRecord)
		.flatMap(({from, through, shown, own, removedAt, holdsCurrent, isBookedOnly, shownBy}) => {
			if (!isDay(through) || !isInstant(removedAt)) return [];
			if (from !== null && (!isDay(from) || from > through)) return [];
			const balances = {shown: isAmount(shown) ? shown : null, own: readOwn(own)};
			const by = asRecord(shownBy);
			const ofCurrent = {
				holdsCurrent: holdsCurrent === true,
				...(isBookedOnly === true && {isBookedOnly: true as const}),
				...(isDay(by.day) && isAmount(by.amount) && {shownBy: {day: by.day, amount: by.amount}}),
			};
			return {from, through, ...balances, removedAt, ...ofCurrent};
		});
}

export function periodsWithPayments(periods: readonly RemovedBankPeriod[]): CoveredByRemovedBank[] {
	return periods.filter((period): period is CoveredByRemovedBank => period.from !== null);
}

export function periodWithCurrent(periods: readonly RemovedBankPeriod[]): RemovedBankPeriod | undefined {
	return periods.find(({holdsCurrent}) => holdsCurrent);
}

export function settledPeriods(periods: readonly RemovedBankPeriod[]): RemovedBankPeriod[] {
	return periods.map((period) => ({...period, holdsCurrent: false}));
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

function periodKey({from, through, shown, own, removedAt}: RemovedBankPeriod): string {
	return JSON.stringify([from, through, shown, own, removedAt]);
}

function readOwn(stored: unknown): OwnBalance | null {
	const {opening, closing, kind} = asRecord(stored);
	return isAmount(opening) && isAmount(closing) && (kind === 'booked' || kind === 'available')
		? {opening, closing, kind}
		: null;
}

function isAmount(value: unknown): value is string {
	return typeof value === 'string' && AMOUNT.test(value);
}

function isInstant(value: unknown): value is string {
	return typeof value === 'string' && INSTANT.test(value);
}

function isDay(value: unknown): value is string {
	return DAY.safeParse(value).success;
}

function asRecord(value: unknown): Record<string, unknown> {
	return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}
