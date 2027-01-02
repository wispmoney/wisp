type PendingPayment = {bookedOn: string | null};

export type StoredPayments = {day: string; units: bigint; pending: PendingPayment | null; isFromFile: boolean};

type SumBetween = (after: string, through: string) => bigint;

export type Payments = {
	madeBetween: SumBetween;
	bookedBetween: SumBetween;
	sentBetween: SumBetween;
	bookedAndSentBetween: SumBetween;
	pendingBookedWithin: (from: string, through: string) => bigint;
	pendingDays: readonly string[];
	daysBetween: (after: string, through: string) => string[];
};

export function paymentsOf(rows: readonly StoredPayments[]): Payments {
	const made = ({day}: StoredPayments) => day;
	const booked = ({day, pending}: StoredPayments) => (pending ? pending.bookedOn : day);
	const sum =
		(among: readonly StoredPayments[], dayOf: (row: StoredPayments) => string | null): SumBetween =>
		(after, through) =>
			among.reduce((total, row) => {
				const day = dayOf(row);
				return day !== null && day > after && day <= through ? total + row.units : total;
			}, 0n);
	const sent = rows.filter(({isFromFile}) => !isFromFile);
	return {
		madeBetween: sum(rows, made),
		bookedBetween: sum(rows, booked),
		sentBetween: sum(sent, made),
		bookedAndSentBetween: sum(
			sent.filter(({pending}) => !pending),
			made,
		),
		pendingBookedWithin: (from, through) =>
			sum(
				rows.filter(({day, pending}) => pending && day >= from),
				booked,
			)('', through),
		pendingDays: rows.flatMap(({day, pending}) =>
			pending ? [day, ...(pending.bookedOn ? [pending.bookedOn] : [])] : [],
		),
		daysBetween: (after, through) => [
			...new Set(
				rows
					.flatMap((row) => [made(row), booked(row) ?? made(row)])
					.filter((day) => day > after && day <= through),
			),
		],
	};
}
