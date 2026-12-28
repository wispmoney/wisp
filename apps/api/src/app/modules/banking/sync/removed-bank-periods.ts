import {calendarDate} from '@wisp/contracts';

import type {HeldPending} from '../transactions/imported-row-records';

export type StoredBalance = {amount: string; holds: HeldPending; kind: 'booked' | 'available'};

export type RemovedBankPeriod = {
	from: string | null;
	through: string;
	shown: StoredBalance | null;
	settled: StoredBalance | null;
	removedAt: string;
	holdsCurrent: boolean;
};

export type CoveredByRemovedBank = RemovedBankPeriod & {from: string};

const DAY = calendarDate();
const AMOUNT = /^-?\d+(\.\d{1,8})?$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function readRemovedBankPeriods(stored: unknown): RemovedBankPeriod[] {
	if (!Array.isArray(stored)) return [];
	return stored.map(asRecord).flatMap(({from, through, shown, settled, removedAt, holdsCurrent}) => {
		if (!isDay(through) || !isInstant(removedAt)) return [];
		if (from !== null && (!isDay(from) || from > through)) return [];
		const balances = {shown: readBalance(shown), settled: readBalance(settled)};
		return {from, through, ...balances, removedAt, holdsCurrent: holdsCurrent === true};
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

function periodKey({from, through, shown, settled, removedAt}: RemovedBankPeriod): string {
	return JSON.stringify([from, through, shown, settled, removedAt]);
}

function readBalance(stored: unknown): StoredBalance | null {
	const {amount, holds, kind} = asRecord(stored);
	return isAmount(amount) && isHeldPending(holds) && (kind === 'booked' || kind === 'available')
		? {amount, holds, kind}
		: null;
}

function isHeldPending(value: unknown): value is HeldPending {
	return value === 'all' || (Array.isArray(value) && value.every((id) => typeof id === 'string'));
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
