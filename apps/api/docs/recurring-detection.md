# Recurring detection

How `src/app/modules/banking/recurring/` decides which payments form a recurring payment, for anyone asking why some are or aren't listed. The code calls a recurring payment a series, its rhythm a cadence and a merchant a payee.

1. `src/app/modules/banking/recurring/recurring-series.service.ts` picks the payments that count.
2. `src/app/modules/banking/recurring/recurring-payee-identity.ts` links the names of one merchant.
3. `src/app/modules/banking/recurring/recurring-series-detection.ts` finds the series, their amounts and their dates. The limits named below are its constants; `CADENCE_RULES` has one row per rhythm.
4. `src/app/modules/banking/recurring/recurring-continuation.ts` finds an older series that goes on under a new name.

When the stored result is reused, and what a rule change must raise, is in "When the stored result is reused" below.

## Which payments count

Detection reads the owner's whole history by booking date (`candidateRows`). It leaves out:

- pending payments, and payments without a booking date or a merchant key;
- refunds and zero amounts;
- everything no total counts: own transfers, currency exchanges, transactions left out of totals and hidden accounts.

## Which payments are compared

Only payments of one bank account, merchant (with its linked names), currency and direction (money in or out) are compared with each other. Each account is read alone first: small irregular payments from one account would otherwise hide a steady bill paid from another.

Series of one merchant on different accounts are joined afterwards when their payments together still read as one series, as when a subscription moves to another card (`reconcileAccountSeries`). When a series could join two others that don't fit together, none are joined.

## Which rhythm payments have

A rhythm fits (`matchingCadences`) when:

- there are enough payments (`minCount`);
- the median gap between payments is in the rhythm's range (`medianGap`);
- at least `MIN_REGULAR_GAP_SHARE` of the gaps are a whole number of cycles, give or take `toleranceDays`. A gap may be up to `MAX_CYCLES_PER_GAP` cycles, so a skipped payment breaks nothing: 1 January, 1 February, 1 April and 1 May is monthly;
- for four-weekly, every payment is also near one fixed 28-day beat.

Payments can fit both monthly and four-weekly (`matchCadence`). They are monthly when each is near one day of the month, unless all are exact multiples of 28 days apart. Otherwise the rhythm they drift from least wins.

## When yearly payments count

Two payments a year apart are often chance, so yearly has rules of its own (`recognizePartition`, `isCoincidentalYearlyChain`):

- Two payments are enough only at exactly the same amount, and not when both are ordinary retail (`isOrdinaryRetailCategory`). 40.00 in March of two years is a series; 40.00 and then 44.00 waits for a third payment.
- Payments to or from a person are never yearly.
- More than `MAX_OTHER_PAYMENTS_IN_YEARLY_SPAN` other payments to the merchant in between mean chance. So does a pair whose amount was also paid in between, unless that payment has a yearly partner of its own.

## When amounts are close enough

Payments go together at a fixed amount when each is within `AMOUNT_TOLERANCE_PERCENT` or `AMOUNT_TOLERANCE_CENTS`, whichever allows more, of the one before it (`chainByAmount`). Comparing with the one before lets a price creep up over the years: 100.00, 110.00 and 121.00 go together.

If two of them compete for the same cycle, the one on time stays and the one that came early is set apart.

## How one merchant's payments become series

Detection reads the payments it compares in up to three ways (`recognizePartition`):

1. **Together.** All of them are one series if they keep one rhythm at prices that follow each other (`latestPricePeriod`), or at a varying amount when prices that keep a rhythm of their own cover less than `MIN_REGULAR_GAP_SHARE` of them.
2. **By price.** Otherwise each price is read alone, and prices that follow each other are joined (`successivePriceChains`).
3. **By run.** The longest run on one rhythm is looked for, whatever its amounts, and the payments outside it are left out or form a second series (`rhythmStreams`). Payments under several linked names skip this reading.

A single run replaces the result of the first two readings unless they found a fixed series with more payments. When both cover the same payments, the amount is fixed if either reading says so. Two runs replace the earlier result when they cover more payments.

## When a price change stays one series

9.99 for a year and then 12.99 is one series with a fixed amount and a price change. A step too large for one fixed amount joins depending on the reading:

