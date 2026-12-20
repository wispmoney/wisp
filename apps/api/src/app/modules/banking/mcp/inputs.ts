import {
	BANK_TRANSACTION_SEARCH_MAX_LENGTH,
	BANK_TRANSACTION_SORT_FIELDS,
	SORT_ORDERS,
	bankTransactionFilterSchema,
} from '@wisp/contracts';
import validator from 'validator';
import {z} from 'zod';

export const searchText = (max: number) =>
	z.string().refine((value) => validator.isLength(value, {max}), `Search must contain at most ${max} characters.`);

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
			.describe(`Search text of at most ${BANK_TRANSACTION_SEARCH_MAX_LENGTH} characters.`)
			.optional(),
	})
	.strict();

export const sortSchema = z.strictObject({
	by: z.enum(BANK_TRANSACTION_SORT_FIELDS),
	order: z.enum(SORT_ORDERS),
});
