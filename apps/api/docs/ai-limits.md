# AI limits

How Wisp keeps AI categorization within its budget. `AiLimitsService` (`src/app/modules/banking/categorization/limits/`) makes every limit decision; the numbers are config (`src/app/core/config/config.schema.ts`, `AI_ALLOWANCE_*` and `AI_FREE_POOL_*`). How rows reach the model is in `docs/categorization.md`.

## AI allowance

Each account may have a limited number of rows categorized by the model: an allowance that refills by a fixed number of rows each day (Amsterdam time) up to a maximum, so one account cannot spend the month's AI credit. An account with bank sync on is a subscriber with the larger allowance, every other account is free (`aiPlanOf`, the one plan resolver until subscription state exists). The balance and the day it was written are stored on the account; the refill since is added on read, never past the plan's maximum. A plan change keeps the balance, capped at the new maximum, and refills at the new rate from that day. `GET /accounts/me/ai-allowance` gives the owner today's balance and the plan's size for Settings; it never shows the free pool, which is shared.

- **What counts.** One unit per row whose model result is applied, re-checks after a sync change included. The worker reserves units at the claim, newest rows first, and gives back the unit of every reserved row whose result did not land (a failed or unavailable call, a row the owner set or that stopped being a counterparty payment meanwhile), so a retry counts once. Manual categories, history follow-ups and the own-transfer and exchange rules take none.
- **Waiting.** Rows past the allowance keep their status and get `categoryWaitingUntil`, the day the refill reaches them, newest first. Units can be spent between enqueue and claim, so the claim checks again and its refused rows are stamped too. The hourly sweep sends rows whose day has come, failed ones included. The date clears when the row is claimed or categorized by hand or by a rule, and for all the account's rows once its owner turns AI categorization off. Only rows with no category count as waiting (`SQL_WAITING`): a categorized row whose re-check waits keeps its category, and responses send its date as null. `GET /bank-transactions/review-counts` gives the count and the earliest and latest dates, and `filter[waiting]=true` lists the rows.
- **Merchant logos** follow: a merchant whose every row waits is not identified, nor its site checked, until one of them leaves the wait, and a free account's merchants get neither while the free pool is at `AI_FREE_POOL_USD`.
- **Operator re-runs over history take no units.** Re-running the model over rows already categorized is a manual write that marks the rows, and the hourly sweep sends them:

  ```sql
  UPDATE bank_transactions SET "categoryStatus" = 'PENDING', "categoryRerunAt" = now()
  WHERE <the rows to re-run> AND "categoryStatus" = 'COMPLETED' AND "categorySource" = 'AI';
  ```

  Marked rows skip the allowance; their calls still cost money and write usage records. The mark clears when a result lands (or any category write), so a failed call's retry stays free. Without the mark, the rows count like any re-check.

## Free pool

Free accounts together may spend only part of the AI credit, so subscribers keep room once free sign-ups crowd in. The pool is real money, not a row count: the cost of every usage record of a free account in the current credit period, plus records whose account was deleted (their plan is unknown and the money was spent). The period is the stats page's: the calendar month in Amsterdam time, since the credit renews on the 1st (`src/app/core/anthropic/ai-credit-period.ts`). Subscribers' calls are outside the pool, and an account's plan is read when the pool is counted, so an account that turns bank sync on takes its month's spend out of the pool.

- **Newest rows first.** An account's newest rows (by date, among the rows the model categorizes, whatever their status) are queued at a higher priority than older history, so on a busy day a new account's first screen is categorized before anyone's backlog. Older history stops at the history stop; the newest rows go on until the pool's end, keeping the gap for new sign-ups.
- **Waiting.** A free row the pool holds waits like one past the allowance, dated the 1st of the next month, or the allowance's date if that is later. Re-run rows wait too: their calls count toward the pool.
- **Overshoot.** Spend grows during a job, so the worker checks the pool before each model call, a follow-up after a lookup included, and hands the rows it stops back to be stamped. A call's cost is recorded only after it returns, so calls already in flight can take the pool a few cents past its limit.

## Merchant lookups

Each search sent to the Brave Search API counts against a monthly budget for the account's plan (`BRAVE_SEARCH_FREE_MONTHLY_BUDGET`, `BRAVE_SEARCH_SUBSCRIBER_MONTHLY_BUDGET`): all free accounts share one count, sized to Brave's free monthly credit, and all subscribers another, paid. `BraveSearchBudget` takes a search before the request goes out, counted per calendar month (Amsterdam time) in `brave_search_months`, with the check and the count in one statement so concurrent workers never pass the budget. A request counts whether or not it returns results, as Brave bills it. Past the budget the first answer stands, as when a search fails; nothing waits. The budget does not cap Brave's bill by itself: subscribers' searches are paid, so the owner sets the matching spending limit in Brave's dashboard.

## Tests

- E2E (`test/e2e/banking/ai-allowance.e2e.spec.ts`): `limitAiAllowancesE2e()` at module scope sets small sizes, which other specs keep at the production values; a test moves days by spying on `Clock.now`, which the allowance reads for "today".
- E2E (`test/e2e/banking/ai-free-pool.e2e.spec.ts`): `limitAiFreePoolE2e()` sets a small pool and newest-row count; tests seed spend by inserting usage records, since the test model writes none.
- E2E (`test/e2e/banking/brave-search-budget.e2e.spec.ts`): `limitBraveSearchesE2e()` sets small search budgets; each test sets its own month through `Clock.now`, since the counts are shared by every account of a plan.
- The refill arithmetic has its own unit spec, `src/app/modules/banking/categorization/limits/ai-allowance.spec.ts`.
