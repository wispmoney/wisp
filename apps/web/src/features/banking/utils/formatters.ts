import {
  BANK_TRANSACTION_CATEGORIES,
  BankTransaction,
  BankTransactionCashFlowTreatment,
  BankTransactionCategorizationSource,
  BankTransactionCategorizationStatus,
  BankTransactionCategory,
  BankTransactionFinancialEventType,
  OwnTransferEvidence,
} from '@wisp/contracts';
import {format, isThisYear, parseISO} from 'date-fns';

import {
  BANK_TRANSACTION_ACTIVITY_LABELS,
  BANK_TRANSACTION_CATEGORY_LABELS,
  BANK_TRANSACTION_FINANCIAL_EVENT_LABELS,
  BANK_TRANSACTION_UNCATEGORIZED_LABEL,
} from '../types/bank-transaction';

export function formatBankTransactionDate(value: string | null) {
  return formatBankTransactionDateValue(value, 'd MMM yyyy');
}

/** A readable quote from the provider's unit currency, without guessing a missing pair. */
export function formatBankTransactionExchangeRate(
  transaction: Pick<
    BankTransaction,
    | 'exchangeRate'
    | 'exchangeRateUnitCurrency'
    | 'currency'
    | 'instructedCurrency'
    | 'currencyExchangeCounterpart'
  >,
) {
  if (!transaction.exchangeRate) return null;
  const rate = new Intl.NumberFormat('en-US', {maximumSignificantDigits: 5}).format(
    Number(transaction.exchangeRate),
  );
  const unit = transaction.exchangeRateUnitCurrency;
  const quote = [
    transaction.currency,
    transaction.instructedCurrency,
    transaction.currencyExchangeCounterpart?.currency,
  ].find((currency) => currency && currency !== unit);
  // A rate is only meaningful between two named currencies.
  return unit && quote ? `1 ${unit} ≈ ${rate} ${quote}` : null;
}

/** The bank has not booked the transaction yet; its amount or merchant can still change. */
export function isPendingBankTransaction(transaction: Pick<BankTransaction, 'transactionStatus'>) {
  return transaction.transactionStatus?.trim().toUpperCase() === 'PDNG';
}

export function formatBankTransactionCompactDate(value: string | null) {
  return formatBankTransactionDateValue(value, (date) =>
    isThisYear(date) ? 'd MMM' : 'd MMM yyyy',
  );
}

function formatBankTransactionDateValue(
  value: string | null,
  pattern: string | ((date: Date) => string),
) {
  if (!value) return '—';
  const date = parseISO(value);
  if (Number.isNaN(date.getTime())) return value;
  return format(date, typeof pattern === 'string' ? pattern : pattern(date));
}

export function formatBankTransactionFinancialEvent(
  value: BankTransactionFinancialEventType | null | undefined,
) {
  return value ? BANK_TRANSACTION_FINANCIAL_EVENT_LABELS[value] : null;
}

export function formatBankTransactionActivity(transaction: {
  financialEventType: BankTransactionFinancialEventType | null | undefined;
  ownTransfer?: {evidence: OwnTransferEvidence} | null;
}) {
  return (
    formatBankTransactionFinancialEvent(transaction.financialEventType) ??
    (transaction.ownTransfer ? BANK_TRANSACTION_ACTIVITY_LABELS.OWN_TRANSFER : null)
  );
}

export function formatOwnTransferEvidence(value: OwnTransferEvidence): string {
  switch (value) {
    case 'IBAN':
      return 'Matched by IBAN';
    case 'NAME':
      return 'Matched by account holder name';
    case 'DESCRIPTION':
      return 'Matched by the same description on both accounts';
    case 'MANUAL':
      return 'Marked by you';
  }
}

const CASH_FLOW_TREATMENT_LABELS: Record<BankTransactionCashFlowTreatment, string> = {
  INCOME: 'Income',
  EXPENSE: 'Expense',
  INTERNAL: 'Internal movement',
};

