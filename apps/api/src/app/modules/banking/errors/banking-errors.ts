import {
	BANK_CONNECTION_ERROR_MESSAGES,
	BANK_LOGO_ERROR_MESSAGES,
	BANK_TRANSACTION_ERROR_MESSAGES,
	MERCHANT_ERROR_MESSAGES,
	RECURRING_ERROR_MESSAGES,
	REPORTING_CURRENCY_ERROR_MESSAGES,
	REPORT_ERROR_MESSAGES,
	TAG_ERROR_MESSAGES,
} from '@wisp/contracts';

import {WispError} from '@core/errors/wisp-error';

export const connectionError = WispError.family(BANK_CONNECTION_ERROR_MESSAGES);
export const transactionError = WispError.family(BANK_TRANSACTION_ERROR_MESSAGES);
export const reportError = WispError.family(REPORT_ERROR_MESSAGES);
export const recurringError = WispError.family(RECURRING_ERROR_MESSAGES);
export const merchantError = WispError.family(MERCHANT_ERROR_MESSAGES);
export const bankLogoError = WispError.family(BANK_LOGO_ERROR_MESSAGES);
export const tagError = WispError.family(TAG_ERROR_MESSAGES);
export const reportingCurrencyError = WispError.family(REPORTING_CURRENCY_ERROR_MESSAGES);

export const connectionNotFound = () => connectionError(404, 'connection_not_found');
export const bankAccountNotFound = () => connectionError(404, 'bank_account_not_found');
export const transactionNotFound = () => transactionError(404, 'transaction_not_found');
export const wispBusy = () => connectionError(503, 'wisp_busy');
export const bankSyncUnavailable = () => connectionError(503, 'bank_sync_unavailable');
export const bankUnavailable = () => connectionError(400, 'bank_unavailable');
export const merchantLogoNotFound = () => merchantError(404, 'merchant_logo_not_found');
