export const BANK_TRANSACTION_CATEGORIZATION_QUEUE = 'bank-transaction-categorization';
export const CATEGORIZE_BANK_TRANSACTIONS_JOB = 'categorize-bank-transactions';
export const BANK_TRANSACTION_CATEGORIZATION_BATCH_SIZE = 50;
// BullMQ: runs a lower priority number first, and jobs without one before any prioritized job.
export const CATEGORIZE_NEWEST_ROWS_PRIORITY = 1;
export const CATEGORIZE_HISTORY_PRIORITY = 2;
export const APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB = 'apply-manual-category-to-merchant';
export const RECONCILE_BANK_TRANSACTION_CATEGORIZATION_JOB = 'reconcile-bank-transaction-categorization';
export const BANK_TRANSACTION_CATEGORIZATION_RECONCILE_SCHEDULER_ID = 'bank-transaction-categorization-reconciler';
