import {InjectQueue} from '@nestjs/bullmq';
import {Injectable, Logger, OnModuleInit} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {Queue} from 'bullmq';
import {DataSource, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {createWebUrl} from '@core/config/web-url';
import {EmailService} from '@core/email/email.service';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {
	ACCOUNT_CLEANUP_QUEUE,
	CLEAN_UP_INACTIVE_ACCOUNTS_JOB,
	INACTIVE_ACCOUNT_CLEANUP_SCHEDULER_ID,
} from '@core/queue/queue.constants';
import {APP_TIME_ZONE, dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';

import {AccountDeletionService} from './account-deletion.service';
import {Account} from './account.entity';

type Step = 'first' | 'second' | 'delete';

type DueRow = {
	id: string;
	email: string;
	lastVisitOn: string | null;
	firstWarningOn: string | null;
	secondWarningOn: string | null;
	step: Step | null;
	deleteOn: string;
};

/**
 * The accounts due a step today (`$1`, `YYYY-MM-DD`), or only account `$2` when given. An account is unused since the
 * latest of its last visit, its last import (kept or undone) and `inactivityCountsFrom`. A warning counts only when
 * sent after that day, so a visit or an import voids the warnings before it. The first warning goes out 23 months in
 * and names a deletion day at least a month away; the second goes out 15 days before that day and moves it to at least
 * 14 days away; the account is deleted on it.
 */
const DUE_SQL = `
	SELECT a."id", a."email", a."lastVisitOn"::text, a."inactivityFirstWarningOn"::text AS "firstWarningOn",
		a."inactivitySecondWarningOn"::text AS "secondWarningOn",
		CASE
			WHEN NOT w."firstWarned" THEN 'first'
			WHEN NOT w."secondWarned" AND $1::date >= d."deleteOn" - 15 THEN 'second'
			WHEN w."secondWarned" AND $1::date >= d."deleteOn" THEN 'delete'
		END AS "step",
		(CASE
			WHEN NOT w."firstWarned" THEN GREATEST(d."deleteOn", ($1::date + interval '1 month')::date)
			WHEN NOT w."secondWarned" THEN GREATEST(d."deleteOn", $1::date + 14)
			ELSE d."deleteOn"
		END)::text AS "deleteOn"
	FROM accounts a
	CROSS JOIN LATERAL (
		SELECT GREATEST(a."lastVisitOn", a."inactivityCountsFrom", (
			SELECT max((i."createdAt" AT TIME ZONE '${APP_TIME_ZONE}')::date) FROM bank_imports i WHERE i."accountId" = a."id"
		)) AS "unusedSince"
	) u
	CROSS JOIN LATERAL (
		SELECT
			COALESCE(a."inactivityFirstWarningOn" > u."unusedSince", false) AS "firstWarned",
			COALESCE(a."inactivityFirstWarningOn" > u."unusedSince"
				AND a."inactivitySecondWarningOn" >= a."inactivityFirstWarningOn", false) AS "secondWarned"
	) w
	CROSS JOIN LATERAL (
		SELECT GREATEST(
			(u."unusedSince" + interval '24 months')::date,
			CASE WHEN w."firstWarned" THEN (a."inactivityFirstWarningOn" + interval '1 month')::date END,
			CASE WHEN w."secondWarned" THEN a."inactivitySecondWarningOn" + 14 END
		) AS "deleteOn"
	) d
	WHERE a."isEmailVerified" AND NOT a."isOperator" AND NOT a."notCounted"
		AND u."unusedSince" <= ($1::date - interval '23 months')::date
		AND ($2::uuid IS NULL OR a."id" = $2)`;

const longDate = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'});

export const inactiveAccountWarningSubject = (deleteOn: string) =>
	`Your Wisp account will be deleted on ${longDate.format(new Date(`${deleteOn}T00:00:00Z`))}`;

/**
 * Deletes, once a day, accounts with no visit and no import for 24 months, after warning them by email at 23 and at
 * 23 and a half months. The operator and not-counted accounts are never deleted this way.
 */
@Injectable()
export class InactiveAccountService implements OnModuleInit {
	private readonly logger = new Logger(InactiveAccountService.name);

	constructor(
		private readonly dataSource: DataSource,
		@InjectRepository(Account) private readonly accountRepository: Repository<Account>,
		@InjectQueue(ACCOUNT_CLEANUP_QUEUE) private readonly queue: Queue,
		private readonly accountDeletionService: AccountDeletionService,
		private readonly emailService: EmailService,
		private readonly configurationService: ConfigurationService,
		private readonly clock: Clock,
	) {}

	async onModuleInit(): Promise<void> {
		await bootstrapJobScheduler(
			this.queue,
			{
				schedulerId: INACTIVE_ACCOUNT_CLEANUP_SCHEDULER_ID,
				jobName: CLEAN_UP_INACTIVE_ACCOUNTS_JOB,
				pattern: '0 9 * * *',
			},
			{enabled: true, configurationService: this.configurationService, logger: this.logger},
		);
	}

	async run(): Promise<void> {
		const today = dateInAppTimeZone(this.clock.now());
		const due = await this.dataSource.query<DueRow[]>(DUE_SQL, [today, null]);
		let warned = 0;
		let deleted = 0;
		for (const row of due) {
			if (row.step === 'delete') {
				if (await this.delete(row.id, today)) deleted++;
			} else if (row.step) {
				if (await this.warn(row, row.step, today)) warned++;
			}
		}
		if (warned > 0 || deleted > 0) this.logger.log(`Warned ${warned} and deleted ${deleted} inactive accounts.`);
	}

	private async warn(row: DueRow, step: 'first' | 'second', today: string): Promise<boolean> {
		// Claimed before sending, so a second run, or a visit since the list was read, sends nothing.
		const [, claimed] = await this.dataSource.query<[unknown, number]>(
			`UPDATE accounts SET
				"inactivityFirstWarningOn" = CASE WHEN $2 = 'first' THEN $3::date ELSE "inactivityFirstWarningOn" END,
				"inactivitySecondWarningOn" = CASE WHEN $2 = 'first' THEN NULL ELSE $3::date END
			WHERE "id" = $1 AND "lastVisitOn" IS NOT DISTINCT FROM $4::date
				AND "inactivityFirstWarningOn" IS NOT DISTINCT FROM $5::date
				AND "inactivitySecondWarningOn" IS NOT DISTINCT FROM $6::date`,
			[row.id, step, today, row.lastVisitOn, row.firstWarningOn, row.secondWarningOn],
		);
		if (claimed === 0) return false;
		const subject = inactiveAccountWarningSubject(row.deleteOn);
		try {
			await this.emailService.send(
				{
					to: row.email,
					subject,
					template: 'inactive-account-warning',
					context: {
						subject,
						email: row.email,
						deleteOn: longDate.format(new Date(`${row.deleteOn}T00:00:00Z`)),
						loginUrl: createWebUrl('/login', this.configurationService.get('WEB_BASE_URL')),
						last: step === 'second',
					},
				},
				row.id,
				`inactive-account-warning:${row.id}:${today}`,
			);
			return true;
		} catch {
			// Unclaimed again, so tomorrow's run sends it: an account is never deleted on a warning that wasn't sent.
			await this.dataSource.query(
				`UPDATE accounts SET "inactivityFirstWarningOn" = $2::date, "inactivitySecondWarningOn" = $3::date
				WHERE "id" = $1`,
				[row.id, row.firstWarningOn, row.secondWarningOn],
			);
			this.logger.warn(`The inactive-account warning for account ${row.id} could not be queued.`);
			return false;
		}
	}

	private async delete(accountId: string, today: string): Promise<boolean> {
		// Read again just before deleting, so an account used since the list was read is kept.
		const [still] = await this.dataSource.query<DueRow[]>(DUE_SQL, [today, accountId]);
		if (still?.step !== 'delete') return false;
		const account = await this.accountRepository.findOneBy({id: accountId});
		if (!account) return false;
		// The two warnings named the day, so the address gets no email about the deletion itself.
		await this.accountDeletionService.remove(account, {farewell: false});
		return true;
	}
}
