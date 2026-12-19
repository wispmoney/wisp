import {
  BANK_TRANSACTION_AMOUNT_FILTER_PATTERN,
  BANK_TRANSACTION_BASE_AMOUNT_FILTER_VALUES,
  BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES,
  BANK_TRANSACTION_CATEGORIZATION_SOURCES,
  BANK_TRANSACTION_CATEGORY_FILTER_VALUES,
  BANK_TRANSACTION_CATEGORY_STATUS_FILTER_VALUES,
  BANK_TRANSACTION_FINANCIAL_EVENT_FILTER_VALUES,
  BANK_TRANSACTION_SEARCH_MAX_LENGTH,
  type BankTransaction,
  type BankTransactionCategory,
  type BankTransactionCategoryFilterValue,
  type BankTransactionFinancialEventFilterValue,
  type BankTransactionFinancialEventType,
  type BankTransactionSortField,
  MERCHANT_GROUP_ID_PATTERN,
  SORT_ORDERS,
} from '@wisp/contracts';
import {z} from 'zod';

import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';

export const BANK_TRANSACTION_ACTIVITY_FILTER_VALUES =
  BANK_TRANSACTION_FINANCIAL_EVENT_FILTER_VALUES;
export type BankTransactionActivityFilterValue = BankTransactionFinancialEventFilterValue;

export const BANK_TRANSACTION_FINANCIAL_EVENT_LABELS: Record<
  BankTransactionFinancialEventType,
  string
> = {
  CURRENCY_EXCHANGE: 'Currency exchange',
};

export const BANK_TRANSACTION_ACTIVITY_LABELS: Record<BankTransactionActivityFilterValue, string> =
  {
    ...BANK_TRANSACTION_FINANCIAL_EVENT_LABELS,
    OWN_TRANSFER: 'Own transfer',
  };

export const BANK_TRANSACTION_CATEGORY_LABELS: Record<BankTransactionCategory, string> = {
  HOUSING_AND_UTILITIES: 'Housing and utilities',
  HOME_IMPROVEMENT: 'Home improvement',
  GROCERIES: 'Groceries',
  EATING_OUT: 'Eating out',
  TRANSPORTATION: 'Transportation',
  SHOPPING: 'Shopping',
  HEALTH: 'Health and fitness',
  PERSONAL_CARE: 'Personal care',
  ENTERTAINMENT: 'Entertainment',
  TRAVEL: 'Travel',
  SERVICES: 'Services',
  EDUCATION: 'Education',
  INSURANCE: 'Insurance',
  LOANS_AND_DEBT: 'Loans and debt',
  FEES: 'Fees',
  TAXES_AND_GOVERNMENT: 'Taxes and government',
  GIFTS_AND_DONATIONS: 'Gifts and donations',
  CASH_WITHDRAWAL: 'Cash withdrawal',
  INCOME: 'Income',
  REFUND: 'Refund',
  TRANSFER_IN: 'Transfer in',
  TRANSFER_OUT: 'Transfer out',
  NEEDS_REVIEW: 'Uncategorized',
};

export const BANK_TRANSACTION_UNCATEGORIZED_LABEL = 'Uncategorized';

export const BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS = [
  'CURRENCY_EXCHANGE',
  'OWN_TRANSFER',
] as const;
export type BankTransactionInternalMovementKind =
  (typeof BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS)[number];

export const isInternalMovementKind = (
  value: string,
): value is BankTransactionInternalMovementKind =>
  (BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS as readonly string[]).includes(value);
// https://tc39.es/ecma262/#sec-date-time-string-format: `new Date('yyyy-MM-dd')` reads a bare date as UTC midnight.
const toDate = (value: unknown) => {
  if (typeof value !== 'string') return value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return parseCalendarDate(value);
  return new Date(value);
};

export const recurringSeriesKeySchema = z.string().regex(/^[0-9a-f]{32}$/);

export function isBankTransactionCategoryFilterValue(
  value: string,
): value is BankTransactionCategoryFilterValue {
  return (BANK_TRANSACTION_CATEGORY_FILTER_VALUES as readonly string[]).includes(value);
}

const AMOUNT_BOUND = new RegExp(BANK_TRANSACTION_AMOUNT_FILTER_PATTERN);

export const isAmountBound = (text: string) => AMOUNT_BOUND.test(text);

const amountBound = z
  .number()
  .transform((value) => Math.round(value * 100) / 100)
  .refine((value) => isAmountBound(String(value)));

