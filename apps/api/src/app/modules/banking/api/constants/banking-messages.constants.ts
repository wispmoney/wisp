import {
	BANK_CONNECTION_ERROR_MESSAGES,
	type BalanceTrendInterval,
	MAX_RANGE_PERIODS,
	RECURRING_EXPECTED_MAX_DAYS,
} from '@wisp/contracts';

const RANGE_UNITS: Record<BalanceTrendInterval, string> = {
	day: 'days',
	week: 'weeks',
	month: 'months',
	quarter: 'quarters',
	year: 'years',
};

export const RANGE_BACKWARDS = "The end date can't be before the start date.";
export const RANGE_AFTER_AS_OF = "The end date can't be after the given date.";
export const rangeTooLong = (interval: BalanceTrendInterval) =>
	`A report by ${interval} can cover at most ${MAX_RANGE_PERIODS[interval]} ${RANGE_UNITS[interval]}, counting partial ones.`;

export const BANKING_CONSENT_EXPIRED = BANK_CONNECTION_ERROR_MESSAGES.bank_access_ended;

export const BANKING_PARTIAL_SYNC_ERROR = "Wisp couldn't sync some of this bank's data.";
export const BANKING_FAILED_SYNC_ERROR = BANK_CONNECTION_ERROR_MESSAGES.sync_failed;
export const BANKING_RATE_LIMITED_SYNC_ERROR =
	'Wisp is asking this bank for data too often right now. The next automatic sync waits until the limit has passed.';
export const BANKING_PERSISTENCE_SYNC_ERROR = BANK_CONNECTION_ERROR_MESSAGES.sync_not_saved;

export const BANKING_RECURRING_SERIES_KEY_INVALID = 'Recurring payment key must be 32 lowercase hex characters.';
export const BANKING_TRANSACTION_SUMMARY_FUTURE_MONTH = "The summary month can't start after the given date.";
export const PERIOD_SPENDING_FUTURE_PERIOD = "The period can't start after the given date.";
export const MERCHANT_GROUP_ID_INVALID = 'Merchant id must be b_ or k_ followed by 32 lowercase hex characters.';
export const MERCHANT_RANKING_FUTURE_PERIOD = "The ranked period can't start after the given date.";

export const RECURRING_EXPECTED_TOO_LONG = `The range can cover at most ${RECURRING_EXPECTED_MAX_DAYS} days.`;
export const RECURRING_CHANGES_FUTURE_MONTH = "The month can't start after the given date.";
export const ONE_OFF_PURCHASES_FUTURE_PERIOD = "The period can't start after the given date.";
export const JOIN_REPEATED = 'Each imported account can be joined into one account only.';
export const KEEP_APART_JOINED = "A pair can't be both joined and kept apart.";
export const TAG_MERGE_SAME = "A tag can't be merged into itself.";
