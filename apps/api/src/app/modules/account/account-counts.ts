import {EntityManager, IsNull} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {APP_TIME_ZONE} from '@core/time/app-time-zone';

import {AccountTally} from './account-tally.entity';
import {Account} from './account.entity';

const RETURNING_AFTER_DAYS = 21;
const RETURNING_VISIT_WITHIN_DAYS = 30;

const importDay = (alias: string) => `(${alias}."createdAt" AT TIME ZONE '${APP_TIME_ZONE}')::date`;

// PostgreSQL: `now()` writes a `timestamp` column in the session's zone, so the cast to `timestamptz`
// reads it back in that zone.
export const countedAccountsSql = (todayPlaceholder: string) => `
	SELECT
		a."id",
		COALESCE(a."signUpRef", a."signUpReferrer", 'direct') AS "source",
		date_trunc('week', a."createdAt"::timestamptz AT TIME ZONE '${APP_TIME_ZONE}')::date AS "signUpWeek",
		a."firstImportOn" AS "activatedOn",
		a."firstImportOn" IS NOT NULL AND (
			EXISTS (
				SELECT 1 FROM bank_imports later
				WHERE later."accountId" = a."id" AND later."rowsAdded" > 0
					AND ${importDay('later')} BETWEEN a."firstImportOn" + ${RETURNING_AFTER_DAYS} AND ${todayPlaceholder}::date
			)
			OR (
				a."lastVisitOn" >= a."firstImportOn" + ${RETURNING_AFTER_DAYS}
				AND a."lastVisitOn" BETWEEN ${todayPlaceholder}::date - ${RETURNING_VISIT_WITHIN_DAYS} AND ${todayPlaceholder}::date
			)
		) AS "returning"
	FROM accounts a
	WHERE a."isEmailVerified" AND NOT a."notCounted"`;

export async function recordFirstImport(manager: EntityManager, accountId: string, today: string): Promise<void> {
	await manager
		.getRepository(Account)
		.update({id: accountId, firstImportOn: IsNull()}, {...KEEP_UPDATED_AT, firstImportOn: today});
}

export async function recordVisit(manager: EntityManager, accountId: string, today: string): Promise<void> {
	await manager
		.createQueryBuilder()
		.update(Account)
		.set({...KEEP_UPDATED_AT, lastVisitOn: today})
		.where('"id" = :accountId', {accountId})
		.andWhere('"lastVisitOn" IS DISTINCT FROM :today::date', {today})
		.execute();
}

export async function writeAccountTally(manager: EntityManager, accountId: string, today: string): Promise<void> {
	const tally = await manager
		.createQueryBuilder()
		.select('counted."source"', 'source')
		.addSelect('counted."signUpWeek"', 'signUpWeek')
		.addSelect(`date_trunc('week', counted."activatedOn")::date`, 'activationWeek')
		.addSelect('counted."returning"', 'returning')
		.from(`(${countedAccountsSql(':today')})`, 'counted')
		.where('counted."id" = :accountId', {accountId})
		.setParameters({today})
		.getRawOne<Omit<AccountTally, 'id'>>();
	if (tally) await manager.getRepository(AccountTally).insert(tally);
}
