import type {BankTransactionCategory} from '@wisp/contracts';

import type {DetectedRecurringSeries, RecurringCandidate} from './recurring-series-detection';

const ORDINARY_RETAIL_CATEGORIES: ReadonlySet<string> = new Set<BankTransactionCategory>([
	'GROCERIES',
	'EATING_OUT',
	'SHOPPING',
]);

export function isOrdinaryRetailCategory(category: string | null): boolean {
	return category !== null && ORDINARY_RETAIL_CATEGORIES.has(category);
}

// apps/api/docs/recurring-detection.md, "What is found but not listed": spending that is all ordinary retail is listed
// only among the series the owner had hidden.
export function isOrdinaryRetailExpense(
	series: Pick<DetectedRecurringSeries, 'direction' | 'transactionIds'>,
	candidatesById: ReadonlyMap<string, RecurringCandidate>,
): boolean {
	return (
		series.direction === 'EXPENSE' &&
		series.transactionIds.every((id) => isOrdinaryRetailCategory(candidatesById.get(id)!.category))
	);
}
