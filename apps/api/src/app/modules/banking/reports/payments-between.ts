import type {HeldPending} from '../transactions/imported-row-records';

export type StoredPayments = {day: string; units: bigint; pendingId: string | null};

export type Payments = {
	between: (after: string, through: string, holds: HeldPending) => bigint;
	pendingWithSum: (after: string, through: string, sum: bigint) => HeldPending | null;
};

const MOST_COMBINED = 12;

export function paymentsOf(rows: readonly StoredPayments[]): Payments {
	const inside = (after: string, through: string) => rows.filter(({day}) => day > after && day <= through);
	return {
		between: (after, through, holds) =>
			inside(after, through)
				.filter(({pendingId}) => pendingId === null || holds === 'all' || holds.includes(pendingId))
				.reduce((sum, {units}) => sum + units, 0n),
		pendingWithSum: (after, through, sum) => {
			const pending = inside(after, through).flatMap(({pendingId, units}) =>
				pendingId === null ? [] : {ids: [pendingId], units},
			);
			const all = {
				ids: pending.flatMap(({ids}) => ids),
				units: pending.reduce((total, {units}) => total + units, 0n),
			};
			const bySum = new Map<bigint, readonly string[]>([[0n, []]]);
			for (const {ids, units} of pending.length > MOST_COMBINED ? [all] : pending)
				for (const [found, held] of [...bySum])
					if (!bySum.has(found + units)) bySum.set(found + units, [...held, ...ids]);
			return bySum.get(sum) ?? null;
		},
	};
}