- **Together:** each price holds for at least `minCount` payments, and such prices cover `MIN_REGULAR_GAP_SHARE` of all payments. No two payments are closer together than the rhythm allows, the prices don't take turns, and none keeps a different rhythm. A skipped payment between two prices doesn't matter.
- **By price:** the same, and the new price starts one cycle after the old one ends. Only one older and one newer price may fit each other.
- **By run:** the payments only have to pass the checks for a run in the next section. A skipped payment doesn't matter, and a price that has just started joins from its first payment.

So 10.00 for a year, a skipped month and 15.00 for a year are one series. With a second plan of 25.00 beside them, they are two.

A single payment at another amount can fill a cycle its series would otherwise miss. Read by price, only a series that changed price takes it, and only when no other series could and no second payment competes for the cycle (`retainIsolatedPayments`). Read by run, the payment that keeps the gaps closest to the rhythm is taken: with 60.00 on the 1st of every month except July, and 120.00 on 1 July and 200.00 on 3 July, the 120.00 joins.

Payments before a four-weekly price starts, such as a sign-up charge, are dropped unless they are a series by themselves (`qualifiedBillingHistory`).

## When a varying amount is one series

Payments on one rhythm at changing amounts, such as an energy bill, are one series with a varying amount. Two kinds never are (`variableAllowed`):

- payments to or from a person, which need a fixed amount. Rent to a landlord counts, a shared dinner now and then doesn't;
- weekly spending, which is shopping. Weekly income, such as pay, may vary.

An occasional extra charge may belong to the bill. Extras with a rhythm of their own are another bill (`hasRecurringOverlap`).

When only some of the payments keep a rhythm, the longest run that does is the series and the rest is left out (`rhythmStream`). Chance easily produces such a run, so it doesn't count when:

- a payment left out falls on the same day as one in the run, or the ones left out have a rhythm of their own;
- the run switches back and forth between two prices, or one of its prices has another rhythm;
- its amounts vary and it has more than one category, or is spending that makes up no more than half of the merchant's payments in that time.

The amount is fixed when the current price has held for `minCount` payments, or the one before it had and a new one is just starting, and settled prices cover `MIN_REGULAR_GAP_SHARE` of the series (`streamAmountKind`). Otherwise it varies, also for a while after a one-off: 60.00 for months, 120.00 once and 60.00 again varies until 60.00 has held anew.

## When one merchant has two series

Two prices that each keep a rhythm at the same time are two series: a phone plan of 10.00 on the 3rd and another of 25.00 on the 17th. When one of the two varies, they are told apart only if every payment outside the varying one belongs to the other, at a fixed price (`rhythmStreams`). The checks above for a rhythm among the payments left out and for half of the payments don't apply then.

## Which amount is shown

**Fixed** (`shownPayment`). The latest payment, unless it is further than `ONE_OFF_JUMP` from the price shown before. A limit with a percentage and an amount is passed only when both are. After months of 60.00, one payment of 120.00 is a one-off and 60.00 stays. The jump becomes the price when the next payment stays near it, or when one of the last `REPEAT_LOOKBACK_PAYMENTS` was about as much.

**Price change** (`priceChange`, `priceHistory`). A step over `PRICE_CHANGE` is shown for `PRICE_CHANGE_SHOWN_PAYMENTS` payments, while the series is active. A one-off is no change; the history counts it with a neighbouring price.

**Varying** (`variableAmounts`). The median and range of the last `RECENT_PAYMENTS`. A bill is higher than usual when its latest payment is more than `HIGHER_THAN_USUAL` above every other recent one, with at least `MIN_USUAL_PAYMENTS` to compare with.

**Per month.** The shown amount spread over the rhythm. In a month with a payment, a varying monthly series costs what that payment was. There is no monthly cost until every payment is converted to the reporting currency.

## When the next payment is due

Weekly and four-weekly payments are due a cycle after the last one. The others are due on the series' usual day of the month, the median of its payment days (`addCycles`, `calendarAnchorDay`):

- A short month moves the day only for that month: the 31st gives 28 February, then 31 March.
- A payment a few days early still belongs to the month it was due in. Paid on 30 June, a bill of the 1st is July's (`paymentMonth`).
- When the payment days split into two equal halves more than `SAME_BILLING_DAY_MAX_SPREAD_DAYS` apart, with at least two payments each, the billing day has moved to the latest payment's half. Until then the old day holds.

After its due date a series is late, and after `GRACE_DAYS` more it has ended (`atDate`). A later payment makes it active again and is stored as a restart, which also brings back a series the owner had hidden.

