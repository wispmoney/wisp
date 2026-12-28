# Totals and reports

Rules for `src/app/modules/banking/reports/`, `src/app/modules/banking/currency-exchange/`, `src/app/modules/banking/own-transfer/` and any other total or count of transactions.

## Totals and financial events

Defined in `src/app/modules/banking/transactions/bank-transaction-filters.ts`; read `SQL_SPENDING` / `SQL_INCOME` before claiming how a category affects totals.

- Spending is every counted debit plus `REFUND` credits; income is every other counted credit. `SQL_COUNTED_IN_TOTALS` decides which rows every total counts: not an internal movement, not left out by the owner (`leftOutOfTotals`, still listed and in balances) and not on a hidden account. Pending rows count, except pending own transfers. A `TRANSFER_OUT` to a person is spending.
- `src/app/modules/banking/bank-transaction-row-rules.ts` defines, for every read and write, an internal movement (any financial event type or own-transfer evidence, never a category), a pending row and a hidden account. A hidden account's rows stay in the transaction list (marked), the balance trend's per-account balances and a merchant's panel. Test for a pending row with `isPendingStatus`, `sqlPending` or `notPendingCriteria`; lint refuses a hand-written test outside migrations. A migration writes its own, and a plain `<> 'PDNG'` there also drops rows whose status is NULL.
- Currency exchanges are a financial event, not a category: `financialEventType = CURRENCY_EXCHANGE`, category status `NOT_APPLICABLE`. The same rules hold at every bank and provider.
- An exchange needs two legs that answer each other (`src/app/modules/banking/currency-exchange/`): each carries a marker, they sit on two accounts of the same user and connection, on the same day (booking date, else transaction date), in opposite directions and two currencies, and a debit that names the bought currency names the credit's. Imported-files legs also need one shared, non-null `bankIdentity`. A marker alone never makes an exchange, so a payment whose text reads like one (remittance text is the sender's) stays spending or income. A marker (`detectCurrencyExchangeMarker`; accepted and refused values in `src/app/modules/banking/bank-transaction-financial-event.spec.ts`) is an exact `Exchange(d) to <currency>` text, the bare word `exchange` (banks such as Revolut send it as the code label or code), or the ISO 20022 foreign exchange spot code. Enable Banking sends only the family as `code` and the sub-family as `sub_code`, never the domain, so `SPOT` alone counts; a code that carries a domain must name `FORX`. Texts and codes count only as a whole value, never exchange-rate data or amount/date alone: card payments carry FX data, and the instructed amount is the leg's own amount, not the other leg's. Unmarked same-day legs in two currencies are common and are not exchanges.
- The recompute after the sync decides the event; persistence only stores the provider fields and keeps every row's categorization input hash. A row the worker holds (`PROCESSING`) is still overwritten when it now carries a marker. A row that becomes an exchange has its category reset to `NOT_APPLICABLE` unless the category is manual; one that stops being an exchange goes back to `PENDING` and is enqueued after own transfers. Block event rows at every AI boundary (enqueue, reconciliation, worker claim, the claim renewal before each model call after the first): stale jobs bypass a single guard.
- Own transfers: evidence is a counterparty IBAN of another owned account in the same currency, the holder's own name (never for card payments), or the user's `MARKED` override (`UNMARKED` takes it out), stored only against recognition. The name is the stored counterparty, else a name the description states, at any bank. Holder names compare across all the user's accounts, so a transfer to their account at an unconnected bank, or one whose IBAN no bank reports, is internal. Booked non-card legs without evidence, naming no other party, also pair when one bank group (`bankGroupOf`) reports both accounts, same day, same description (case and spacing aside). Type, names or amount/date alone are leads, not evidence. A pending row is an own transfer only on its own evidence, never as the unproven second leg, so it stays out of spending and income until it books. Never delete, merge or rewrite either leg.
- Never add amounts across currencies.
- The breakdown (`/bank-transactions/breakdown`) splits cash flow's spending by category and income by source, so each period's total equals cash flow's. Refund credits stay in `REFUND`, which can be negative. A source is a merchant group and reconciles with the list's `merchantGroup` filter; income without one keeps `SQL_INCOME_SOURCE`, for `incomeSource`.
- Spending and income breakdowns leave out rows without a base-currency amount and count them per period. `allCategories` instead counts every row the list's category filter matches (a category, else uncategorized unless a financial event), in either direction, at its net base-currency amount; without a scope it counts like the list, hidden accounts too, through `to`. A breakdown answers for every period asked for. A period's parts and the rows it leaves out come from one statement, so they agree during conversion.
- Merchant totals (`/merchants`, optionally of one `category`) reuse them over `SQL_MERCHANT_GROUP` and reconcile with the list so filtered; internal movements belong to no group.
- A merchant group is the lowercased company name of the owner's merchant identified with a brand; any other merchant key is its own group, and rows without a merchant key have none. A group's name prefers a payee: a counterparty only when it makes the group's key (it can be a processor collecting for a business), or a display name that isn't the whole description, which is a payee the bank put in the text (a SEPA `Naam:` field, a business a processor collected for). A description can carry the payer's own note, so it never names a group over a payee.
- Every total rounds each amount to two decimals before summing, and money never becomes a JavaScript number. Known limit: three-decimal currencies (KWD) are off by up to 0.005 per payment.
- A breakdown part's category key lists that part's rows in the list's category filter: `UNCATEGORIZED` takes `NEEDS_REVIEW` and rows with no category that are no financial event. The `uncategorized` filter lists the rows waiting for the owner to pick a category, each once: `NEEDS_REVIEW`, and `FAILED` or `SKIPPED` rows without one.
- The list's `baseAmount=MISSING` filter lists exactly the rows totals leave out for want of a base-currency amount (`excluded.missingBaseAmount`); rows no total counts are not missing from them. Amount bounds compare the base-currency amount, so a row not yet converted matches neither bound.
- A recurring bill's payments include a pending one, since detection reads booked rows only: a pending payment to the bill's payee in its currency counts once the bill's next payment is nearer than its last, when its amount is within detection's one-off share (`ONE_OFF_JUMP`) of the last payment's, without detection's fixed amount, because a small bill doubling is as unusual as a big one.
- A one-off purchase is a debit outside `TRANSFER_OUT` and `REFUND` that belongs to no recurring bill: money handed to another person or account buys nothing, and a refund category on a payment marks money back. Which of them are big enough is on `OneOffPurchases` in `packages/contracts/src/stands-out.ts`. `GET /bank-transactions/one-off-purchases` lists one without a category too, Stands out names it only once it has one.
- The ledger (order, days, filter) and all totals use `date`: transaction, else booking, else value date.

