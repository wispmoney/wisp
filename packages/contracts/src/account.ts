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
	/** Whether new transactions go to the AI provider to be categorized. */
	aiCategorizationEnabled: boolean;
	/** Whether Home asks the owner to set an import reminder. */
	importReminderStep: boolean;
	/**
	 * The day of the month the owner's months start on, 1 to 31: a month starts on it, or on the last day of a month too
	 * short for it, and ends the day before the next one starts. Reports with a report scope follow it.
	 */
	monthStartDay: number;
	createdAt: string;
	updatedAt: string;
};

/**
 * IANA's old names that Node.js and Chromium still resolve some time zones to, each with its current name. The API stores
 * the current name, since the tzdata in the Postgres image lacks the old ones; Settings finds a zone by either.
 */
export const CURRENT_TIME_ZONE_NAMES: ReadonlyMap<string, string> = new Map([
	['Africa/Asmera', 'Africa/Asmara'],
	['America/Buenos_Aires', 'America/Argentina/Buenos_Aires'],
	['America/Catamarca', 'America/Argentina/Catamarca'],
	['America/Cordoba', 'America/Argentina/Cordoba'],
	['America/Godthab', 'America/Nuuk'],
	['America/Indianapolis', 'America/Indiana/Indianapolis'],
	['America/Jujuy', 'America/Argentina/Jujuy'],
	['America/Louisville', 'America/Kentucky/Louisville'],
	['America/Mendoza', 'America/Argentina/Mendoza'],
	['Asia/Calcutta', 'Asia/Kolkata'],
	['Asia/Katmandu', 'Asia/Kathmandu'],
	['Asia/Rangoon', 'Asia/Yangon'],
	['Asia/Saigon', 'Asia/Ho_Chi_Minh'],
	['Atlantic/Faeroe', 'Atlantic/Faroe'],
	['Europe/Kiev', 'Europe/Kyiv'],
	['Pacific/Enderbury', 'Pacific/Kanton'],
	['Pacific/Ponape', 'Pacific/Pohnpei'],
	['Pacific/Truk', 'Pacific/Chuuk'],
]);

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