export function formatBankTransactionCashFlowTreatment(value: BankTransactionCashFlowTreatment) {
  return CASH_FLOW_TREATMENT_LABELS[value];
}

export function formatBankTransactionType(value: string | null) {
  if (!value) return 'Other';
  return value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function resolveBankTransactionDisplayTitle(transaction: {
  displayDescription?: string | null;
  description: string | null;
}) {
  return transaction.displayDescription || transaction.description || 'Transaction';
}

export function resolveBankAccountLabel(account: {alias: string | null; name: string | null}) {
  return account.alias || account.name || 'Bank account';
}

export function resolveBankTransactionAccountLabel(transaction: {
  bankAccountAlias: string | null;
  bankAccountName: string | null;
}) {
  return resolveBankAccountLabel({
    alias: transaction.bankAccountAlias,
    name: transaction.bankAccountName,
  });
}

export function formatBankingWords(value: string) {
  return value
    .toLowerCase()
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function isBankTransactionCategory(value: string): value is BankTransactionCategory {
  return (BANK_TRANSACTION_CATEGORIES as readonly string[]).includes(value);
}

export function toBankTransactionCategory(value: string | null | undefined) {
  return value && isBankTransactionCategory(value) ? value : null;
}

export function formatBankTransactionCategory(value: string | null | undefined) {
  const category = toBankTransactionCategory(value);
  return category
    ? BANK_TRANSACTION_CATEGORY_LABELS[category]
    : BANK_TRANSACTION_UNCATEGORIZED_LABEL;
}

/**
 * Uncategorized: rows the AI could not place (`NEEDS_REVIEW`), rows whose categorization failed and rows skipped with
 * AI categorization off, as the navigation counts them.
 */
export function isUncategorized(transaction: Pick<BankTransaction, 'category' | 'categoryStatus'>) {
  return (
    transaction.category === 'NEEDS_REVIEW' ||
    ((transaction.categoryStatus === 'FAILED' || transaction.categoryStatus === 'SKIPPED') &&
      transaction.category === null)
  );
}

/**
 * "1,240 transactions will be categorized from 3 Dec": the waiting rows' count and the day the first go. The date
 * keeps to one line.
 */
export function formatWaitingTransactions(count: number, until: string) {
  const rows = count === 1 ? 'transaction' : 'transactions';
  return `${count.toLocaleString()} ${rows} will be categorized from ${formatBankTransactionCompactDate(until).replace(/ /g, '\u00a0')}`;
}

/** The waiting note's title, which also says why they wait: "8 transactions are over the AI limit and will be…". */
export function formatWaitingNote(count: number, until: string) {
  const rows = count === 1 ? 'transaction is' : 'transactions are';
  return `${count.toLocaleString()} ${rows} over the AI limit and will be categorized from ${formatBankTransactionCompactDate(until).replace(/ /g, '\u00a0')}`;
}

export const WAITING_MEANWHILE = 'You can choose their categories yourself now';

export function formatBankTransactionCategoryStatus(
  value: BankTransactionCategorizationStatus | null | undefined,
) {
  const normalized = value?.toUpperCase();
  if (normalized === 'PENDING' || normalized === 'PROCESSING') return 'Categorizing…';
  if (normalized === 'FAILED') return 'Categorization failed. Choose a category.';
  if (normalized === 'SKIPPED') return 'AI categorization is off. Choose a category.';
  if (normalized === 'COMPLETED') return 'Categorized';
  if (normalized === 'NOT_APPLICABLE') return 'Category not applicable';
  return BANK_TRANSACTION_UNCATEGORIZED_LABEL;
}

const CATEGORY_SOURCE_LABELS: Record<BankTransactionCategorizationSource, string> = {
  AI: 'Suggested by AI',
  HISTORY: 'From your history',
  MANUAL: 'Manual',
};

export function formatBankTransactionCategorySource(
  value: BankTransactionCategorizationSource | null | undefined,
) {
  return value ? (CATEGORY_SOURCE_LABELS[value] ?? null) : null;
}
