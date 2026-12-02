/** Why `/operator/*` refused a signed-in account. */
export type OperatorErrorCode = 'not_operator' | 'operator_two_step_off' | 'operator_two_step_session';

/** Sign-ups and activations in one week, Monday to Sunday in Amsterdam time. */
export type OperatorWeekCounts = {
	/** The week's Monday, `YYYY-MM-DD`. */
	week: string;
	signUps: number;
	/** Accounts whose first file import was this week. */
	activated: number;
};

/**
 * The launch counts over confirmed accounts, leaving out not-counted ones and including the anonymous rows deleted
 * accounts leave behind.
 */
export type OperatorCounts = {
	signUps: number;
	/** Accounts with at least one completed file import, undone ones included. */
	activated: number;
	/** Of `backInWeekFourBase`, those that opened the app on days 22–35 after activation. */
	backInWeekFour: number;
	/** Activated accounts whose day 35 has passed. */
	backInWeekFourBase: number;
	/**
	 * Activated accounts with a kept import adding rows, or a visit in the last 30 days, at least 21 days after
	 * activation.
	 */
	returning: number;
	/** Oldest first, from the first week with a sign-up or activation to this one, empty weeks included. */
	weeks: OperatorWeekCounts[];
};

export type OperatorSourceCounts = OperatorCounts & {
	/** The sign-up `?ref=`, else the referring site's host, else `direct`. */
	source: string;
};

/** The kill-criteria bars the counts are judged against at the month-3 checkpoint. */
export type OperatorBars = {
	activated: number;
	/** A share between 0 and 1. */
	backInWeekFourShare: number;
	returning: number;
};

/** `GET /operator/stats` */
export type OperatorStats = {
	/** The day the counts are for, `YYYY-MM-DD` in Amsterdam time. */
	asOf: string;
	bars: OperatorBars;
	total: OperatorCounts;
	/** Most sign-ups first. */
	sources: OperatorSourceCounts[];
};
