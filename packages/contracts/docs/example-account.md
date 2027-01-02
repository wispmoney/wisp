# The example account

`exampleAccount(lastDay)` (`src/example-account/example-account.ts`) builds one invented person's money for the twelve whole calendar months before `lastDay`'s month, plus that month so far. `src/example-account/ledger.ts` holds the data. The API fills an empty Wisp account with it (`apps/api/src/app/modules/example-account/example-account.service.ts`), and the public site can read the same rows. The same day always gives the same rows.

`exampleBills(lastDay)` gives the bills Upcoming shows for the 30 days after it, from the same schedule. The public site's homepage shows them all on a calendar. The API's detection rule stays the one that decides: `apps/api/src/app/modules/example-account/example-account.spec.ts` compares the two.

Everything is invented except the known brands in `BRANDS`. Add no real person, address, city of residence, IBAN or real local shop.

## What follows the calendar

These keep their day of the month or their season, so they move through the year as `lastDay` does:

- `MONTHLY`, `SALARY`, `INTEREST` and the moves between accounts: a day of the month.
- The raise: the first April or May salary that has an earlier salary to compare with. It stays under what recurring detection calls a price change (`PRICE_CHANGE`), so the risen bill is the only one.
- `SEASONS`: how dear each month's shopping and going out are, which with `OCCASIONS` makes summer the dearest season.
- `OCCASIONS`: the two weekends away, the summer holiday, the tax refund and the December gifts. They happen only in the twelve whole months, so each is there once and none is half done on `lastDay`.

## What keeps its distance from the last day

These are always equally recent:

- `PAID_DAYS_AGO`: the newest payments, the three transactions to categorize, the refund and its purchase, the one-off purchases, freelance income, and the notes and tags outside the trips.
- `LATE_BILL`: due shortly before `lastDay` and not paid. Its earlier payments are on that day of the month.
- `RISEN_BILL`: the higher price is its latest payment.
- `HABITS`: weekdays counted in weeks back from `lastDay`.

## Rules that are easy to break

- Every account has a transaction on the first day. Data coverage starts at an account's first transaction, and a later start shows as an account that counts from a later date.
- A habit must not fall into a monthly or quarterly rhythm: outside groceries, eating out and shopping it would be listed as a recurring payment, and a gap in it as an ended one.
- The Travel card is a euro account. A payment abroad stores the pounds or kroner charged and the euros taken (`UNITS_PER_EURO`), so loading looks up no exchange rate.

After changing the data, run `apps/api/src/app/modules/example-account/example-account.spec.ts`, which checks days spread over a year, and `apps/api/test/e2e/example-account/example-account.e2e.spec.ts`.