## When two names are one merchant

Banks write one merchant in several ways. Two names are linked when their payments have the same direction, currency and single known category, and either (`inferRecurringIdentities`):

- the bank gives both the same name. On a card payment only the printed merchant counts, so shops that share a payment processor stay apart, and "Transfer to …" gives a name only on a transfer;
- both have the same company in a structured SEPA record with an IBAN, ignoring case, accents, spaces and punctuation, and one of them ends in a legal form such as "Ltd".

Someone identified as a person is linked only to names already known as a person's, by identification or by the bank's transfer text. The brand and company that group merchants on Trends are not read.

## When a series goes on under a new name

Without such evidence, an older series can still continue under a new name (`findContinuationPairs`). Both need the same direction, currency and single known category (neither a transfer to or from a person nor ordinary retail), and at most one recipient IBAN between them. Then either:

- the older one is monthly and fixed, and the new payments follow on the same account, on its billing days, at exactly its settled price. One name has extra words, with the same first and last word: "Alex Example" and "Alex Jo Example". One new payment is enough;
- both are fixed series on the same rhythm at about the same price, not to a person, and one name is the other plus words at the end: "Example Gym" and "Example Gym Exampletown".

The two must also read as one series together, and neither may have a second possible partner. The owner can unlink a pair and link it again.

## What a linked series takes from its current name

Once names or accounts are linked, the price and due date come from the payments under the current name or account, as long as those are a series by themselves (`latestNamingPeriod`, `currentSourceRows`). Older payments stay in the history but don't move the due date. Names that take turns count as current together.

## What is found but not listed

Spending whose every payment is ordinary retail, such as weekly groceries, is found but not listed (`isOrdinaryRetailExpense`), unless the owner had decided on it. Hiding a series takes it out of Upcoming's totals, the expected payments, the recurring changes and Stands out; its transactions still count in every other total. How a decided series keeps its payments is in `docs/derived-data-writes.md`.

## When the stored result is reused

- Recurring detection is stored per user (`recurring_snapshots`) and reused while the user's history version is unchanged. Statement triggers on `bank_transactions` (`src/app/core/database/migration-support/bank-history-change-function.ts`) add a change note per user and writing transaction; the version is the sum of the notes plus the user's bank account ids, which covers rows deleted with their account. Writers insert only their own note key, so they never wait for each other; reads and the daily recompute fold notes without changing the version. A column detection starts reading must not be on that file's untracked list. Detection reads no `bank_accounts` or `bank_connections` column besides the ownership join and `isHidden`, marked per account in the version; another such filter needs a note. Of `merchants` it reads only `kind`; merchant identification adds a note in the same transaction when it changes a merchant's kind. `TRUNCATE` writes no note.
- Any change to detection output or `toPayload` raises `RECURRING_DETECTION_RULES_VERSION`. Overlapping reads share one detection per history version until the last finishes; its leader reserves it while loading but computes and stores only after releasing its read connection.
- A list of transactions says which rows belong to a recurring payment (`findRecurringAmong`) from the stored result as it is, in one read, even when the history has changed since: detecting again takes too long to hold up a page. A payment that just arrived is marked once Home, Upcoming or its details have detected again; a series the owner hides or cancels counts at once, because decisions are read with the result.

## When the owner cancelled a bill

"I cancelled this" is for bills only: the payments stop, where hidden ones go on but don't count. A cancelled bill has ended whatever its dates say (`atDate`); what it paid this month stays counted.

A later payment is told in `cancellation.paidSince` until the owner says the bill goes on or this was the last one. That answer names the payments seen (`answered`), so one the bank sends afterwards is told too. Later goes by `date`, not arrival, also past the common covered day.

"It goes on after all" is stored too (`cancelledOn` null). A bill with either answer stays listed, on the rhythm stored with it, whatever detection finds later (`keptSeries`).

A cancellation belongs to the series that holds the latest payment it was made on (`cancelledSeries`), else to the one a hide would find.

## When the owner decides on a series

Two decisions on a series must not race: lock the owner's account row (`SELECT id FROM accounts WHERE id = $1 FOR UPDATE`) in the write transaction, then re-read the decisions.

- **Hide and cancel** set a state (`decideOnSeries`): two equal ones both succeed and leave one row.
- **Link and unlink** depend on the state that was read: return 409 when it changed.

Test both with two simultaneous requests (`Promise.all`).
