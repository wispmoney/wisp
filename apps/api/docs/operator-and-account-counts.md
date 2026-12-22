# Operator and account counts

The operator stats page and the counts behind it. The terms (operator, not counted, activated, returning, anonymous tally) are defined in the root `GLOSSARY.md`; the rules that compute them are in `src/app/modules/account/account-counts.ts`.

## Operator routes

- `/operator/*` (`src/app/modules/operator/`) needs the account's `isOperator`, two-factor authentication on, and a session marked `twoFactorPassed`. Login sets the mark when it checked a code, and so does turning two-factor authentication on in that session; older sessions stay unmarked. Personal access tokens never reach these routes.
- Nothing in the API sets `isOperator`. Ops sets it once on the owner's account, with `notCounted`, after a backup, by running `UPDATE accounts SET "isOperator" = true, "notCounted" = true WHERE email = '<owner email>'` in `psql` on the production database (reached as in the root `docs/backups.md`).
- The stats page's controls change the support banner, the daily sign-up limit and an account's `notCounted` by email. The not-counted reply says only whether the email matched, so the page never shows an account. Each change writes an `operator_changes` row (operator, control, new value, time, and for not counted the account it marked) in the same transaction; `GET /operator/changes` lists the latest without that account.
- AI spend counts every account's model calls, the operator's and not-counted ones included, because the credit pays for all of them; `AI_CREDIT_USD` sets the credit, which renews on the 1st, so the panel counts the calendar month in Amsterdam time. The bank lists leave not-counted accounts out like the counts do.

## What is stored

- A signed-in session's first request of the day (Amsterdam time) stores `lastVisitOn` (`AccountVisitInterceptor`). Personal access tokens are not visits. No visit history is kept.
- The first completed import stores `firstImportOn` in its own transaction, and nothing clears it. Import records go when their connection is removed, so the counts never read activation from them; the migration that added the column backfilled it from them once.
- Speed samples hold the route template, the measure, its value and the day, with no account. A daily job deletes those older than the 28 days the stats page reads.
- Account deletion writes the anonymous tally in its delete transaction, from the same rules as the live counts. Unconfirmed and not-counted accounts leave none.
- The daily inactive-account job (`src/app/modules/account/inactive-account.service.ts`, glossary "Inactive account") reads `lastVisitOn`, import records and each access token's `lastUsedAt` as use, so a change to any of them changes who it warns and deletes. Revoked and expired tokens still count for the day they were last used. A stored session last seen after that use means a visit went unsaved: the job keeps the account and alerts the operator. The last check runs under the account row's lock, before credentials or bank connections are touched. A warning goes straight to the mail server and is stored only once the server accepts it, so a refused one goes out the next day; a later bounce goes unnoticed.
- E2E specs set the day the rules compare against through `Clock` (`src/app/core/time/clock.ts`).
