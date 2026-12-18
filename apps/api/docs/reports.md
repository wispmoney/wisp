# Reports

The rules behind the report reads that their code can't show. Terms are in the root `GLOSSARY.md`.

## Stands out

`src/app/modules/banking/summary/stands-out.ts` holds the limits; the reasons behind them are here.

- Every limit is a share of the owner's own spending in the compared periods, never an amount of money, so it holds for any income and currency.
- A category is compared with the same days of the owner's complete earlier periods of the same kind: months for a month, weeks for a week. Recurring payments are left out, so a bill paid a few days early or late makes no line.
- Uncategorized spending could belong to any category, so a claim must still hold with it counted in. Otherwise a period the AI hasn't categorized yet would look low.
- A "below" claim waits until most of the period has passed, the same share of a week, quarter or year as of a month, because a usual purchase may still come. It also stops at the last day covered by every account the category is usually paid from, so a late account doesn't make a category look low.