const lenientListParam = <T extends z.ZodTypeAny>(item: T) => {
  const value = item.optional().catch(undefined);
  return z
    .custom<z.input<T>[]>()
    .pipe(
      z
        .union([z.array(value), value.transform((single) => [single])])
        .transform((values) =>
          values.filter((accepted): accepted is z.output<T> => accepted !== undefined),
        ),
    );
};

export const bankTransactionSearchParamsSchema = z
  .object({
    date: z
      .object({
        from: z.preprocess(toDate, z.date()).optional(),
        to: z.preprocess(toDate, z.date()).optional(),
      })
      .optional(),
    bankAccountIds: lenientListParam(z.string().uuid()).optional(),
    categories: lenientListParam(z.enum(BANK_TRANSACTION_CATEGORY_FILTER_VALUES)).optional(),
    categorySources: lenientListParam(z.enum(BANK_TRANSACTION_CATEGORIZATION_SOURCES)).optional(),
    cashFlows: lenientListParam(z.enum(BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES))
      .transform((values) => {
        const allInternal =
          values.includes('INTERNAL') ||
          BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS.every((kind) => values.includes(kind));
        return BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES.filter((value) => {
          if (value === 'INTERNAL') return allInternal;
          if (isInternalMovementKind(value)) return !allInternal && values.includes(value);
          return values.includes(value);
        });
      })
      .optional(),
    baseAmount: z.enum(BANK_TRANSACTION_BASE_AMOUNT_FILTER_VALUES).optional(),
    amount: z
      .object({min: amountBound.optional(), max: amountBound.optional()})
      .refine(({min, max}) => min === undefined || max === undefined || min <= max)
      .optional()
      .catch(undefined),
    categoryStatuses: lenientListParam(
      z.enum(BANK_TRANSACTION_CATEGORY_STATUS_FILTER_VALUES),
    ).optional(),
    search: z.string().max(BANK_TRANSACTION_SEARCH_MAX_LENGTH).optional(),
    recurringSeriesKey: recurringSeriesKeySchema.optional(),
    merchantGroup: z.string().regex(new RegExp(MERCHANT_GROUP_ID_PATTERN)).optional(),
    incomeSource: z.string().max(BANK_TRANSACTION_SEARCH_MAX_LENGTH).optional(),
    uncategorized: z.literal(true).optional(),
    waiting: z.literal(true).optional(),
    tagIds: lenientListParam(z.string().uuid()).optional(),
    transactionId: z.string().optional(),
    oneByOne: z.literal(true).optional(),
    sort: z
      .object({
        by: z.enum(['date', 'amount'] as const satisfies readonly BankTransactionSortField[]),
        order: z.enum(SORT_ORDERS),
      })
      .optional()
      .catch(undefined),
    needsAttention: z.literal(true).optional(),
  })
  .transform(({needsAttention, ...search}) => ({
    ...search,
    ...(needsAttention && {uncategorized: true as const}),
  }));

export type BankTransactionSearchParams = z.infer<typeof bankTransactionSearchParamsSchema>;

export const BANK_TRANSACTION_FILTER_KEYS = [
  'date',
  'bankAccountIds',
  'categories',
  'categorySources',
  'cashFlows',
  'baseAmount',
  'amount',
  'categoryStatuses',
  'recurringSeriesKey',
  'merchantGroup',
  'incomeSource',
  'tagIds',
  'uncategorized',
  'waiting',
  'search',
] as const satisfies readonly (keyof BankTransactionSearchParams)[];

export type BankTransactionFilterParams = Pick<
  BankTransactionSearchParams,
  (typeof BANK_TRANSACTION_FILTER_KEYS)[number]
>;

export type BankTransactionSortParams = BankTransactionSearchParams['sort'];

export const DEFAULT_BANK_TRANSACTION_SORT: NonNullable<BankTransactionSortParams> = {
  by: 'date',
  order: 'DESC',
};

export type BankTransactionCategorizationFields = Pick<
  BankTransaction,
  'category' | 'categoryStatus' | 'categorySource' | 'categoryConfidence'
>;

export type BankTransactionFinancialEventFields = Pick<
  BankTransaction,
  'financialEventType' | 'financialEventSource' | 'financialEventRuleVersion' | 'cashFlowTreatment'
> &
  Partial<Pick<BankTransaction, 'currencyExchangeCounterpart'>>;

export type BankTransactionOwnTransferFields = Partial<
  Pick<BankTransaction, 'ownTransfer' | 'ownTransferOverride'>
>;
