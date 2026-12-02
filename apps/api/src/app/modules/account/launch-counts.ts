import {EntityManager} from 'typeorm';

import {APP_TIME_ZONE} from '@core/time/app-time-zone';

/** Days after activation (the day of the first file import) an account must open the app on to be back in week 4. */
export const WEEK_FOUR_FIRST_DAY = 22;
export const WEEK_FOUR_LAST_DAY = 35;
/** How long after activation a kept import or a visit must come for the account to count as returning. */
export const RETURNING_AFTER_DAYS = 21;
/** How recent, before the day counted, a visit must be for the account to count as returning. */
export const RETURNING_VISIT_WITHIN_DAYS = 30;

/** The day (`YYYY-MM-DD`, Amsterdam time) a file import's time falls on. */
const importDay = (alias: string) => `(${alias}."createdAt" AT TIME ZONE '${APP_TIME_ZONE}')::date`;

/**
 * One row per counted account (confirmed, not flagged "not counted"): `source`, `signUpWeek`, `activatedOn`,
 * `backInWeekFour` and `returning`. `$1` is the day counted, `YYYY-MM-DD`. Account `createdAt` is a `timestamp`
 * written by `now()` in the session's zone, so the cast to `timestamptz` reads it back in that zone.
 */
export const COUNTED_ACCOUNTS_SQL = `
	SELECT
		a."id",
		COALESCE(a."signUpRef", a."signUpReferrer", 'direct') AS "source",
		date_trunc('week', a."createdAt"::timestamptz AT TIME ZONE '${APP_TIME_ZONE}')::date AS "signUpWeek",
		first."activatedOn",
		a."backInWeekFour",
		first."activatedOn" IS NOT NULL AND (
			EXISTS (
				SELECT 1 FROM bank_imports later
				WHERE later."accountId" = a."id" AND later."undoneAt" IS NULL AND later."rowsAdded" > 0
					AND ${importDay('later')} BETWEEN first."activatedOn" + ${RETURNING_AFTER_DAYS} AND $1::date
			)
			OR (
				a."lastVisitOn" >= first."activatedOn" + ${RETURNING_AFTER_DAYS}
				AND a."lastVisitOn" BETWEEN $1::date - ${RETURNING_VISIT_WITHIN_DAYS} AND $1::date
			)
		) AS "returning"
	FROM accounts a
	LEFT JOIN LATERAL (
		SELECT min(${importDay('i')}) AS "activatedOn" FROM bank_imports i WHERE i."accountId" = a."id"
	) first ON TRUE
	WHERE a."isEmailVerified" AND NOT a."notCounted"`;

/**
 * Records that the account used the app on `today`, and marks it back in week 4 when `today` is in that window.
 * Writes at most once a day per account.
 */
export async function recordVisit(manager: EntityManager, accountId: string, today: string): Promise<void> {
	await manager.query(
		`UPDATE accounts a SET
			"lastVisitOn" = $2::date,
			"backInWeekFour" = a."backInWeekFour" OR EXISTS (
				SELECT 1 FROM bank_imports i WHERE i."accountId" = a."id"
				HAVING $2::date - min(${importDay('i')}) BETWEEN ${WEEK_FOUR_FIRST_DAY} AND ${WEEK_FOUR_LAST_DAY}
			)
		WHERE a."id" = $1 AND a."lastVisitOn" IS DISTINCT FROM $2::date`,
		[accountId, today],
	);
}

/** Keeps the deleted account's counts as an anonymous tally row; counted accounts only. Run it before the delete. */
export async function writeAccountTally(manager: EntityManager, accountId: string, today: string): Promise<void> {
	await manager.query(
		`INSERT INTO account_tallies ("source", "signUpWeek", "activationWeek", "backInWeekFour", "returning")
		SELECT c."source", c."signUpWeek", date_trunc('week', c."activatedOn")::date, c."backInWeekFour", c."returning"
		FROM (${COUNTED_ACCOUNTS_SQL}) c
		WHERE c."id" = $2`,
		[today, accountId],
	);
}
