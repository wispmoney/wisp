import {z} from 'zod';

import {type ErrorCopy, errorMessages} from './errors.js';
import {characterText} from './request-fields.js';

/** Which alerts the owner's devices receive. Bank alerts are on until the owner turns them off. */
export type NotificationPreferences = {
	/** A bank needs re-authorizing soon, or has stopped syncing. */
	bankConnections: boolean;
};

/** `GET /notifications` */
export type NotificationSettings = {
	/** The server's VAPID public key (base64url) for `PushManager.subscribe`; null when it can't send push. */
	publicKey: string | null;
	preferences: NotificationPreferences;
};

/** `PATCH /notifications/preferences` body. */
export const notificationPreferencesUpdateSchema = z.object({bankConnections: z.boolean().optional()});
export type NotificationPreferencesUpdate = z.output<typeof notificationPreferencesUpdateSchema>;

// Web Push: hosts of the browsers' push services: Apple, Google (Chrome, Edge on Android), Mozilla and Microsoft.
const PUSH_SERVICE_ENDPOINT =
	/^https:\/\/(?:[a-z0-9-]+\.)*(?:push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\/\S+$/;
const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

const pushEndpoint = characterText(0, 2048).regex(PUSH_SERVICE_ENDPOINT);

/** `DELETE /notifications/subscriptions` body. */
export const pushSubscriptionRemovalSchema = z.object({endpoint: pushEndpoint});
export type PushSubscriptionRemoval = z.output<typeof pushSubscriptionRemovalSchema>;

/** `PUT /notifications/subscriptions` body: `PushSubscription.toJSON()` from the browser. */
export const pushSubscriptionRegistrationSchema = pushSubscriptionRemovalSchema.extend({
	keys: z.object({
		p256dh: characterText(0, 128).regex(BASE64URL),
		auth: characterText(0, 64).regex(BASE64URL),
	}),
});
export type PushSubscriptionRegistration = z.output<typeof pushSubscriptionRegistrationSchema>;

/** An imported-files account is out of date once its newest import is more than this many days old. */
export const STATEMENT_OUT_OF_DATE_DAYS = 35;

/** The days of the month an import reminder can go out on: every month has them. */
export const IMPORT_REMINDER_FIRST_DAY = 1;
export const IMPORT_REMINDER_LAST_DAY = 28;

/** Reminders in a row with no import, after which they stop until the account's next import. */
export const IMPORT_REMINDERS_UNANSWERED_LIMIT = 2;

/** One imported-files account the owner can be reminded to import a statement for. */
export type ImportReminder = {
	bankAccountId: string;
	/** When its newest import ran; null when none is left. */
	lastImportedAt: string | null;
	/** Its newest import is more than `STATEMENT_OUT_OF_DATE_DAYS` days old. */
	outOfDate: boolean;
	/** The day of the month its reminder email goes out; null when the reminder is off. */
	day: number | null;
	/** The reminder is on, but stopped after `IMPORT_REMINDERS_UNANSWERED_LIMIT` emails with no import in between. */
	paused: boolean;
	/**
	 * `YYYY-MM-DD` on the owner's clock: the next reminder day its email can go out, today included until it has. A day
	 * whose last hourly send comes within 14 days of the newest import is passed over. Null while the
	 * reminder is off or stopped, or while file import is off.
	 */
	nextEmailDate: string | null;
};

/** `GET /import-reminders`: the owner's shown imported-files accounts, oldest first. */
export type ImportReminderList = {reminders: ImportReminder[]};

/** `PUT /import-reminders/:bankAccountId` body, answered with the account's {@link ImportReminder}. */
export const importReminderUpdateSchema = z.object({
	day: z.int().min(IMPORT_REMINDER_FIRST_DAY).max(IMPORT_REMINDER_LAST_DAY).nullable(),
});
export type ImportReminderUpdate = z.output<typeof importReminderUpdateSchema>;

/**
 * The code in a reminder email: the body of `POST /import-reminders/unsubscribe`, and the last part of the address a mail
 * app's unsubscribe button posts to. Answered 204, or 404 for no match.
 */
export const importReminderUnsubscribeSchema = z.object({token: z.string().regex(/^[A-Za-z0-9_-]{43}$/)});
export type ImportReminderUnsubscribe = z.output<typeof importReminderUnsubscribeSchema>;

/**
 * Why an import reminder request answered 404: the account is no shown imported-files account of the owner's
 * (`import_reminder_not_found`), or no reminder has the unsubscribe link's code (`reminder_link_invalid`).
 */
export type ImportReminderErrorCode = 'import_reminder_not_found' | 'reminder_link_invalid';

export const IMPORT_REMINDER_ERROR_COPY = {
	reminder_link_invalid: {
		title: "This link doesn't work",
		description: 'Log in and turn the reminder off in Settings › Notifications.',
	},
} satisfies Partial<Record<ImportReminderErrorCode, ErrorCopy>>;

export const IMPORT_REMINDER_ERROR_MESSAGES: Record<ImportReminderErrorCode, string> = {
	...errorMessages(IMPORT_REMINDER_ERROR_COPY),
	import_reminder_not_found: 'This reminder no longer exists.',
};
