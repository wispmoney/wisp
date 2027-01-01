import {InjectQueue} from '@nestjs/bullmq';
import {Injectable, Logger, OnModuleInit} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {Queue} from 'bullmq';
import {DataSource, EntityManager, IsNull, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {createWebUrl} from '@core/config/web-url';
import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {rawQuery} from '@core/database/raw-query';
import {EmailService} from '@core/email/email.service';
import {safeErrorName} from '@core/errors/safe-error-name';
import {OperatorAlertService} from '@core/operator-alert/operator-alert.service';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {SessionService} from '@core/session/session.service';
import {APP_TIME_ZONE, dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';

import {
	ACCOUNT_CLEANUP_QUEUE,
	CLEAN_UP_INACTIVE_ACCOUNTS_JOB,
	INACTIVE_ACCOUNT_CLEANUP_SCHEDULER_ID,
} from './account-cleanup-queue.constants';
import {AccountDeletionService} from './account-deletion.service';
import {Account} from './account.entity';

type Step = 'first' | 'second' | 'delete';

type DueRow = {
	id: string;
	email: string;
	lastVisitOn: string | null;
	firstWarningOn: string | null;
	secondWarningOn: string | null;
	unusedSince: string;
	step: Step | null;
	deleteOn: string;
};

export const ACCOUNT_STILL_IN_USE_SUBJECT = 'An account due for deletion is still in use';

const DUE_SQL = `
	SELECT a."id", a."email", a."lastVisitOn"::text, a."inactivityFirstWarningOn"::text AS "firstWarningOn",
		a."inactivitySecondWarningOn"::text AS "secondWarningOn",
		u."unusedSince"::text,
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
		), (
			SELECT max((t."lastUsedAt" AT TIME ZONE '${APP_TIME_ZONE}')::date) FROM personal_access_tokens t
			WHERE t."accountId" = a."id"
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

@Injectable()
export class InactiveAccountService implements OnModuleInit {
	private readonly logger = new Logger(InactiveAccountService.name);

	constructor(
		private readonly dataSource: DataSource,
		@InjectRepository(Account) private readonly accountRepository: Repository<Account>,
		@InjectQueue(ACCOUNT_CLEANUP_QUEUE) private readonly queue: Queue,
		private readonly accountDeletionService: AccountDeletionService,
		private readonly emailService: EmailService,
		private readonly sessionService: SessionService,
		private readonly operatorAlertService: OperatorAlertService,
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
		let warned = 0;
		let deleted = 0;
		for (const {id, step} of await this.due(this.dataSource.manager, today, null)) {
			if (step === 'delete') {
				const removed = await this.accountDeletionService.removeIf(
					id,
					async (manager) => (await this.findDueOrAlert(manager, today, id))?.step === 'delete',
				);
				if (removed) deleted++;
			} else if (step) {
				if (await this.warn(id, today)) warned++;
			}
		}
		if (warned > 0 || deleted > 0) this.logger.log(`Warned ${warned} and deleted ${deleted} inactive accounts.`);
	}

	private async due(manager: EntityManager, today: string, accountId: Account['id'] | null): Promise<DueRow[]> {
		return (await rawQuery<DueRow>(manager, DUE_SQL, [today, accountId])).rows;
	}

	private async findDueOrAlert(
		manager: EntityManager,
		today: string,
		accountId: Account['id'],
	): Promise<DueRow | null> {
		const [row] = await this.due(manager, today, accountId);
		if (!row?.step) return null;
		const lastSeenAt = await this.sessionService.lastSeenAt(accountId);
		if (!lastSeenAt || dateInAppTimeZone(lastSeenAt) <= row.unusedSince) return row;
		this.logger.error(`Account ${accountId} is due for deletion, but has a login newer than its stored last use.`);
		await this.operatorAlertService.send({
			kind: 'unused-account-in-use',
			subject: ACCOUNT_STILL_IN_USE_SUBJECT,
			text: [
				'An account looks unused, but it has a login newer than its stored last use. Wisp kept it and sent no warning.',
				'Saving visits may be broken. The API log names the account, and says "Failed to record a visit" for each visit that couldn\'t be saved.',
			].join('\n\n'),
		});
		return null;
	}

	private async warn(accountId: Account['id'], today: string): Promise<boolean> {
		const row = await this.findDueOrAlert(this.dataSource.manager, today, accountId);
		if (!row || row.step === 'delete') return false;
		const deleteOn = longDate.format(new Date(`${row.deleteOn}T00:00:00Z`));
		const subject = `Your Wisp account will be deleted on ${deleteOn}`;
		try {
			await this.emailService.deliverNow(
				{
					to: row.email,
					subject,
					template: 'inactive-account-warning',
					context: {
						subject,
						email: row.email,
						deleteOn,
						loginUrl: createWebUrl('/login', this.configurationService.get('WEB_BASE_URL')),
						last: row.step === 'second',
					},
				},
				accountId,
			);
		} catch (error) {
			this.logger.warn(
				`The inactive-account warning for account ${accountId} could not be sent: ${safeErrorName(error)}`,
			);
			return false;
		}
		const {affected} = await this.accountRepository.update(
			{
				id: accountId,
				lastVisitOn: row.lastVisitOn ?? IsNull(),
				inactivityFirstWarningOn: row.firstWarningOn ?? IsNull(),
				inactivitySecondWarningOn: row.secondWarningOn ?? IsNull(),
			},
			{
				...KEEP_UPDATED_AT,
				...(row.step === 'first'
					? {inactivityFirstWarningOn: today, inactivitySecondWarningOn: null}
					: {inactivitySecondWarningOn: today}),
			},
		);
		return affected !== 0;
	}
}
