import type {HeldPending} from '../transactions/imported-row-records';

type PendingPayment = {id: string; bookedOn: string | null};

export type StoredPayments = {day: string; units: bigint; pending: PendingPayment | null; isFromFile: boolean};

export type Payments = {
	between: (after: string, through: string, holds: HeldPending) => bigint;
	bookedBetween: (after: string, through: string) => bigint;
	sentBetween: (after: string, through: string, holds: HeldPending) => bigint;
	pendingBookedBy: (day: string) => readonly string[];
	pendingMadeBetween: (after: string, through: string) => readonly string[];
	pendingBookedOn: readonly string[];
};

export function paymentsOf(rows: readonly StoredPayments[]): Payments {
	const sum = (among: readonly StoredPayments[]) => among.reduce((total, {units}) => total + units, 0n);
	const made = (after: string, through: string, holds: HeldPending) =>
		rows.filter(
			({day, pending}) =>
				day > after && day <= through && (!pending || holds === 'all' || holds.includes(pending.id)),
		);
	const bookedOn = ({day, pending}: StoredPayments) => (pending ? pending.bookedOn : day);
	const booked = (after: string, through: string) =>
		rows.filter((row) => {
			const day = bookedOn(row);
			return day !== null && day > after && day <= through;
		});
	const idsOf = (among: readonly StoredPayments[]) => among.flatMap(({pending}) => pending?.id ?? []);
	return {
		between: (after, through, holds) => sum(made(after, through, holds)),
		bookedBetween: (after, through) => sum(booked(after, through)),
		sentBetween: (after, through, holds) => sum(made(after, through, holds).filter(({isFromFile}) => !isFromFile)),
		pendingBookedBy: (day) => idsOf(booked('', day)),
		pendingMadeBetween: (after, through) => idsOf(made(after, through, 'all')),
		pendingBookedOn: rows.flatMap(({pending}) => pending?.bookedOn ?? []),
	};
}
