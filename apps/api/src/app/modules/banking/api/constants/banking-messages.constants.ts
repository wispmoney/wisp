import {
	BALANCE_TREND_INTERVALS,
	BANK_CONNECTION_ERROR_MESSAGES,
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

export const BANKING_ACCOUNT_REMOVAL_CONFIRMATION_REQUIRED = 'Type DELETE to remove this account for good.';
export const BANKING_ACCOUNT_BANK_NAME_REQUIRED = "Enter the bank's name.";
export const BANKING_BALANCE_AMOUNT_INVALID = 'Enter an amount with at most two decimals.';
export const BANKING_CONSENT_EXPIRED = BANK_CONNECTION_ERROR_MESSAGES.bank_access_ended;

export const BANKING_PARTIAL_SYNC_ERROR = "Wisp couldn't sync some of this bank's data.";
export const BANKING_FAILED_SYNC_ERROR = BANK_CONNECTION_ERROR_MESSAGES.sync_failed;
export const BANKING_RATE_LIMITED_SYNC_ERROR =
	'Wisp is asking this bank for data too often right now. The next automatic sync waits until the limit has passed.';
export const BANKING_PERSISTENCE_SYNC_ERROR = BANK_CONNECTION_ERROR_MESSAGES.sync_not_saved;

export const BANKING_RECURRING_SERIES_KEY_INVALID = 'Recurring payment key must be 32 lowercase hex characters.';
export const BANKING_TRANSACTION_SUMMARY_FUTURE_MONTH = "The summary month can't start after the given date.";
export const PERIOD_SPENDING_FUTURE_PERIOD = "The period can't start after the given date.";
export const PERIOD_IN_SCOPE = 'The report scope already names the period, so leave out $property.';
export const REPORT_CUSTOM_PERIOD_LENGTH = `A custom range in a report scope can cover at most ${REPORT_CUSTOM_PERIOD_MAX_DAYS} days.`;
export const CUSTOM_PERIOD_RANGE =
	'A custom range needs a last day on or after its first. Other periods take no last day.';
export const BANKING_BALANCE_TREND_RANGE = rangeMessage('balance trend', BALANCE_TREND_INTERVALS);
export const BANKING_TRANSACTION_CASH_FLOW_RANGE = rangeMessage('cash flow', CASH_FLOW_INTERVALS);
export const BANKING_TRANSACTION_BREAKDOWN_RANGE = rangeMessage('breakdown', BREAKDOWN_INTERVALS);
export const MERCHANT_GROUP_ID_INVALID = 'Merchant id must be b_ or k_ followed by 32 lowercase hex characters.';
export const MERCHANT_PERIODS_RANGE = rangeMessage('merchant period', CASH_FLOW_INTERVALS);
export const MERCHANT_RANKING_FUTURE_PERIOD = "The ranked period can't start after the given date.";

export const RECURRING_EXPECTED_RANGE = `The end date can't be before the start date. The range can cover at most ${RECURRING_EXPECTED_MAX_DAYS} days.`;
export const RECURRING_CHANGES_FUTURE_MONTH = "The month can't start after the given date.";
export const ONE_OFF_PURCHASES_FUTURE_PERIOD = "The period can't start after the given date.";
export const JOIN_REPEATED = 'Each imported account can be joined into one account only.';
export const KEEP_APART_JOINED = "A pair can't be both joined and kept apart.";
export const TAG_MERGE_SAME = "A tag can't be merged into itself.";