## Reports

`src/app/modules/banking/reports/bank-transaction-summary.service.ts` and `src/app/modules/banking/reports/stands-out.service.ts`:

- Every report counts only through the common covered day (`docs/adr/0005-reports-stop-at-the-common-covered-day.md`), so a period whose data stops inside it, like a running one, is compared through the same date of the earlier periods. A period with neither a covered day nor a transaction of any kind is unknown too (`isKnown` in `src/app/modules/banking/reports/report-scope.ts`).
- Missing days are the gaps inside one account's own coverage. Spending on both sides of them counts, but the period is compared with nothing and no later period is compared with it. Days before an account's first covered day, or after an out-of-date account's last, are not missing.
- A new account, whose first covered day lies inside the period or after the start of the oldest one compared, counts from that day. The usual pace stays: periods are complete from the earliest covered day of any account.
- The usual pace is the average, day by day, of the newest complete periods of the same kind before this one: at most `USUAL_PERIODS`, at least `MIN_USUAL_PERIODS` (`packages/contracts/src/dashboard.ts`). A running year is compared through the same calendar date, any other running period through the same day of it, and a finished period with whole periods, also when one is a day longer. A period is also compared with the one before it, and a month or quarter with the same one a year earlier, each only when complete. A custom range is compared only with the range as long just before it.
- A report scope (`ReportScope` in `packages/contracts/src/dashboard.ts`) is taken by the reports over spending, income, balances and recurring payments, by a merchant's history, and by the merchant and transaction lists. A merchant's details and the list's totals take none. When it carries the period, every read given it counts those days, so a total, its chart, breakdown and transactions agree: a read refuses period fields of its own, except the two lists, whose own dates (`filter[date]`, or `from` and `to` for merchants) narrow the scope's days further, and the expected recurring payments, which keep their own dates; and a chart's first and last periods are cut to the scope's.
- Recurring payments keep calendar months under a scope and leave its period aside, since bills fall due by calendar date, except the recurring changes, which list the scope's period. A series belongs to the account its latest payment came from, with its whole history (`paidLatestFrom` in `src/app/modules/banking/recurring/recurring-series.service.ts`). The account an answer names (`bankAccountId`) is the one its latest counted payment came from. When a chosen account's data ends before the series moved, that can be an account outside the scope, and the answer names the account the series belongs to.
- An owner's months start on `accounts.monthStartDay`, or on the last day of a month too short for it (`src/app/modules/banking/reports/calendar.ts`). A month is named after the calendar month it starts in; quarters and years are made of these months, a year from January's. Only reads with a scope use it, a merchant's history included; others count calendar months, as do recurring payments and Accounts' balances.
- Spending and income use the filters a drill link sends, so every number reconciles with the Transactions list.
- A usual month whose only transaction disappears mid-read is not averaged, since it would count as zero.
- Stands out judges a recurring series on the owner's whole history, as Upcoming shows it.
- A recurring payment is called new only when its account's coverage reaches back far enough to show that no earlier payment is missing (`findNew`).
- The balance trend rebuilds each account's balance at a period's end from its reported balance, or before a gap from an older stated one ("Balances over time"), minus the rows booked after that day that the balance holds: rows booked by the day it was reported, and booked rows made by that day however late the bank books them (a weekend card payment booked on Monday is in Sunday's balance). From the reported day on, the balance is the reported one. The reported and added days are in the owner's time zone; an imported balance keeps the day it stores. An account counts from its first booked transaction, or from when it was added if earlier, and before that its balance is null; before its first day the same subtraction gives what it held when its history starts. Foreign balances use the newest stored rate on or before the period's end, and a total is null when an account with history by then cannot be converted or has no known balance, so neither reads as a drop. A hidden account keeps its balance history for its own page but counts in no total; a period by which only hidden accounts have history has a null total.

## Balances over time

An account's balance on an earlier day is its newest balance minus everything booked since. Where covered days end, an older stated balance is asked for (`countBackOverCoveredDays` in `src/app/modules/banking/reports/balances-across-gaps.ts`).

One statement ends on 31 December at €900. The next runs from 1 March at €2,400 to 31 October at €2,500.

- From 31 October back, Wisp counts from €2,500 to €2,400 on 1 March. Counting on would give €2,400 for 31 December, but the first statement says €900, so January and February have no balance.
- From 31 December back, Wisp counts from the €900. Had that been €2,400, every day would keep one.

- Covered days are booking days: a statement's, from its opening day or first payment to its closing day, and those bank sync covers. Without a closing balance a statement covers none. Statements sharing a day are one stretch.
- The stated balance asked for is the last before uncovered days: a statement's closing balance, the bank's from the account's last sync before the latest break (`bank-sync-and-alerts.md`, "The last sync of an account"), or a removed bank's (below). Except in a booked balance, a bank counts payments by the day made, however late booked.
- It also agrees when the later statement opens at that amount plus known payments between, whatever was removed since.
- Only a proven balance restarts the count: a booked one from before a break, or a statement's when its opening balance plus the payments since gives its closing balance. Statements that follow on are one, except after one without an opening balance. An opening day without a payment is left out.
- The exception: before uncovered days, an unproven balance restarts it too, or all earlier days would go blank. That is a statement failing that check or without an opening one, or a bank balance not known to be booked. The cost: a payment the statement lacks, or a pending payment or overdraft in that balance, shifts earlier days. Beside a stored booked balance, an available one only confirms.
- Without one before uncovered days, no earlier day has a balance.
- A gap's amount is never subtracted: its statement would count it twice.
- A typed balance covers no days. On or after the last covered day it leaves the days before to the last statement that proves itself, or to the removed bank (below).

### What a removed bank leaves

Removing a bank deletes its syncs and balances. Kept accounts store in `removedBankPeriods` the days the bank covered, before and after its latest break: the balance shown on the last of them, the bank's own (`settled`: booked, else available, else the shown one if from those days), whether each holds pending payments, and the removal time. A newer balance without payments is an entry of one day (no `from`). Balances in another currency are left out.

The rule (`accountStretches` in `src/app/modules/banking/reports/removed-bank-balances.ts`):

- **One balance per stretch.** Days a bank or a proven statement covers count back from one balance: the linked bank's, else that of the latest day, and of one day the last to arrive. A settled available balance, which can hold an overdraft, only decides without a booked one or a statement. While the shown balance stands, no statement from before the removal beats it.
- **Shown, then settled.** The shown balance stands while it is the account's newest (`holdsCurrent`). A typed balance, the next removal, a file's balance or a later proven statement in the stretch replaces it with the settled one. Taking a file back returns to it.
- **Balances of one day** hold for that day only: a sync without payments, then a typed balance from its day on. They end gaps but never move covered days.

So a removal changes no known balance. A file imported later for the removal's day gives the current balance, unless one was typed.

- A period without a balance gets the bank's own, unless that moves the days before it.
- An account without a balance today counts in no total, but is listed every day.
- Periods start at the first payment or complete sync.
- Joining adds them to the bank's account, undoing takes them off once. The bank's sync coverage stays: a sync decides by it which imported payments to remove.
- A bank removed before the column existed has no entry: its stated balance counts if its day is covered.

## Stands out

Limits are in `src/app/modules/banking/reports/stands-out.ts`. What a line can say is `StandsOutItem` in `packages/contracts/src/stands-out.ts`.

- Every spending limit is a share of the owner's own spending, so it holds for any income and currency.
- A category is compared with the same days of the owner's complete earlier periods of the same kind, and needs several of them (`MIN_COMPARED_PERIODS`): a custom range, compared with one range, names no category. Recurring payments are left out, so a bill paid a few days early or late makes no line.
- A claim must hold with uncategorized spending counted in, or a period the AI hasn't reached would look low.
- A "below" claim waits until most of the period has passed, since a usual purchase may still come, and stops at the last day every account the category is usually paid from covers.

## Data coverage

`src/app/modules/banking/reports/data-coverage.service.ts`:

- A hidden account covers nothing. An account covers from its first transaction, or the earlier day its sync coverage starts, through the newer of its last successful transactions fetch and its imports' newest booking day, never after `asOf`.
- Only these missing days are left out: between two imported statements whose balances do not follow on, between sync coverage and the last sync before (`bank-sync-and-alerts.md`, "The last sync of an account"), and between the periods of removed banks ("What a removed bank leaves"). What any file covers isn't missing (`file-import.md`, "Final days and writing"). A statement gap's ends are the statements' own days and not missing; an end the importer cut where sync coverage starts or stops is missing itself. Days in sync coverage always count.
