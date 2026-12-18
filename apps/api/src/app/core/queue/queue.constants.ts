export const EMAIL_QUEUE = 'email';
export const SEND_EMAIL_JOB = 'send-email-job';

export const BANK_TRANSACTION_CATEGORIZATION_QUEUE = 'bank-transaction-categorization';
export const CATEGORIZE_BANK_TRANSACTIONS_JOB = 'categorize-bank-transactions';
export const BANK_TRANSACTION_CATEGORIZATION_BATCH_SIZE = 50;
// BullMQ runs a lower priority number first, and jobs without one (follow-ups, the sweep) before any prioritized job.
export const CATEGORIZE_NEWEST_ROWS_PRIORITY = 1;
export const CATEGORIZE_HISTORY_PRIORITY = 2;
export const APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB = 'apply-manual-category-to-merchant';
export const RECONCILE_BANK_TRANSACTION_CATEGORIZATION_JOB = 'reconcile-bank-transaction-categorization';
export const BANK_TRANSACTION_CATEGORIZATION_RECONCILE_SCHEDULER_ID = 'bank-transaction-categorization-reconciler';

export const BANK_CONNECTION_SYNC_QUEUE = 'bank-connection-sync';
export const DISPATCH_BANK_CONNECTION_SYNCS_JOB = 'dispatch-bank-connection-syncs';
export const SYNC_BANK_CONNECTION_JOB = 'sync-bank-connection';
export const BANK_CONNECTION_SYNC_SCHEDULER_ID = 'bank-connection-sync-dispatcher';

export const BANK_CONNECTION_ALERT_QUEUE = 'bank-connection-alerts';
export const SCAN_BANK_CONNECTION_ALERTS_JOB = 'scan-bank-connection-alerts';
export const BANK_CONNECTION_ALERT_SCHEDULER_ID = 'bank-connection-alert-scanner';

export const BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE = 'bank-transaction-amount-conversion';
export const BACKFILL_BANK_TRANSACTION_AMOUNTS_JOB = 'backfill-bank-transaction-amounts';
export const BANK_TRANSACTION_AMOUNT_CONVERSION_JOB = 'convert-bank-transaction-amounts';
export const BANK_TRANSACTION_AMOUNT_CONVERSION_SCHEDULER_ID = 'bank-transaction-amount-conversion-scheduler';
/** The daily recompute of exchanges and own transfers; Redis holds the job and scheduler under these names. */
export const RECOMPUTE_OWN_TRANSFERS_JOB = 'recompute-own-transfers';
export const OWN_TRANSFER_RECOMPUTE_SCHEDULER_ID = 'own-transfer-recompute-scheduler';

export const MERCHANT_LOGO_QUEUE = 'merchant-logos';
export const IDENTIFY_MERCHANTS_JOB = 'identify-merchants';
export const FETCH_MERCHANT_LOGO_JOB = 'fetch-merchant-logo';
export const FILL_MERCHANT_LOGO_COLORS_JOB = 'fill-merchant-logo-colors';
export const RECONCILE_MERCHANT_LOGOS_JOB = 'reconcile-merchant-logos';
export const MERCHANT_LOGO_RECONCILE_SCHEDULER_ID = 'merchant-logo-reconciler';

export const BANK_COVERAGE_DIGEST_QUEUE = 'bank-coverage-digest';
export const SEND_BANK_COVERAGE_DIGEST_JOB = 'send-bank-coverage-digest';
export const BANK_COVERAGE_DIGEST_SCHEDULER_ID = 'bank-coverage-digest-scheduler';

export const PUSH_NOTIFICATION_QUEUE = 'push-notifications';
export const DELIVER_PUSH_ALERT_JOB = 'deliver-push-alert';

export const ACCOUNT_CLEANUP_QUEUE = 'account-cleanup';
export const DELETE_UNCONFIRMED_ACCOUNTS_JOB = 'delete-unconfirmed-accounts';
export const UNCONFIRMED_ACCOUNT_CLEANUP_SCHEDULER_ID = 'unconfirmed-account-cleanup-scheduler';
export const CLEAN_UP_INACTIVE_ACCOUNTS_JOB = 'clean-up-inactive-accounts';
export const INACTIVE_ACCOUNT_CLEANUP_SCHEDULER_ID = 'inactive-account-cleanup-scheduler';

export const CORRECTION_UNDO_QUEUE = 'correction-undos';
export const DELETE_OLD_CORRECTION_UNDOS_JOB = 'delete-old-correction-undos';
export const CORRECTION_UNDO_CLEANUP_SCHEDULER_ID = 'correction-undo-cleanup-scheduler';

export const WEB_VITALS_QUEUE = 'web-vitals';
export const DELETE_OLD_WEB_VITALS_JOB = 'delete-old-web-vitals';
export const WEB_VITALS_CLEANUP_SCHEDULER_ID = 'web-vitals-cleanup-scheduler';

export const PENDING_PROVIDER_DELETE_QUEUE = 'pending-provider-deletes';
export const RETRY_PENDING_PROVIDER_DELETES_JOB = 'retry-pending-provider-deletes';
export const PENDING_PROVIDER_DELETE_SCHEDULER_ID = 'pending-provider-delete-sweeper';

export const DATA_EXPORT_QUEUE = 'data-exports';
export const BUILD_DATA_EXPORT_JOB = 'build-data-export';
export const REMOVE_EXPIRED_DATA_EXPORTS_JOB = 'remove-expired-data-exports';
export const DATA_EXPORT_CLEANUP_SCHEDULER_ID = 'data-export-cleanup-scheduler';

export const IMPORT_REMINDER_QUEUE = 'import-reminders';
export const SEND_IMPORT_REMINDERS_JOB = 'send-import-reminders';
export const IMPORT_REMINDER_SCHEDULER_ID = 'import-reminder-scheduler';
