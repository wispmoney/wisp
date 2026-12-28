import {
  BANK_TRANSACTION_AMOUNT_FILTER_PATTERN,
  BANK_TRANSACTION_CATEGORY_FILTER_VALUES,
  BANK_TRANSACTION_FINANCIAL_EVENT_FILTER_VALUES,
  BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS,
  type BankTransaction,
  type BankTransactionCategory,
  type BankTransactionCategoryFilterValue,
  type BankTransactionFinancialEventFilterValue,
  type BankTransactionFinancialEventType,
  type BankTransactionInternalMovementKind,
  type BankTransactionSortField,
  SORT_ORDERS,
  bankTransactionFilterSchema,
} from '@wisp/contracts';
import {z} from 'zod';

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

export const isInternalMovementKind = (
  value: string,
): value is BankTransactionInternalMovementKind =>
  (BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS as readonly string[]).includes(value);

export const recurringSeriesKeySchema =
  bankTransactionFilterSchema.shape.recurringSeriesKey.unwrap();

export function isBankTransactionCategoryFilterValue(
  value: string,
): value is BankTransactionCategoryFilterValue {
  return (BANK_TRANSACTION_CATEGORY_FILTER_VALUES as readonly string[]).includes(value);
}

const AMOUNT_BOUND = new RegExp(BANK_TRANSACTION_AMOUNT_FILTER_PATTERN);

export const isAmountBound = (text: string) => AMOUNT_BOUND.test(text);

export const bankTransactionLinkFilterSchema = bankTransactionFilterSchema.omit({
  bookingDate: true,
  bankImportId: true,
  financialEventTypes: true,
});

export const lenientListParam = <T extends z.ZodTypeAny>(item: T) => {
  const value = item.optional().catch(undefined);
  return z.preprocess(
    (values: z.input<T>[]) => values,
    z
      .union([z.array(value), value.transform((single) => [single])])
      .transform((values) =>
        values.filter((accepted): accepted is z.output<T> => accepted !== undefined),
      ),
  );
};

const listFilterSchema = bankTransactionLinkFilterSchema.omit({needsAttention: true});
export type BankTransactionFilterParams = z.output<typeof listFilterSchema>;
export const BANK_TRANSACTION_FILTER_KEYS = listFilterSchema.keyof().options;

export const ORGANIZE_STEPS = [
  'categories',
  'tags',
  'new-tag',
  'edit-tag',
  'merge-tag',
  'delete-tag',
] as const;
export type OrganizeStep = (typeof ORGANIZE_STEPS)[number];

export const bankTransactionPageSearchSchema = z.object({
  transactionId: z.string().optional().catch(undefined),
  oneByOne: z.literal(true).optional().catch(undefined),
  organize: z.enum(ORGANIZE_STEPS).optional().catch(undefined),
  tag: z.uuid().optional().catch(undefined),
  into: z.uuid().optional().catch(undefined),
  sort: z
    .object({
      by: z.enum(['date', 'amount'] as const satisfies readonly BankTransactionSortField[]),
      order: z.enum(SORT_ORDERS),
    })
    .optional()
    .catch(undefined),
});

export type BankTransactionSearchParams = BankTransactionFilterParams &
  z.output<typeof bankTransactionPageSearchSchema>;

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
