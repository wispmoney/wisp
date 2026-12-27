import {
	BANK_TRANSACTION_SEARCH_MAX_LENGTH,
	BANK_TRANSACTION_SORT_FIELDS,
	SORT_ORDERS,
	bankTransactionFilterSchema,
} from '@wisp/contracts';
import {z} from 'zod';

export const filtersSchema = bankTransactionFilterSchema
	.pick({
		bankAccountIds: true,
		categories: true,
		categorySources: true,
		financialEventTypes: true,
		cashFlows: true,
		baseAmount: true,
		categoryStatuses: true,
		recurringSeriesKey: true,
	})
	.extend({
		date: bankTransactionFilterSchema.shape.date.unwrap().strict().optional(),
		search: bankTransactionFilterSchema.shape.search
			.unwrap()
			.describe(
				`Search text of at most ${BANK_TRANSACTION_SEARCH_MAX_LENGTH} characters. Finds text in the description, counterparty, payment text and note, an exact amount (12.50) and a day (26-12-2025, 26 Dec).`,
			)
			.optional(),
	})
	.strict();

export const sortSchema = z.strictObject({
	by: z.enum(BANK_TRANSACTION_SORT_FIELDS),
	order: z.enum(SORT_ORDERS),
});
