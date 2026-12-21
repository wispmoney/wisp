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
export type NotificationPreferencesUpdate = Partial<NotificationPreferences>;

/** `PUT /notifications/subscriptions` body: `PushSubscription.toJSON()` from the browser. */
export type PushSubscriptionRegistration = {
	endpoint: string;
	keys: {p256dh: string; auth: string};
};

/** `DELETE /notifications/subscriptions` body. */
export type PushSubscriptionRemoval = {
	endpoint: string;
};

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
export type ImportReminderUpdate = {day: number | null};

/** `POST /import-reminders/unsubscribe` body: the code in a reminder email's link. Answered 204, or 404 for no match. */
export type ImportReminderUnsubscribe = {token: string};

/**
 * Why an import reminder request answered 404: the account is no shown imported-files account of the owner's, or no
 * reminder has the unsubscribe link's code.
 */
export type ImportReminderErrorCode = 'import_reminder_not_found';

export const IMPORT_REMINDER_ERROR_MESSAGES: Record<ImportReminderErrorCode, string> = {
	import_reminder_not_found: 'This reminder no longer exists.',
};
