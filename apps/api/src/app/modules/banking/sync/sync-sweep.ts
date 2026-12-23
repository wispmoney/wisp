import {daysApart} from '@core/time/days';

import {normalizeBankCode} from '../banking.utils';
import {normalizeIdentityAmount} from '../transactions/bank-transaction-identity';
import {MATCH_WINDOW_DAYS, matchDay, textSimilarity} from '../transactions/bank-transaction-matcher';

export type CarryRow = {
	id: string;
	amount: string;
	currency: string;
	bookingDate: string | null;
	valueDate: string | null;
	text: string | null;
};

export function pickCarryTargets(
	removedSortedByDay: readonly CarryRow[],
	poolWithoutTakeovers: readonly CarryRow[],
): Map<string, string | null> {
	const targets = new Map<string, string | null>(removedSortedByDay.map(({id}) => [id, null]));
	const taken = new Set<string>();
	const days: Array<{day: string; rows: Array<{row: CarryRow; order: number}>}> = [];
	for (const [order, row] of removedSortedByDay.entries()) {
		const day = matchDay(row);
		if (!day) continue;
		if (days.at(-1)?.day !== day) days.push({day, rows: []});
		days.at(-1)!.rows.push({row, order});
	}
	for (const {day, rows} of days) {
		const pairs = rows.flatMap(({row, order}) =>
			poolWithoutTakeovers.flatMap((other) => {
				const otherDay = matchDay(other);
				if (!otherDay || taken.has(other.id) || amountKey(other) !== amountKey(row)) return [];
				const apart = daysApart(day, otherDay);
				return apart <= MATCH_WINDOW_DAYS
					? [{row: row.id, order, target: other.id, apart, score: textSimilarity(row.text, other.text)}]
					: [];
			}),
		);
		pairs.sort(
			(left, right) =>
				left.apart - right.apart ||
				right.score - left.score ||
				left.order - right.order ||
				left.target.localeCompare(right.target),
		);
		for (const pair of pairs) {
			if (targets.get(pair.row) !== null || taken.has(pair.target)) continue;
			targets.set(pair.row, pair.target);
			taken.add(pair.target);
		}
	}
	return targets;
}

function amountKey({amount, currency}: CarryRow): string {
	return `${normalizeIdentityAmount(amount)}|${normalizeBankCode(currency)}`;
}
