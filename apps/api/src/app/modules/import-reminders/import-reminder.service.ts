import {InjectQueue} from '@nestjs/bullmq';
import {Injectable, Logger, OnModuleInit} from '@nestjs/common';
import {
	IMPORT_REMINDERS_UNANSWERED_LIMIT,
	IMPORT_REMINDER_ERROR_MESSAGES,
	type ImportReminder,
	STATEMENT_OUT_OF_DATE_DAYS,
	endOfNumber,
	maskIbans,
	realAccountNames,
} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {randomBytes} from 'node:crypto';
import {DataSource, EntityManager, In, Not} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {createWebUrl} from '@core/config/web-url';
import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {EmailService} from '@core/email/email.service';
import {WispError} from '@core/errors/wisp.error';
import {addAccountJob} from '@core/queue/add-account-job';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {dateInTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {accountBank} from '@modules/banking/bank-identity';
import {maskedIban} from '@modules/banking/bank-text/iban';
import {sqlHiddenAccount} from '@modules/banking/bank-transaction-row-rules';
import {BANK_CONNECTION_PROVIDERS} from '@modules/banking/banking-sync.constants';
import {findListedBankAccounts} from '@modules/banking/connections/listed-bank-accounts';
import {ownedBankAccountSql} from '@modules/banking/owned-rows-sql';

import {
	IMPORT_REMINDER_QUEUE,
	IMPORT_REMINDER_SCHEDULER_ID,
	SEND_IMPORT_REMINDERS_JOB,
} from './import-reminder-queue.constants';

export const IMPORT_REMINDER_SUBJECT = 'Time to add your bank statement';
const reminderError = WispError.family(IMPORT_REMINDER_ERROR_MESSAGES);
const IMPORT_PATH = '/import';
const REMINDER_OFF_PATH = '/reminder-off';
const ONE_CLICK_PATH = '/api/import-reminders/one-click-unsubscribe';
const SEND_FROM_HOUR = 9;
const SEND_MINUTE = 5;
const RECENT_IMPORT_DAYS = 14;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

type ReminderRow = {
	id: string;
	day: number | null;
	unanswered: number;
	lastImportedAt: Date | null;
	sentAt: Date | null;
	timeZone: string;
};

type DueRow = Omit<ReminderRow, 'day' | 'unanswered'> & {
	day: number;
	token: string;
	accountId: string;
	email: string;
};

const lastImportedAtSql = (ownerIdPlaceholder: string) => `(SELECT max(i."createdAt") FROM "bank_imports" i
	WHERE i."accountId" = ${ownerIdPlaceholder} AND a."id" = ANY(i."bankAccountIds")) AS "lastImportedAt"`;

const quietUntil = (lastImportedAt: Date | null) => (lastImportedAt?.getTime() ?? 0) + RECENT_IMPORT_DAYS * DAY_MS;

export async function answerImportReminders(manager: EntityManager, bankAccountIds: readonly string[]): Promise<void> {
	if (bankAccountIds.length === 0) return;
	await manager
		.getRepository(BankAccount)
		.update(
			{id: In([...bankAccountIds]), importRemindersUnanswered: Not(0)},
			{...KEEP_UPDATED_AT, importRemindersUnanswered: 0},
		);
}

function nameInEmail(name: string): string {
	const masked = maskIbans(name);
	return masked === endOfNumber(name) ? `Bank account ${masked}` : masked;
}

// IANA: every time zone's day has ended by noon UTC the next day.
function lastRunOn(date: string, timeZone: string): number {
	let run = Date.parse(`${date}T12:00:00Z`) + DAY_MS + SEND_MINUTE * 60 * 1000;
	while (dateInTimeZone(new Date(run), timeZone) > date) run -= HOUR_MS;
	return run;
}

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
	const firstSend = Math.max(now.getTime(), quietUntil(lastImportedAt));
	const [year, month] = today.split('-').map(Number);
	for (let offset = 0; ; offset++) {
		const date = new Date(Date.UTC(year, month - 1 + offset, day)).toISOString().slice(0, 10);
		if ((date === today && sentToday) || lastRunOn(date, timeZone) < firstSend) continue;
		return date;
	}
}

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
		if (!row) throw reminderError(404, 'import_reminder_not_found');
		const updated = await this.dataSource
			.createQueryBuilder()
			.update(BankAccount)
			.set({
				...KEEP_UPDATED_AT,
				importReminderDay: () => ':day::smallint',
				importRemindersUnanswered: () =>
					'CASE WHEN "importReminderDay" IS NULL OR :day::smallint IS NULL THEN 0 ELSE "importRemindersUnanswered" END',
				importReminderToken: () => 'COALESCE("importReminderToken", :token)',
			})
			.where('"id" = :bankAccountId', {bankAccountId})
			.andWhere(ownedBankAccountSql(':accountId', '"id"'), {accountId})
			.setParameters({day, token: randomBytes(32).toString('base64url')})
			.returning(
				'"importReminderDay" AS "day", "importRemindersUnanswered" AS "unanswered", "importReminderSentAt" AS "sentAt"',
			)
			.execute();
		const [saved] = updated.raw as Array<Pick<ReminderRow, 'day' | 'unanswered' | 'sentAt'>>;
		return this.toReminder({...row, ...(saved ?? {day})});
	}

	async unsubscribe(token: string): Promise<void> {
		const {affected} = await this.dataSource
			.getRepository(BankAccount)
			.update({importReminderToken: token}, {...KEEP_UPDATED_AT, importReminderDay: null});
		if (affected === 0) throw reminderError(404, 'reminder_link_invalid');
	}

	async sendDue(): Promise<number> {
		const now = this.clock.now();
		const due = await this.dataSource
			.createQueryBuilder()
			.select(
				`a."id", ${lastImportedAtSql('o."id"')},
				a."importReminderDay" AS "day",
				a."importReminderSentAt" AS "sentAt", a."importReminderToken" AS "token",
				o."id" AS "accountId", o."email", o."timeZone"`,
			)
			.from('bank_accounts', 'a')
			.innerJoin('bank_connections', 'c', 'c."id" = a."bankConnectionId"')
			.innerJoin('accounts', 'o', ownedBankAccountSql('o."id"', 'a."id"'))
			.where('c."provider" = :provider', {provider: BANK_CONNECTION_PROVIDERS.FILE})
			.andWhere(`a."importReminderDay" IS NOT NULL AND NOT ${sqlHiddenAccount('a')}`)
			.andWhere('a."importRemindersUnanswered" < :limit AND o."isEmailVerified"', {
				limit: IMPORT_REMINDERS_UNANSWERED_LIMIT,
			})
			.andWhere('EXTRACT(DAY FROM :now::timestamptz AT TIME ZONE o."timeZone") = a."importReminderDay"', {now})
			.andWhere('EXTRACT(HOUR FROM :now::timestamptz AT TIME ZONE o."timeZone") >= :fromHour', {
				fromHour: SEND_FROM_HOUR,
			})
			.andWhere(
				`(a."importReminderSentAt" IS NULL
					OR (a."importReminderSentAt" AT TIME ZONE o."timeZone")::date <> (:now::timestamptz AT TIME ZONE o."timeZone")::date)`,
			)
			.getRawMany<DueRow>();
		let sent = 0;
		for (const row of due) {
			const today = dateInTimeZone(now, row.timeZone);
			if (now.getTime() < quietUntil(row.lastImportedAt)) continue;
			const account = (await this.namesInEmail(row.accountId)).get(row.id);
			if (account === undefined) continue;
			const {affected} = await this.dataSource
				.createQueryBuilder()
				.update(BankAccount)
				.set({
					...KEEP_UPDATED_AT,
					importReminderSentAt: now,
					importRemindersUnanswered: () => '"importRemindersUnanswered" + 1',
				})
				.where('"id" = :id AND "importReminderDay" = :day AND "importRemindersUnanswered" < :limit', {
					id: row.id,
					day: row.day,
					limit: IMPORT_REMINDERS_UNANSWERED_LIMIT,
				})
				.andWhere('"importReminderSentAt" IS NOT DISTINCT FROM :sentAt', {sentAt: row.sentAt})
				.execute();
			if (affected === 0) continue;
			try {
				await addAccountJob(this.dataSource.manager, row.accountId, async () => {
					await this.emailService.send(
						this.reminderEmail(row, account),
						row.accountId,
						`import-reminder:${row.id}:${today}`,
					);
					sent++;
				});
			} catch {
				this.logger.warn(`The import reminder for bank account ${row.id} could not be queued.`);
			}
		}
		if (sent > 0) this.logger.log(`Sent ${sent} import reminders.`);
		return sent;
	}

	private read(accountId: Account['id'], bankAccountId?: string): Promise<ReminderRow[]> {
		const query = this.dataSource
			.createQueryBuilder()
			.select(
				`a."id", a."importReminderDay" AS "day", a."importRemindersUnanswered" AS "unanswered",
				${lastImportedAtSql(':accountId')},
				a."importReminderSentAt" AS "sentAt", o."timeZone"`,
			)
			.from('bank_accounts', 'a')
			.innerJoin('bank_connections', 'c', 'c."id" = a."bankConnectionId"')
			.innerJoin('accounts', 'o', 'o."id" = :accountId')
			.where(ownedBankAccountSql(':accountId', 'a."id"'), {accountId})
			.andWhere('c."provider" = :provider', {provider: BANK_CONNECTION_PROVIDERS.FILE})
			.andWhere(`NOT ${sqlHiddenAccount('a')}`)
			.orderBy('a."createdAt"')
			.addOrderBy('a."id"');
		if (bankAccountId) query.andWhere('a."id" = :bankAccountId', {bankAccountId});
		return query.getRawMany<ReminderRow>();
	}

	private async namesInEmail(accountId: Account['id']): Promise<Map<string, string>> {
		const accounts = await findListedBankAccounts(this.dataSource.manager, accountId);
		return realAccountNames(
			accounts.map((account) => ({
				...account,
				bankName: accountBank(account),
				maskedIdentifier: maskedIban(account.iban),
			})),
			nameInEmail,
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

	private reminderEmail(row: DueRow, account: string) {
		const webBaseUrl = this.configurationService.get('WEB_BASE_URL');
		return {
			to: row.email,
			subject: IMPORT_REMINDER_SUBJECT,
			template: 'import-reminder',
			unsubscribe: {url: createWebUrl(`${ONE_CLICK_PATH}/${row.token}`, webBaseUrl)},
			context: {
				subject: IMPORT_REMINDER_SUBJECT,
				account,
				day: row.day,
				importUrl: createWebUrl(IMPORT_PATH, webBaseUrl),
				turnOffUrl: `${createWebUrl(REMINDER_OFF_PATH, webBaseUrl)}#${row.token}`,
			},
		};
	}
}
