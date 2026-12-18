import type {RecurringPriceChange} from '@wisp/contracts';

import {formatCents, parseCents} from '../summary/bank-transaction-summary';
import type {PriceRun} from './recurring-series-detection';

export type PriceChangeWithin = {priceChange: RecurringPriceChange; amount: string};

export function priceChangeIn(runs: readonly PriceRun[], within: (date: string) => boolean): PriceChangeWithin | null {
	const first = runs.findIndex(({from}, index) => index > 0 && within(from));
	if (first < 0) return null;
	const last = runs.findLastIndex(({from}) => within(from));
	const change = parseCents(runs[last].firstAmount) - parseCents(runs[first - 1].amount);
	if (change === 0n) return null;
	return {priceChange: {amount: formatCents(change), since: runs[last].from}, amount: runs[last].firstAmount};
}
