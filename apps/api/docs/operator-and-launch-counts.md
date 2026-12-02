# Operator and launch counts

The operator stats page and the counts behind it. The terms (operator, not counted, activated, returning, anonymous tally) are defined in the root `GLOSSARY.md`; the rules that compute them are in `src/app/modules/account/launch-counts.ts`.

## Operator routes

- `/operator/*` (`src/app/modules/operator/`) needs the account's `isOperator`, two-step login on, and a session marked `twoStepPassed`. Login sets the mark when it checked a code, and so does turning two-step login on in that session; older sessions stay unmarked. Personal access tokens never reach these routes.
- Nothing in the API sets `isOperator` or `notCounted`. Ops sets both once on the owner's account, after a backup, by running `UPDATE accounts SET "isOperator" = true, "notCounted" = true WHERE email = '<owner email>'` in `psql` on the production database (reached as in the root `docs/backups.md`).

## What is stored

- A signed-in session's first request of the day (Amsterdam time) stores `lastVisitOn` (`AccountVisitInterceptor`). Personal access tokens are not visits. No visit history is kept.
- The first completed import stores `firstImportOn` in its own transaction, and nothing clears it. Import records go when their connection is removed, so the counts never read activation from them; the migration that added the column backfilled it from them once.
- Account deletion writes the anonymous tally in its delete transaction, from the same rules as the live counts. Unconfirmed and not-counted accounts leave none.
- The daily inactive-account job (`src/app/modules/account/inactive-account.service.ts`, glossary "Inactive account") reads `lastVisitOn` and import records as use, so a change to what counts as a visit changes who it warns and deletes.
- E2E specs set the day the rules compare against through `Clock` (`src/app/core/time/clock.ts`).
