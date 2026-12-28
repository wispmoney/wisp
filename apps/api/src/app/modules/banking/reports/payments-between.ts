import {addDays} from '@core/time/days';

import type {HeldPending} from '../transactions/imported-row-records';

export type PendingPayment = {id: string; bookedOn: string | null};

export type StoredPayments = {day: string; units: bigint; pending: PendingPayment | null; storedAt: string};

type UnsentUnits = {listed: bigint; unlisted: bigint; lastUnlisted: string | null};

type Period = {from: string; through: string};

export type Payments = {
	between: (after: string, through: string, holds: HeldPending) => bigint;
	sentBetween: (after: string, through: string, holds: HeldPending, sentBy: string) => bigint;
	bookedBetween: (after: string, through: string) => bigint;
	pendingBookedBy: (day: string) => readonly string[];
	pendingMadeBetween: (after: string, through: string) => readonly string[];
	pendingIn: (period: Period) => bigint;
	lateOn: (day: string, sentBy: string) => bigint;
	unsentIn: (period: Period, sentBy: string) => UnsentUnits;
};

export function paymentsOf(rows: readonly StoredPayments[]): Payments {
	const sum = (among: readonly StoredPayments[]) => among.reduce((total, {units}) => total + units, 0n);
	const inside = (after: string, through: string) => rows.filter(({day}) => day > after && day <= through);
	const isHeld = ({pending}: StoredPayments, holds: HeldPending) =>
		!pending || holds === 'all' || holds.includes(pending.id);
	const idsOf = (among: readonly StoredPayments[]) => among.flatMap(({pending}) => pending?.id ?? []);
	return {
		between: (after, through, holds) => sum(inside(after, through).filter((row) => isHeld(row, holds))),
		sentBetween: (after, through, holds, sentBy) =>
			sum(inside(after, through).filter((row) => row.storedAt <= sentBy && isHeld(row, holds))),
		bookedBetween: (after, through) =>
			sum(
				rows.filter(({day, pending}) => {
					const bookedOn = pending ? pending.bookedOn : day;
					return bookedOn !== null && bookedOn > after && bookedOn <= through;
				}),
			),
		pendingBookedBy: (day) =>
			idsOf(rows.filter(({pending}) => pending !== null && pending.bookedOn !== null && pending.bookedOn <= day)),
		pendingMadeBetween: (after, through) => idsOf(inside(after, through)),
		pendingIn: ({from, through}) => sum(inside(addDays(from, -1), through).filter(({pending}) => pending)),
		lateOn: (on, sentBy) =>
			sum(rows.filter(({day, pending, storedAt}) => day === on && !pending && storedAt > sentBy)),
		unsentIn: ({from, through}, sentBy) => {
			const made = inside(addDays(from, -1), through);
			const listed = made.filter(({pending, storedAt}) =>
				pending ? pending.bookedOn !== null && pending.bookedOn <= through : storedAt > sentBy,
			);
			const unlisted = made.filter(({pending}) => pending?.bookedOn === null);
			const lastUnlisted = unlisted.reduce<string | null>(
				(last, {day}) => (last && last > day ? last : day),
				null,
			);
			return {listed: sum(listed), unlisted: sum(unlisted), lastUnlisted};
		},
	};
}
