import {InjectQueue} from '@nestjs/bullmq';
import {Injectable, Logger, NotFoundException, OnModuleInit} from '@nestjs/common';
import {IMPORT_REMINDERS_UNANSWERED_LIMIT, type ImportReminder, STATEMENT_OUT_OF_DATE_DAYS} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {randomBytes} from 'node:crypto';
import {DataSource, EntityManager} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {createWebUrl} from '@core/config/web-url';
import {EmailService} from '@core/email/email.service';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {
	IMPORT_REMINDER_QUEUE,
	IMPORT_REMINDER_SCHEDULER_ID,
	SEND_IMPORT_REMINDERS_JOB,
} from '@core/queue/queue.constants';
import {dateInTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {BANK_CONNECTION_PROVIDERS} from '@modules/banking/services/banking-sync.constants';

export const IMPORT_REMINDER_SUBJECT = 'Time to import your bank statement';
const IMPORT_REMINDER_NOT_FOUND = 'This reminder no longer exists.';
/** The path of the web page a reminder email links to, which turns that reminder off with the code after `#`. */
const REMINDER_OFF_PATH = '/reminder-off';
/** Reminders go out from this hour on the owner's clock, so none arrives at night. */
const SEND_FROM_HOUR = 9;
const SEND_MINUTE = 5;
/** A reminder day this soon after an import into the account sends nothing and counts nothing: the owner just did it. */
const RECENT_IMPORT_DAYS = 14;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

type ReminderRow = {
	id: string;
	day: number | null;
	unanswered: number;
	lastImportedAt: Date | null;
	sentAt: Date | null;
	timeZone: string;
};

type DueRow = {
	id: string;
	alias: string | null;
	details: string | null;
	name: string | null;
	maskedIdentifier: string | null;
	iban: string | null;
	lastImportedAt: Date | null;
	day: number;
	sentAt: Date | null;
	token: string;
	accountId: string;
	email: string;
	timeZone: string;
};

/** Resets the reminder count of the accounts an import wrote to: the owner answered them. */
export async function answerImportReminders(manager: EntityManager, bankAccountIds: readonly string[]): Promise<void> {
	if (bankAccountIds.length === 0) return;
	await manager.query(
		`UPDATE "bank_accounts" SET "importRemindersUnanswered" = 0
		WHERE "id" = ANY($1) AND "importRemindersUnanswered" <> 0`,
		[bankAccountIds],
	);
}

/** An unnamed imported account is named by its IBAN, which an email shows only as its last four characters. */
function accountName(row: DueRow): string {
	const named = row.alias || row.details || row.name;
	if (named && !IBAN.test(named.replace(/\s/g, '').toUpperCase())) return named;
	const digits = (row.maskedIdentifier ?? row.iban ?? named ?? '').replace(/[^0-9A-Za-z]/g, '').slice(-4);
	if (digits) return `Bank account ••${digits}`;
	return 'your imported account';
}

/**
 * The last run on `date` on the owner's clock. The job runs at `SEND_MINUTE` past each UTC hour, so in a zone offset
 * by part of an hour it is not at 23:05. Every zone's day has ended by noon UTC the next day.
 */
function lastRunOn(date: string, timeZone: string): number {
	let run = Date.parse(`${date}T12:00:00Z`) + DAY_MS + SEND_MINUTE * 60 * 1000;
	while (dateInTimeZone(new Date(run), timeZone) > date) run -= HOUR_MS;
	return run;
}

/**
 * The first reminder day from today on the owner's clock on which `sendDue` emails: one with an hourly run still to come
 * after the recent-import pause ends, and not one it already emailed on. Days run from 1 to 28, so every month has one.
 */
function nextEmailDate(
	{
		day,
		lastImportedAt,
		sentAt,
		timeZone,
	}: Pick<ReminderRow, 'lastImportedAt' | 'sentAt' | 'timeZone'> & {day: number},
	now: Date,
): string {
	const today = dateInTimeZone(now, timeZone);
	const sentToday = sentAt !== null && dateInTimeZone(sentAt, timeZone) === today;
	const firstSend = Math.max(now.getTime(), (lastImportedAt?.getTime() ?? 0) + RECENT_IMPORT_DAYS * DAY_MS);
	const [year, month] = today.split('-').map(Number);
	for (let offset = 0; ; offset++) {
		const date = new Date(Date.UTC(year, month - 1 + offset, day)).toISOString().slice(0, 10);
		if ((date === today && sentToday) || lastRunOn(date, timeZone) < firstSend) continue;
		return date;
	}
}

/**
 * An owner's imported-files accounts as import reminders: whether each is out of date, and the monthly email the owner
 * turned on for it. The email goes out hourly on the picked day once it is past `SEND_FROM_HOUR` on the owner's clock.
 */
@Injectable()
export class ImportReminderService implements OnModuleInit {
	private readonly logger = new Logger(ImportReminderService.name);

	constructor(
		private readonly dataSource: DataSource,
		@InjectQueue(IMPORT_REMINDER_QUEUE) private readonly queue: Queue,
		private readonly emailService: EmailService,
		private readonly configurationService: ConfigurationService,
		private readonly clock: Clock,
	) {}

	async onModuleInit(): Promise<void> {
		await bootstrapJobScheduler(
			this.queue,
			{
				schedulerId: IMPORT_REMINDER_SCHEDULER_ID,
				jobName: SEND_IMPORT_REMINDERS_JOB,
				pattern: `${SEND_MINUTE} * * * *`,
			},
			{
				enabled: this.scheduled(),
				configurationService: this.configurationService,
				logger: this.logger,
			},
		);
	}

	private scheduled(): boolean {
		return this.configurationService.get('FILE_IMPORT_ENABLED') === true;
	}

	async list(accountId: Account['id']): Promise<ImportReminder[]> {
		return (await this.read(accountId)).map((row) => this.toReminder(row));
	}

	async update(accountId: Account['id'], bankAccountId: string, day: number | null): Promise<ImportReminder> {
		const [row] = await this.read(accountId, bankAccountId);
		if (!row) throw new NotFoundException(IMPORT_REMINDER_NOT_FOUND);
		// Turning it on starts the count again. Another day doesn't: the owner's reminders share one, so moving it says
		// nothing about a reminder that stopped.
		await this.dataSource.query(
			`UPDATE "bank_accounts" SET "importReminderDay" = $2::smallint,
				"importRemindersUnanswered" =
					CASE WHEN "importReminderDay" IS NULL OR $2::smallint IS NULL THEN 0 ELSE "importRemindersUnanswered" END,
				"importReminderToken" = COALESCE("importReminderToken", $3)
			WHERE "id" = $1
				AND "bankConnectionId" IN (SELECT "id" FROM "bank_connections" WHERE "accountId" = $4)`,
			[bankAccountId, day, randomBytes(32).toString('base64url'), accountId],
		);
		const [saved] = await this.read(accountId, bankAccountId);
		return this.toReminder(saved ?? {...row, day});
	}

	/** Turns off the reminder whose email carried `token`; a reminder already off stays off. */
	async unsubscribe(token: string): Promise<void> {
		const [, updated] = await this.dataSource.query<[unknown, number]>(
			`UPDATE "bank_accounts" SET "importReminderDay" = NULL WHERE "importReminderToken" = $1`,
			[token],
		);
		if (updated === 0) throw new NotFoundException(IMPORT_REMINDER_NOT_FOUND);
	}

	/** Emails every reminder due now; answers how many were sent. */
	async sendDue(): Promise<number> {
		const now = this.clock.now();
		const due = await this.dataSource.query<DueRow[]>(
			`SELECT a."id", a."alias", a."details", a."name", a."maskedIdentifier", a."iban",
				(SELECT max(i."createdAt") FROM "bank_imports" i
					WHERE i."accountId" = o."id" AND a."id" = ANY(i."bankAccountIds")) AS "lastImportedAt",
				a."importReminderDay" AS "day",
				a."importReminderSentAt" AS "sentAt", a."importReminderToken" AS "token",
				o."id" AS "accountId", o."email", o."timeZone"
			FROM "bank_accounts" a
			JOIN "bank_connections" c ON c."id" = a."bankConnectionId"
			JOIN "accounts" o ON o."id" = c."accountId"
			WHERE c."provider" = $1 AND a."importReminderDay" IS NOT NULL AND NOT a."isHidden"
				AND a."importRemindersUnanswered" < $2 AND o."isEmailVerified"
				AND EXTRACT(DAY FROM $3::timestamptz AT TIME ZONE o."timeZone") = a."importReminderDay"
				AND EXTRACT(HOUR FROM $3::timestamptz AT TIME ZONE o."timeZone") >= $4
				AND (a."importReminderSentAt" IS NULL
					OR (a."importReminderSentAt" AT TIME ZONE o."timeZone")::date <> ($3::timestamptz AT TIME ZONE o."timeZone")::date)`,
			[BANK_CONNECTION_PROVIDERS.FILE, IMPORT_REMINDERS_UNANSWERED_LIMIT, now, SEND_FROM_HOUR],
		);
		let sent = 0;
		for (const row of due) {
			const today = dateInTimeZone(now, row.timeZone);
			if (row.lastImportedAt && now.getTime() - row.lastImportedAt.getTime() < RECENT_IMPORT_DAYS * DAY_MS)
				continue;
			// Claimed before sending, so a run that overlaps this one sends nothing for the same reminder.
			const [, claimed] = await this.dataSource.query<[unknown, number]>(
				`UPDATE "bank_accounts"
				SET "importReminderSentAt" = $2, "importRemindersUnanswered" = "importRemindersUnanswered" + 1
				WHERE "id" = $1 AND "importReminderDay" = $3 AND "importRemindersUnanswered" < $4
					AND "importReminderSentAt" IS NOT DISTINCT FROM $5`,
				[row.id, now, row.day, IMPORT_REMINDERS_UNANSWERED_LIMIT, row.sentAt],
			);
			if (claimed === 0) continue;
			try {
				await this.emailService.send(
					{to: row.email, subject: IMPORT_REMINDER_SUBJECT, text: this.reminderText(row)},
					row.accountId,
					`import-reminder:${row.id}:${today}`,
				);
				sent++;
			} catch {
				this.logger.warn(`The import reminder for bank account ${row.id} could not be queued.`);
			}
		}
		if (sent > 0) this.logger.log(`Sent ${sent} import reminders.`);
		return sent;
	}

	private read(accountId: Account['id'], bankAccountId?: string): Promise<ReminderRow[]> {
		return this.dataSource.query<ReminderRow[]>(
			`SELECT a."id", a."importReminderDay" AS "day", a."importRemindersUnanswered" AS "unanswered",
				(SELECT max(i."createdAt") FROM "bank_imports" i
					WHERE i."accountId" = $1 AND a."id" = ANY(i."bankAccountIds")) AS "lastImportedAt",
				a."importReminderSentAt" AS "sentAt", o."timeZone"
			FROM "bank_accounts" a
			JOIN "bank_connections" c ON c."id" = a."bankConnectionId"
			JOIN "accounts" o ON o."id" = c."accountId"
			WHERE c."accountId" = $1 AND c."provider" = $2 AND NOT a."isHidden" AND ($3::uuid IS NULL OR a."id" = $3)
			ORDER BY a."createdAt", a."id"`,
			[accountId, BANK_CONNECTION_PROVIDERS.FILE, bankAccountId ?? null],
		);
	}

	private toReminder(row: ReminderRow): ImportReminder {
		const {id, day, unanswered, lastImportedAt} = row;
		const now = this.clock.now();
		const paused = day !== null && unanswered >= IMPORT_REMINDERS_UNANSWERED_LIMIT;
		return {
			bankAccountId: id,
			lastImportedAt: lastImportedAt?.toISOString() ?? null,
			outOfDate:
				lastImportedAt !== null &&
				now.getTime() - lastImportedAt.getTime() > STATEMENT_OUT_OF_DATE_DAYS * DAY_MS,
			day,
			paused,
			nextEmailDate: day === null || paused || !this.scheduled() ? null : nextEmailDate({...row, day}, now),
		};
	}

	private reminderText(row: DueRow): string {
		const webBaseUrl = this.configurationService.get('WEB_BASE_URL');
		const account = accountName(row);
		return [
			`It's time to import the newest statement for ${account}.`,
			'',
			`Download the statement file from your bank's website and add it in Wisp:`,
			createWebUrl('/', webBaseUrl),
			'',
			`This reminder comes on day ${row.day} of each month. It stops after two reminders in a row with no import, and starts again with your next import.`,
			'',
			'Turn off this reminder:',
			`${createWebUrl(REMINDER_OFF_PATH, webBaseUrl)}#${row.token}`,
			'',
		].join('\n');
	}
}
