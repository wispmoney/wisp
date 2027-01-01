import {z} from 'zod';

import type {PasswordReauthRequest} from './auth.js';
import {isPickableBankId} from './banks.js';

/** `GET /accounts/me`, also returned by signup, login and `PATCH /accounts/me`. */
export type Account = {
	id: string;
	/** Always empty: an app opened before names were removed fails without it. */
	name?: '';
	/** Null only for a demo. */
	email: string | null;
	/** Whether this is a demo: a throwaway account that is deleted an hour after its last use. */
	isDemo: boolean;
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
	/** When the first setup ended: it was skipped, or the first data was added. Null while it may still go on. */
	setupDoneAt: string | null;
	/**
	 * The bank picked for a file that isn't imported yet: a `BANK_LIST` id or `OTHER_BANK_ID`. Any import and a newly
	 * connected bank clear it.
	 */
	statementBankId: string | null;
	/** When the one reminder to add data goes out, or went out; null for an owner who asked for none. */
	addDataReminderAt: string | null;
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

type IntlWithZoneList = typeof Intl & {supportedValuesOf(key: 'timeZone'): string[]};

let supportedTimeZones: ReadonlySet<string> | undefined;

/**
 * The current IANA name of a time zone this runtime knows, or `UTC`, given its name or one of its old names; null for
 * anything else.
 */
export function supportedTimeZone(value: unknown): string | null {
	if (typeof value !== 'string' || value.length === 0 || value.length > 64) return null;
	let resolved: string;
	try {
		resolved = new Intl.DateTimeFormat('en-US', {timeZone: value}).resolvedOptions().timeZone;
	} catch {
		return null;
	}
	supportedTimeZones ??= new Set([...(Intl as IntlWithZoneList).supportedValuesOf('timeZone'), 'UTC']);
	if (!supportedTimeZones.has(resolved)) return null;
	return CURRENT_TIME_ZONE_NAMES.get(resolved) ?? resolved;
}

/** A time zone {@link supportedTimeZone} knows, read as its current name. */
const timeZoneName = () =>
	z.string().transform((value, context) => {
		const zone = supportedTimeZone(value);
		if (zone !== null && supportedTimeZone(zone) === zone) return zone;
		context.addIssue({code: 'custom', message: 'Must be a supported IANA time zone.'});
		return z.NEVER;
	});

const MONTH_START_DAY_MIN = 1;
const MONTH_START_DAY_MAX = 31;

const pickableBankId = () => z.string().refine(isPickableBankId, 'Must be a bank from the list.');

/** `PATCH /accounts/me`: the fields to change. */
export const accountUpdateRequestSchema = z.object({
	/** An IANA name the API supports, or `UTC`, stored as its current name; anything else is a 400. */
	timeZone: timeZoneName().optional(),
	aiCategorizationEnabled: z.boolean().optional(),
	monthStartDay: z.int().min(MONTH_START_DAY_MIN).max(MONTH_START_DAY_MAX).optional(),
	/** Ends the first setup without data; one that ended keeps its time. */
	setupDone: z.literal(true).optional(),
	statementBankId: pickableBankId().nullable().optional(),
	/** Closes Home's step that asks for an import reminder, for good. */
	importReminderStep: z.literal(false).optional(),
});
export type AccountUpdateRequest = z.output<typeof accountUpdateRequestSchema>;

/** `POST /accounts/me/computer-link` emails the owner a link to the file step of this bank, at their own address only. */
export const computerLinkRequestSchema = z.object({bankId: pickableBankId()});
export type ComputerLinkRequest = z.output<typeof computerLinkRequestSchema>;

/**
 * `PUT /accounts/me/add-data-reminder` asks for the one reminder, `DELETE` takes it back; both answer the
 * {@link Account}. It goes out this many days later, unless there is data by then.
 */
export const ADD_DATA_REMINDER_DAYS = 3;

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
