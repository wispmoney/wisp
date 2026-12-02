# Operator and launch counts

The operator stats page and the counts behind it. The terms (operator, not counted, activated, back in week 4, returning, anonymous tally) are defined in the root `GLOSSARY.md`; the rules that compute them are in `src/app/modules/account/launch-counts.ts`.

## Operator routes

- `/operator/*` (`src/app/modules/operator/`) needs the account's `isOperator`, two-step login on, and a session marked `twoStepPassed`. Login sets the mark when it checked a code, and so does turning two-step login on in that session; older sessions stay unmarked. Personal access tokens never reach these routes.
- Nothing in the API sets `isOperator` or `notCounted`. Ops sets both once on the owner's account, after a backup, by running `UPDATE accounts SET "isOperator" = true, "notCounted" = true WHERE email = '<owner email>'` in `psql` on the production database (reached as in the root `docs/backups.md`).

## What is stored

- A signed-in session's first request of the day (Amsterdam time) stores `lastVisitOn` and sets `backInWeekFour` when that day is 22 to 35 days after the first import (`AccountVisitInterceptor`). Personal access tokens are not visits. No visit history is kept.
- The activation day is read from `bank_imports`, so removing the imported-files connection, which removes its import records, moves it.
- Account deletion writes the anonymous tally in its delete transaction, from the same rules as the live counts. Unconfirmed and not-counted accounts leave none. A tally keeps the activation week only, so it joins the week-4 base once that whole week is 35 days past.
- E2E specs set the day the rules compare against through `Clock` (`src/app/core/time/clock.ts`).
