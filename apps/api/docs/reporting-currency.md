# Reporting currency

The one currency every combined total is in, and how amounts are converted into it.

## Choosing the currency

- `accounts.baseCurrency` is the user's reporting currency: every `amountInBaseCurrency` and every combined total is in it. Only `ReportingCurrencyService` (`src/app/modules/banking/amount-conversion/reporting-currency.service.ts`) sets it.
- While every active account holds one currency, that one is used (`AUTOMATIC`) as soon as authorization, a sync, an import or a removal shows it, and a currency the user never chose follows it, also when removing a bank leaves one currency where they were being asked. Once accounts hold several and a sync or import has finished, the user is asked once (`SETUP_PENDING`), and an automatic currency stays until they answer. Without one, `GET /reporting-currency` suggests the currency of the most booked transactions of the last 90 days (`SUGGESTION_WINDOW_DAYS`), leaving out own transfers and currency exchanges; a tie suggests nothing, and nothing is saved without the user. A chosen currency (`CONFIRMED`) never changes by itself. When no active account is left, a pending question is dropped and the next accounts decide again.
- The choice is EUR or a currency with current daily rates (`REPORTING_CURRENCIES`, from lists a monthly workflow keeps current). When the current currency is not one of them (its rates stopped, or it was picked automatically because every account holds it) and an active account holds another currency, `GET /reporting-currency` reports `currencyUnavailable` and asks the user again. While every account holds it, amounts are copied rather than converted, so nothing is asked. Totals stay in the old currency until the user answers, and choosing it again is refused.
- `accounts.currencyNoteClosedFor` is the currency the note "Totals are in EUR." was last closed for, kept with the account so that every device agrees. Choosing a currency closes the note in the same transaction; an automatic change clears it, so the note shows once more, also for a currency it was closed for before.

## Converting amounts

- Rates come from the ECB until it stops publishing the currency, else from Frankfurter (`splitBySource` in `src/app/modules/banking/amount-conversion/fx-rate.service.ts`), a free service that averages central banks' daily rates and gets only currency codes and dates. Each source is fetched on its own, so one being down leaves only its own rows waiting.
- Frankfurter can revise a day's average later; converted amounts keep the rate they used. Weekend rates are skipped, because conversion counts in ECB business days.
- A foreign amount without a bank-reported amount in the reporting currency uses the rate of its own day (Friday's for a weekend, the previous publication for an ECB holiday). Until that day's rate is published, the newest stored rate at most `FX_RATE_MAX_AGE_DAYS` older stands in, so the row counts in totals at once, and the conversion job fetches its day's rate like an unconverted row's, whatever its age or account, and converts it again once a newer rate of either currency on or before its day is stored (`baseAmountRateDate` keeps the older of the two rates it combined, so either one can still be corrected). A row with no rate in that window stays unconverted and counts as `excluded.missingBaseAmount`.
- The weekend-to-Friday `businessDate` in `src/app/modules/banking/amount-conversion/converted-amounts.ts` must treat the same days as ECB business days as `toWeekday` in `src/app/modules/banking/amount-conversion/bank-transaction-amount-conversion.utils.ts`, which bounds the fetched rate ranges.
- A pass fetches rates from `FX_RATE_MAX_AGE_DAYS` before its earliest row, since a weekend or holiday row uses an earlier publication, to that many days after its latest row, at most the newest rate due, since only a later publication shows that a holiday had none. Stored rates cover a range only without a gap longer than `MAX_RATE_GAP_DAYS`, so a range fetched in pieces is fetched again.
- A balance has no single date, so it converts at the newest stored rate. Each pass keeps the newest rates of every active account's currency and every reporting currency current.

## Changing the currency

- A change clears every converted amount of the user and copies the ones already in the new currency, in one transaction. When rows are left to convert it bumps `baseCurrencyRevision`, and totals are ready again once a conversion pass finishes for that revision (`baseAmountsRevision`). Until then every money response carries `baseCurrency: null` (`totalsCurrency`). A pass that leaves rows without a rate still finishes the change; those rows count as `excluded.missingBaseAmount`. A change that leaves nothing to convert also finishes an earlier change still waiting for its pass.
- A money response whose currency changed during the request carries `baseCurrency: null` rather than a name its amounts may not be in (`TotalsCurrencyInterceptor`).

## Amount writes

- Only the converted-amounts module (`src/app/modules/banking/amount-conversion/converted-amounts.ts`) writes or clears a converted amount: it owns the same-currency rule and the conversion input columns (amount, currency, transaction and booking dates, instructed amount and currency), whose change clears a row's converted amount. Every transaction that calls it (sync and import writes through the account-history writer, the conversion job) takes `lockReportingCurrencyForAmountWrites` as its first statement, and a change takes the same lock exclusively, so neither can write in the other's currency. Taken after a transaction has locked transaction rows, it can deadlock with a change. The conversion job also skips a user whose currency or revision changed after it fetched rates.

## Conversion jobs

- A change queues a conversion pass at once; the 15-minute run picks up one that was lost. Passes are deduplicated by job id, and BullMQ silently ignores a job added under the id of a retained failed one, so queueing a pass first removes a failed job with that id. Conversion runs while bank sync or file import is enabled. A spec opts in to a pass (`docs/e2e-and-seeding.md`).
- The boot backfill succeeds once per version of its job id (`BACKFILL_JOB_ID`): its completed job is kept, and a later start that finds it queues nothing. A migration that clears stored amounts raises the version, so they convert again on deploy rather than at the next 15-minute run.
