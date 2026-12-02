import {EntityManager} from 'typeorm';

import {APP_TIME_ZONE} from '@core/time/app-time-zone';

/** How long after activation (the first-import date) a kept import or a visit must come to count as returning. */
export const RETURNING_AFTER_DAYS = 21;
/** How recent, before the day counted, a visit must be for the account to count as returning. */
export const RETURNING_VISIT_WITHIN_DAYS = 30;

/** The day (`YYYY-MM-DD`, Amsterdam time) a file import's time falls on. */
const importDay = (alias: string) => `(${alias}."createdAt" AT TIME ZONE '${APP_TIME_ZONE}')::date`;

/**
 * One row per counted account (confirmed, not flagged "not counted"): `source`, `signUpWeek`, `activatedOn` and
 * `returning`. `$1` is the day counted, `YYYY-MM-DD`. Account `createdAt` is a `timestamp` written by `now()` in the
 * session's zone, so the cast to `timestamptz` reads it back in that zone.
 */
export const COUNTED_ACCOUNTS_SQL = `
	SELECT
		a."id",
		COALESCE(a."signUpRef", a."signUpReferrer", 'direct') AS "source",
		date_trunc('week', a."createdAt"::timestamptz AT TIME ZONE '${APP_TIME_ZONE}')::date AS "signUpWeek",
		a."firstImportOn" AS "activatedOn",
		a."firstImportOn" IS NOT NULL AND (
			EXISTS (
				SELECT 1 FROM bank_imports later
				WHERE later."accountId" = a."id" AND later."undoneAt" IS NULL AND later."rowsAdded" > 0
					AND ${importDay('later')} BETWEEN a."firstImportOn" + ${RETURNING_AFTER_DAYS} AND $1::date
			)
			OR (
				a."lastVisitOn" >= a."firstImportOn" + ${RETURNING_AFTER_DAYS}
				AND a."lastVisitOn" BETWEEN $1::date - ${RETURNING_VISIT_WITHIN_DAYS} AND $1::date
			)
		) AS "returning"
	FROM accounts a
	WHERE a."isEmailVerified" AND NOT a."notCounted"`;

/** Stores `today` as the account's first-import date unless it has one; undoing or removing imports keeps it. */
export async function recordFirstImport(manager: EntityManager, accountId: string, today: string): Promise<void> {
	await manager.query(`UPDATE accounts SET "firstImportOn" = $2::date WHERE "id" = $1 AND "firstImportOn" IS NULL`, [
		accountId,
		today,
	]);
}

/** Stores that the account used the app on `today`; writes at most once a day per account. */
export async function recordVisit(manager: EntityManager, accountId: string, today: string): Promise<void> {
	await manager.query(
		`UPDATE accounts SET "lastVisitOn" = $2::date WHERE "id" = $1 AND "lastVisitOn" IS DISTINCT FROM $2::date`,
		[accountId, today],
	);
}

/** Keeps the deleted account's counts as an anonymous tally row; counted accounts only. Run it before the delete. */
export async function writeAccountTally(manager: EntityManager, accountId: string, today: string): Promise<void> {
	await manager.query(
		`INSERT INTO account_tallies ("source", "signUpWeek", "activationWeek", "returning")
		SELECT c."source", c."signUpWeek", date_trunc('week', c."activatedOn")::date, c."returning"
		FROM (${COUNTED_ACCOUNTS_SQL}) c
		WHERE c."id" = $2`,
		[today, accountId],
	);
}
