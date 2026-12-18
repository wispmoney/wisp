import type {PasswordReauthRequest} from './auth.js';

/** `GET /accounts/me`, also returned by signup, login and `PATCH /accounts/me`. */
export type Account = {
	id: string;
	name: string;
	email: string;
	isEmailVerified: boolean;
	/** The reporting currency (`GET /reporting-currency`); null until one is set. */
	baseCurrency: string | null;
	/** IANA name of the owner's time zone (`Europe/Lisbon`); alert quiet hours and the MCP default date follow it. */
	timeZone: string;
	/** Whether the account may connect and sync banks; without it, it imports statement files only. */
	bankSyncEnabled: boolean;
	/** Whether login asks for an authenticator app's code after the password. */
	twoFactorEnabled: boolean;
	/** When the password was last set; null for an account whose password was set before Wisp kept this. */
	passwordChangedAt: string | null;
	/** Whether the account may open the operator stats page, once its session passed two-factor authentication. */
	isOperator: boolean;
	/**
	 * Whether new transactions go to the AI provider to be categorized. Off, they get only the own-transfer and
	 * exchange rules and the owner's own picks, and stay uncategorized.
	 */
	aiCategorizationEnabled: boolean;
	/**
	 * Whether Home asks the owner to set an import reminder. Accounts made before reminders existed are never asked.
	 */
	importReminderStep: boolean;
	/**
	 * The day of the month the owner's months start on, 1 to 31: a month starts on it, or on the last day of a month too
	 * short for it, and ends the day before the next one starts. Reports with a report scope follow it.
	 */
	monthStartDay: number;
	createdAt: string;
	updatedAt: string;
};

export const ACCOUNT_NAME_MAX_LENGTH = 100;

/** `PATCH /accounts/me`: the fields to change. */
export type AccountUpdateRequest = {
	/** 1 to `ACCOUNT_NAME_MAX_LENGTH` characters. */
	name?: string;
	/** An IANA name the API supports, or `UTC`; anything else is a 400. */
	timeZone?: string;
	aiCategorizationEnabled?: boolean;
	/** A whole number from `MONTH_START_DAY_MIN` to `MONTH_START_DAY_MAX`. */
	monthStartDay?: number;
};

export const MONTH_START_DAY_MIN = 1;
export const MONTH_START_DAY_MAX = 31;

/** `GET /accounts/me/ai-allowance`: how many transactions the AI may still categorize for the account. */
export type AiAllowance = {
	/** Transactions the AI may categorize today. */
	left: number;
	/** The most the allowance holds; it never refills past this. */
	max: number;
	/** Transactions added back each day (Amsterdam time). */
	dailyRefill: number;
};

/** `DELETE /accounts/me` */
export type AccountDeleteRequest = PasswordReauthRequest;

/** The confirmation most account, auth and session actions return. */
export type MessageResponse = {
	message: string;
};
