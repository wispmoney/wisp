import {BANK_TRANSACTION_CATEGORIES} from '@wisp/contracts';
import {z} from 'zod';

import {BANK_TRANSACTION_DIRECTIONS, CREDIT_DEBIT_INDICATORS} from '../bank-transaction-direction';
import {BANK_TRANSACTION_CATEGORIZATION_MAX_WEB_SEARCH_QUERY_LENGTH} from './bank-transaction-categorization.constants';
import {BANK_TRANSACTION_CATEGORIZATION_BATCH_SIZE} from './categorization-queue.constants';

// Zod: lengths count UTF-16 code units, as JavaScript does.
const MAX_FIELD_LENGTH = 8192;
export const MAX_MANUAL_CATEGORY_EXAMPLES = 5;
export const MAX_HISTORY_NOTE_LENGTH = 200;
export const MIN_SAME_AMOUNT_PAYMENTS = 2;
export const MAX_SAME_AMOUNT_MANUAL_PAYMENTS = 5;
export const MAX_SAME_AMOUNT_AI_PAYMENTS = 10;
export const MAX_COUNTERPARTY_HISTORY_SAME_DIRECTION = 6;
export const MAX_COUNTERPARTY_HISTORY_OPPOSITE_DIRECTION = 4;
export const COUNTERPARTY_HISTORY_MONTHS = 24;
export const MAX_RELATED_MERCHANT_PAYMENT_GROUPS = 8;

const text = z.string().max(MAX_FIELD_LENGTH);
const nullableText = text.nullable();
const nonBlankText = text.regex(/\S/);
const direction = z.enum(BANK_TRANSACTION_DIRECTIONS);
const category = z.enum(BANK_TRANSACTION_CATEGORIES);

const locationSchema = z.object({city: nullableText, region: nullableText, country: nullableText}).strict();

const classifiedFields = {
	transactionDate: nullableText,
	bookingDate: nullableText,
	valueDate: nullableText,
	amount: text,
	currency: text,
	creditDebitIndicator: z.enum(CREDIT_DEBIT_INDICATORS),
	direction,
	transactionType: text,
	bankTransactionCode: nullableText,
	bankTransactionSubCode: nullableText,
	description: nullableText,
	counterpartyName: nullableText,
	bankTransactionDescription: nullableText,
	merchantCategoryCode: nullableText,
	remittanceInformation: nullableText,
	merchantLocation: locationSchema.nullable().optional(),
};

const previousManualCategorySchema = z
	.object({
		category,
		count: z.number().int().positive(),
		recentExamples: z
			.array(z.object({amount: text, currency: text, date: nullableText, text: nullableText}).strict())
			.max(MAX_MANUAL_CATEGORY_EXAMPLES),
	})
	.strict();

const sameAmountPaymentSchema = z
	.object({date: nullableText, category, source: z.enum(['MANUAL', 'AI']), text: nullableText})
	.strict();

const ownerBankSchema = z.object({name: text, country: text}).strict();

const counterpartyHistoryEntrySchema = z
	.object({date: text, amount: text, currency: text, direction, category})
	.strict();

const relatedMerchantSchema = z
	.object({
		name: text,
		payments: z
			.array(
				z
					.object({
						category,
						source: z.enum(['MANUAL', 'AI']),
						sameAccount: z.boolean(),
						count: z.number().int().positive(),
					})
					.strict(),
			)
			.min(1)
			.max(MAX_RELATED_MERCHANT_PAYMENT_GROUPS),
	})
	.strict();

const hintFields = {
	ownerBank: ownerBankSchema.optional(),
	previousManualCategories: z.array(previousManualCategorySchema).max(BANK_TRANSACTION_CATEGORIES.length).optional(),
	sameAmountPayments: z
		.array(sameAmountPaymentSchema)
		.min(MIN_SAME_AMOUNT_PAYMENTS)
		.max(MAX_SAME_AMOUNT_MANUAL_PAYMENTS + MAX_SAME_AMOUNT_AI_PAYMENTS)
		.optional(),
	counterpartyHistory: z
		.array(counterpartyHistoryEntrySchema)
		.max(MAX_COUNTERPARTY_HISTORY_SAME_DIRECTION + MAX_COUNTERPARTY_HISTORY_OPPOSITE_DIRECTION)
		.optional(),
	relatedMerchant: relatedMerchantSchema.optional(),
};

