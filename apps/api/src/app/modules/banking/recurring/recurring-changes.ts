import type {RecurringPriceChange, RecurringPriceRun} from '@wisp/contracts';

import {formatCents, parseCents} from '../summary/bank-transaction-summary';

/** How a price differs after the days `inMonth` holds from before them; null when it ends as it began. */
export function priceChangeIn(
	runs: readonly RecurringPriceRun[],
	inMonth: (date: string) => boolean,
): {priceChange: RecurringPriceChange; amount: string} | null {
	const first = runs.findIndex(({from}, index) => index > 0 && inMonth(from));
	if (first < 0) return null;
	const last = runs.findLastIndex(({from}) => inMonth(from));
	const change = parseCents(runs[last].amount) - parseCents(runs[first - 1].amount);
	if (change === 0n) return null;
	return {priceChange: {amount: formatCents(change), since: runs[last].from}, amount: runs[last].amount};
}
