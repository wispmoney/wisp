import {z} from 'zod';

import {type ErrorCopy, errorMessages} from './errors.js';
import {characterText, emailAddress} from './request-fields.js';

/** Why `/operator/*` refused a signed-in account. */
export const OPERATOR_ERROR_CODES = ['not_operator', 'operator_two_factor_off', 'operator_two_factor_session'] as const;
export type OperatorErrorCode = (typeof OPERATOR_ERROR_CODES)[number];

export const OPERATOR_ERROR_COPY: Record<OperatorErrorCode, ErrorCopy> = {
	not_operator: {
		title: 'Only the operator can open this page',
		description: 'Log in with an operator account to open it.',
	},
	operator_two_factor_off: {
		title: 'Two-factor authentication is off',
		description: 'Turn it on in Settings › Login and security to open the stats page.',
	},
	operator_two_factor_session: {
		title: 'Log in again with your code',
		description: 'The stats page opens after a login with a code from your authenticator app or a backup code.',
	},
};

export const OPERATOR_ERROR_MESSAGES: Record<OperatorErrorCode, string> = errorMessages(OPERATOR_ERROR_COPY);

/** Sign-ups and activations in one week, Monday to Sunday in Amsterdam time. */
export type OperatorWeekCounts = {
	/** The week's Monday, `YYYY-MM-DD`. */
	week: string;
	signUps: number;
	/** Accounts whose first file import was this week. */
	activated: number;
};

/**
 * The account counts over confirmed accounts, leaving out not-counted ones and including the anonymous rows deleted
 * accounts leave behind.
 */
export type OperatorCounts = {
	signUps: number;
	/** Accounts with a first-import date: a completed file import, even one later undone or removed. */
	activated: number;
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

/** `GET /operator/stats` */
export type OperatorStats = {
	/** The day the counts are for, `YYYY-MM-DD` in Amsterdam time. */
	asOf: string;
	total: OperatorCounts;
	/** Most sign-ups first. */
	sources: OperatorSourceCounts[];
};

/** Longest support banner the operator can set. */
export const SUPPORT_BANNER_MAX_LENGTH = 500;
/** Highest daily sign-up limit the operator can set. */
export const SIGN_UP_DAILY_LIMIT_MAX = 100_000;
/** Highest number of demos at once the operator can set. */
export const DEMO_LIMIT_MAX = 100_000;

/** `GET /operator/settings`, and the reply to `PATCH /operator/settings`. */
export type OperatorControlSettings = {
	/** The support banner on Help and in Settings; empty means none. */
	supportBanner: string;
	/** Sign-ups allowed per day (Amsterdam time) before sign-up pauses until midnight; 0 closes sign-up. */
	signUpDailyLimit: number;
	/** Whether visitors can start a demo. */
	demoOpen: boolean;
	/** Demos that may exist at once; past it, a start answers `busy`. */
	demoLimit: number;
	/** Demos that exist now. */
	demosAlive: number;
};

/** `PATCH /operator/settings`: only the settings to change. The banner is cut of surrounding spaces. */
export const operatorControlSettingsUpdateSchema = z.object({
	supportBanner: z.string().trim().pipe(characterText(0, SUPPORT_BANNER_MAX_LENGTH)).optional(),
	signUpDailyLimit: z.int().min(0).max(SIGN_UP_DAILY_LIMIT_MAX).optional(),
	demoOpen: z.boolean().optional(),
	demoLimit: z.int().min(0).max(DEMO_LIMIT_MAX).optional(),
});
export type OperatorControlSettingsUpdate = z.output<typeof operatorControlSettingsUpdateSchema>;

/** `PUT /operator/not-counted`: marks the account with this email as not counted, or counted again. */
export const notCountedRequestSchema = z.object({email: emailAddress(), notCounted: z.boolean()});
export type NotCountedRequest = z.output<typeof notCountedRequestSchema>;

/** Whether an account has the email. Nothing else about the account is given. */
export type NotCountedResult = {
	matched: boolean;
};

export type OperatorControl = 'support_banner' | 'sign_up_daily_limit' | 'not_counted' | 'demo_open' | 'demo_limit';

/** One change an operator made with a control. */
export type OperatorChange = {
	control: OperatorControl;
	/** The new banner text or limit, `set` or `cleared` for the not-counted flag, or `open` or `closed` for the demo. */
	value: string;
	/** The operator's email, or `null` once that account is deleted. */
	operator: string | null;
	/** ISO timestamp. */
	at: string;
};

/** `GET /operator/changes`: the latest control changes, newest first. */
export type OperatorChanges = {
	changes: OperatorChange[];
};

/**
 * What a model call was for: categorizing rows, categorizing them again with a merchant lookup's results, naming the
 * business behind merchants, checking that a website is the merchant's, or working out an unknown file's columns.
 */
export type AiCallKind =
	'CATEGORIZE' | 'CATEGORIZE_AFTER_LOOKUP' | 'MERCHANT_IDENTIFICATION' | 'MERCHANT_SITE_CHECK' | 'COLUMN_MAPPER';

type OperatorAiSpendByKind = {
	kind: AiCallKind;
	calls: number;
	/** USD at list price; calls without a list price add nothing. */
	costUsd: number;
};

/** `GET /operator/ai-spend`: this month's model calls, every account included, against the AI credit. */
export type OperatorAiSpend = {
	/** The first and last day of this month (`YYYY-MM-DD`, Amsterdam time); the credit renews on the 1st. */
	periodStart: string;
	periodEnd: string;
	creditUsd: number;
	/** USD at list price. */
	spentUsd: number;
	/** Calls to a model without a list price, so missing from `spentUsd`. */
	unpricedCalls: number;
	/** Every kind with a call this period, most spent first. */
	kinds: OperatorAiSpendByKind[];
};

/** "Tell us your bank" requests for one bank, named as the app lists it or as first typed. */
export type OperatorBankRequests = {
	bank: string;
	/** ISO 3166-1 alpha-2, sorted. */
	countries: string[];
	requests: number;
	accounts: number;
	/** The accounts that named PDF as the bank's only file. */
	pdfOnlyAccounts: number;
};

/** Mapper layouts owners confirmed for one picked bank. */
export type OperatorBankLayouts = {
	bank: string;
	layouts: number;
	accounts: number;
};

/** Files of one verified bank that none of its own layouts read. */
export type OperatorLayoutMisses = {
	bankId: string;
	bank: string;
	misses: number;
	accounts: number;
	/** The latest miss's day, `YYYY-MM-DD` in Amsterdam time. */
	lastOn: string;
};

/** `GET /operator/banks`: which banks to add or fix, from counted accounts only. Each list has the most first. */
export type OperatorBanks = {
	requests: OperatorBankRequests[];
	layouts: OperatorBankLayouts[];
	misses: OperatorLayoutMisses[];
};