const categorizationInputSchema = z.object({correlationId: text, ...classifiedFields, ...hintFields}).strict();

const searchQuerySchema = nonBlankText.max(BANK_TRANSACTION_CATEGORIZATION_MAX_WEB_SEARCH_QUERY_LENGTH);

export const MAX_MERCHANT_SEARCH_RESULTS = 5;
export const MAX_MERCHANT_SEARCH_TITLE_LENGTH = 200;
export const MAX_MERCHANT_SEARCH_SNIPPET_LENGTH = 500;

const merchantSearchResultSchema = z
	.object({
		title: nonBlankText.max(MAX_MERCHANT_SEARCH_TITLE_LENGTH).nullable(),
		hostname: nonBlankText,
		snippet: nonBlankText.max(MAX_MERCHANT_SEARCH_SNIPPET_LENGTH),
	})
	.strict();

const merchantSearchSchema = z
	.object({
		query: searchQuerySchema,
		results: z.array(merchantSearchResultSchema).min(1).max(MAX_MERCHANT_SEARCH_RESULTS),
	})
	.strict();

export type BankTransactionCategorizationInput = z.infer<typeof categorizationInputSchema>;
export type MerchantSearchResult = z.infer<typeof merchantSearchResultSchema>;
export type MerchantSearch = z.infer<typeof merchantSearchSchema>;
export type PreviousManualCategory = z.infer<typeof previousManualCategorySchema>;
export type SameAmountPayment = z.infer<typeof sameAmountPaymentSchema>;
export type OwnerBank = z.infer<typeof ownerBankSchema>;
export type RelatedMerchant = z.infer<typeof relatedMerchantSchema>;
export type CounterpartyHistoryEntry = z.infer<typeof counterpartyHistoryEntrySchema>;

type ClassifiedField = keyof typeof classifiedFields;

const UNHASHED_FIELDS: readonly ClassifiedField[] = ['transactionDate', 'bookingDate', 'valueDate'];

export const CATEGORIZATION_HASHED_FIELDS = (Object.keys(classifiedFields) as ClassifiedField[]).filter(
	(field) => !UNHASHED_FIELDS.includes(field),
);

export function toCategorizationRequestTransaction(
	input: BankTransactionCategorizationInput,
): BankTransactionCategorizationInput {
	return pickFields(categorizationInputSchema, input) as BankTransactionCategorizationInput;
}

export function toInputContract() {
	return {
		input: {
			maxTransactions: BANK_TRANSACTION_CATEGORIZATION_BATCH_SIZE,
			transaction: z.toJSONSchema(categorizationInputSchema),
			searchQuery: z.toJSONSchema(searchQuerySchema),
			merchantSearch: z.toJSONSchema(merchantSearchSchema),
		},
	};
}

function pickFields(schema: z.ZodType, value: unknown): unknown {
	if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable)
		return value === null || value === undefined ? value : pickFields(schema.unwrap() as z.ZodType, value);
	if (schema instanceof z.ZodArray)
		return Array.isArray(value) ? value.map((item) => pickFields(schema.element as z.ZodType, item)) : value;
	if (!(schema instanceof z.ZodObject) || typeof value !== 'object' || value === null) return value;

	const record = value as Record<string, unknown>;
	const picked: Record<string, unknown> = {};
	for (const [key, field] of Object.entries<z.ZodType>(schema.shape)) {
		const fieldValue = record[key];
		const absent =
			fieldValue === undefined || fieldValue === null || (Array.isArray(fieldValue) && fieldValue.length === 0);
		if (field instanceof z.ZodOptional && absent) continue;
		picked[key] = pickFields(field, fieldValue);
	}
	return picked;
}
