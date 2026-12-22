import {addDays} from '@modules/banking/banking.utils';
import type {RecurringCandidate} from '@modules/banking/recurring/recurring-series-detection';

let nextId = 0;

export function payment(date: string, amount: string, overrides: Partial<RecurringCandidate> = {}): RecurringCandidate {
	const cents = BigInt(Math.round(Number(amount) * 100));
	return {
		id: `row-${String(++nextId).padStart(4, '0')}`,
		bankAccountId: 'account-1',
		date,
		merchantKey: 'EXPENSE:example gym',
		currency: 'EUR',
		amountCents: cents,
		baseAmountCents: cents,
		name: 'Example Gym',
		category: 'HEALTH',
		...overrides,
	};
}

export function monthly(day: number, months: string[], amount: string, overrides: Partial<RecurringCandidate> = {}) {
	return months.map((month) => payment(`${month}-${String(day).padStart(2, '0')}`, amount, overrides));
}

export const MAY_TO_OCT = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'];

export function isoMonth(year: number, month: number, day: number): string {
	return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

export function soonAfter(date: string): string {
	return addDays(date, 3);
}
