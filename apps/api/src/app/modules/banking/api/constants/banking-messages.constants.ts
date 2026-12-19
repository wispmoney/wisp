import {
	BALANCE_TREND_INTERVALS,
	BREAKDOWN_INTERVALS,
	type BalanceTrendInterval,
	CASH_FLOW_INTERVALS,
	MAX_RANGE_PERIODS,
	RECURRING_EXPECTED_MAX_DAYS,
	REPORT_CUSTOM_PERIOD_MAX_DAYS,
} from '@wisp/contracts';

const RANGE_UNITS: Record<BalanceTrendInterval, string> = {
	day: 'days',
	week: 'weeks',
	month: 'months',
	quarter: 'quarters',
	year: 'years',
};

function rangeMessage(subject: string, intervals: readonly BalanceTrendInterval[]): string {
	const limits = intervals.map((interval) => `${MAX_RANGE_PERIODS[interval]} ${RANGE_UNITS[interval]}`);
	const last = limits.pop();
	return `The ${subject} range must run forward, end by the given date and cover at most ${limits.join(', ')} or ${last}.`;
}

export const BANKING_SERVICE_UNAVAILABLE = 'Wisp is busy right now. Try again in a moment.';
export const BANKING_INTEGRATION_OFF = "Bank sync isn't available. Import a statement file instead.";
export const BANKING_INTERNAL_ERROR = "Couldn't process the bank connection.";
export const BANKING_SUPPORTED_BANKS_UNAVAILABLE = "Couldn't load the list of banks.";
export const BANKING_AUTHORIZATION_START_FAILED = "Couldn't start connecting the bank.";
export const BANKING_SELECTED_BANK_UNAVAILABLE = 'The selected bank is not available.';

export const BANKING_CONNECTION_NOT_FOUND = 'Bank connection not found.';
export const BANKING_CONNECTION_NOT_REMOVABLE = "This bank connection can't be removed in its current state.";
export const BANKING_CONNECTION_REMOVAL_CONFIRMATION_REQUIRED = 'Type DELETE to remove this bank connection.';
export const BANKING_CONNECTION_NOT_AUTHORIZED = "This bank connection isn't active. Reconnect the bank.";
export const BANKING_CONNECTION_SESSION_UNAVAILABLE = 'Wisp has no access to this bank. Reconnect the bank.';
export const BANKING_BANK_SYNC_NOT_ENABLED = "This account doesn't have bank sync. Import a statement file instead.";
export const BANKING_FILE_CONNECTION_NOT_SYNCABLE = 'Imported files are not synced with a bank.';
export const BANKING_BALANCE_FROM_BANK = "This account's balance comes from its bank.";
export const BANKING_ACCOUNT_NOT_FOUND = 'Bank account not found.';
export const BANKING_ACCOUNT_REMOVED_WITH_CONNECTION = 'To remove a synced account, remove its bank connection.';
export const BANKING_ACCOUNT_REMOVAL_CONFIRMATION_REQUIRED = 'Type DELETE to remove this account for good.';
export const BANKING_ACCOUNT_BANK_NAME_REQUIRED = "Enter the bank's name.";
export const BANKING_ACCOUNT_BANK_FROM_CONNECTION = "A synced account's bank comes from its connection.";
export const BANKING_ACCOUNT_JOIN_UNAVAILABLE = 'These accounts can no longer be joined. Reload and try again.';
export const BANKING_ACCOUNT_JOIN_REPEATED = 'An account can be joined into one account only.';
export const BANKING_BALANCE_AMOUNT_INVALID = 'Enter an amount with at most two decimals.';
export const BANKING_CONSENT_EXPIRED = "Wisp's access to this bank has ended. Reconnect the bank.";

export const BANKING_PARTIAL_SYNC_ERROR = "Wisp couldn't sync some of this bank's data.";
export const BANKING_FAILED_SYNC_ERROR = "Wisp couldn't sync this bank.";
export const BANKING_RATE_LIMITED_SYNC_ERROR =
	'Wisp is asking this bank for data too often right now. The next automatic sync waits until the limit has passed.';
export const BANKING_PERSISTENCE_SYNC_ERROR = "Wisp couldn't save this sync.";
export const BANKING_SYNC_ALREADY_IN_PROGRESS = 'A bank sync is already running.';
export const BANKING_SYNC_CONNECTION_CHANGED = 'The bank connection changed during the sync. Try again.';
export const BANKING_REFRESH_CONTEXT_UNAVAILABLE =
	'This bank needs details from your browser to sync. Start the sync from Wisp in your browser.';

export const BANKING_TRANSACTION_NOT_FOUND = 'Bank transaction not found.';
export const CORRECTION_NOT_FOUND = 'Change not found.';
export const JOIN_UNDO_NOT_FOUND = 'Join not found.';
export const BANKING_RECURRING_SERIES_NOT_FOUND = 'Recurring payment not found.';
export const BANKING_RECURRING_CONTINUATION_CHANGED = 'This recurring payment changed. Try again.';
export const BANKING_RECURRING_SERIES_KEY_INVALID = 'Recurring payment key must be 32 lowercase hex characters.';
export const MERCHANT_LOGO_NOT_FOUND = 'Merchant logo not found.';
export const BANKING_TRANSACTION_SUMMARY_FUTURE_MONTH = "The summary month can't start after the given date.";
export const PERIOD_SPENDING_FUTURE_PERIOD = "The period can't start after the given date.";
export const PERIOD_IN_SCOPE = 'The report scope already names the period, so leave out $property.';
export const REPORT_CUSTOM_PERIOD_LENGTH = `A custom range in a report scope can cover at most ${REPORT_CUSTOM_PERIOD_MAX_DAYS} days.`;
export const CUSTOM_PERIOD_RANGE =
	'A custom range needs a last day on or after its first. Other periods take no last day.';
export const BANKING_BALANCE_TREND_RANGE = rangeMessage('balance trend', BALANCE_TREND_INTERVALS);
export const BANKING_TRANSACTION_CASH_FLOW_RANGE = rangeMessage('cash flow', CASH_FLOW_INTERVALS);
export const BANKING_TRANSACTION_BREAKDOWN_RANGE = rangeMessage('breakdown', BREAKDOWN_INTERVALS);
export const REPORT_HIDDEN_ACCOUNT =
	"A hidden account can't be in a report. Turn off Hide from lists and totals first.";
export const MERCHANT_NOT_FOUND = 'Merchant not found.';
export const REPORTING_CURRENCY_UNSUPPORTED = "Wisp can't convert amounts into this currency.";
export const MERCHANT_GROUP_ID_INVALID = 'Merchant id must be b_ or k_ followed by 32 lowercase hex characters.';
export const MERCHANT_PERIODS_RANGE = rangeMessage('merchant period', CASH_FLOW_INTERVALS);
export const MERCHANT_RANKING_FUTURE_PERIOD = "The ranked period can't start after the given date.";

export const TAG_NOT_FOUND = 'Tag not found.';
export const TAG_NAME_TAKEN = 'You already have a tag with this name.';
export const TAG_MERGE_SAME = 'Choose another tag to merge into.';
export const RECURRING_EXPECTED_RANGE = `The end date can't be before the start date. The range can cover at most ${RECURRING_EXPECTED_MAX_DAYS} days.`;
export const RECURRING_CHANGES_FUTURE_MONTH = "The month can't start after the given date.";
export const ONE_OFF_PURCHASES_FUTURE_PERIOD = "The period can't start after the given date.";
