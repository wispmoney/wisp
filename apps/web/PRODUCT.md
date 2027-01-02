# Product

How Wisp looks and behaves is in `DESIGN.md`, code rules in `docs/frontend-conventions.md`, and terms in the root `GLOSSARY.md`.

## Who it is for

People with bank accounts, in any country Enable Banking covers, who want to know where their money goes. A phone is for quick answers, a computer for longer work. Each person owns their data. Sign-up is meant to be open.

Their question: am I spending more than usual, and why?

## What it promises

- **The answer comes first.** This month's spending against usual, and the day it counts through, without a tap.
- **Every figure leads to its transactions**, and their total is the figure.
- **Nothing is invented.** An unknown figure is blank with a reason; zero means zero. No prediction, coverage or bank support is implied that the data can't back.
- **Mistakes are cheap.** A correction shows its effect before it is saved and can be undone.
- **Wisp only reads.** It never starts a payment or changes anything at a bank. Categories, tags and notes are Wisp's own.
- **Privacy, security and correct figures** come before growth.
- **It works for everyone.** WCAG 2.2 AA on every screen, by touch, mouse, keyboard and screen reader. Where a design falls short of it, accessibility wins.

## Where data comes from

Bank sync through Enable Banking stays current by itself. Statement files fill in history that sync doesn't reach and banks without it. Enable Banking's UK coverage is weak; don't assume it.

- Opening the signed-in app refreshes the banks that are due while saved data stays on screen. It has no button, progress text or notice: failed syncs retry by themselves. Expired consent shows at once, and a failing sync after 24 hours, when the person is also emailed.
- Import is behind `FILE_IMPORT_ENABLED` on the API, its column mapper behind `FILE_IMPORT_MAPPER_ENABLED`. Screens: `docs/file-import.md`; rules: `apps/api/docs/file-import.md`.
- What a bank sent is never questioned. Questions to the person concern only rows from files.
- An account's name is the owner's own name for it, else the bank's description of it, else the holder's name, else its type. Accounts of one owner that share a name are told apart by as little as needed, in a fixed order: the bank before the name, then the currency, the type and the last digits after it.

## Free and paid

Everyone has the same pages, figures and controls. Bank sync is the only thing that needs a subscription.

- A paid feature is visible where it belongs, such as "Connect a bank" beside importing a file. Someone without a subscription who uses it is told there what it does and what it costs. While it can't be bought, Wisp says it isn't available yet and offers importing.
- Nothing else asks for money: no banners, locks, badges or interruptions, and no price before someone reaches for the feature.
- Importing, every page and every correction work fully without paying.
- When a subscription ends, syncing stops and everything already in Wisp stays.

## What each page answers

| Page         | Question                                       |
| ------------ | ---------------------------------------------- |
| Home         | How is this month going, and what needs me?    |
| Transactions | Which payments are these, and are they right?  |
| Trends       | How do my spending, income and balance change? |
| Upcoming     | What is due next?                              |
| Accounts     | What do I have, and is it up to date?          |

A figure belongs on the page whose question it answers, and needs a decision it helps someone make. So Wisp leaves out a money flow diagram, a greeting, "Left over each month", bills by category, arranging Home and a separate Categories screen. One-off purchases and recurring changes aren't on Trends, because Home's Stands out and Upcoming cover them.

A link from a figure takes the chosen period along, so that both agree; the navigation doesn't.

**Home.** Spending by category and against usual through the last common day, the balance with its date, and To do (on a wide screen, on every page). It opens on the last month with data; another period or day changes only what counts it. In the first 7 days of the owner's month, one line under Left over says how last month ended and opens it, only when that month is complete and has a usual. One line covers accounts without recent data; late ones can be left out. Without data, it only says how to add some.

**Transactions.** One list for everything. A figure elsewhere opens it with the filters a person would recognise (`docs/frontend-conventions.md`, "Charts"). The list, its total, its counts, picked rows and export use the same filters.

**Trends.** Spending, Income, Left over and Balance share one period, accounts, comparison and day. Spending splits by category, merchant or tag. A category's page adds its months, merchants and transactions. A tag's share is of all spending, because a transaction can carry several.

**Upcoming.** Expected bills and income. The calendar shows both kinds, the total one. The total covers the next 30 days, so it means the same on any day of the month; late payments and ones the bank has no data for yet stand in the list with their amounts but don't count in it. It is the page's only total of what is to come; what was paid this month closes the list. Hiding a recurring payment only takes it off this page and its totals; its transactions still count, and nothing is cancelled at the bank. A bill the person says they cancelled ends at once instead: it is no longer expected or late, and what was paid stays counted. A payment after that is a warning at the top of the list, and the person says whether the bill goes on.

**Accounts.** Accounts by bank. A hidden account leaves lists and totals but keeps its transactions. Deleting an imported account says what goes and offers hiding instead. When a bank is approved, Wisp asks once whether imported accounts are the same. A join can be undone for an hour, if nothing changed since.

**Quick search.** From 1000 px, not in Add data. Its text is never stored.

**Settings.** Includes hiding amounts per device (a fixed mask, never a blur, which can be read back) and read-only, revocable AI access, which expires unless chosen otherwise. No clean-up controls.

## Rules for figures

- A running period and a picked day are compared with the same days of earlier periods. A finished period is compared with whole periods. Usual is never pro-rated. An incomplete period is marked "so far", and averages use complete periods only.
- A running period's chart shows the whole period from its first day, with the usual for the days to come: what earlier periods came to, never a prediction. Above it, the usual names the day read ("Usual by 4 Nov"); a finished period's has no date.
- Totals stop at the common covered day, and the screen says which day. Missing days are marked on the chart and named beside the total; the total counts both sides of them, and the comparison is hidden.
- With too little history, spending has no comparison. A new account counts from its first day and is named in the comparison.
- Words before percentages: "€40 more than usual"; without room "€40 more", never a bare "+€40".
- Left over is headlined only for a period that has ended, because late income makes a running one look like a shortfall. There, in and out lead, and what is left is named "so far".
- Balances are compared only if both know the same accounts and days.
- "About the same" means under 0.5% of the compared period (left over: of its larger flow).
- Each figure appears once on a screen. Headline words match how the figure is computed.
- Weekly comparisons use the average of earlier full weeks.
- A row left out of totals stays listed, muted and labelled. Balances still count it. A merchant counts its transactions not in totals, and with nothing in totals shows no amount.
- The amount filter compares size in the main currency, whichever way the money went. A transaction without an exchange rate never matches.
- Recurring payments keep who was paid apart from which series it is. No guessing by similar names, no rules for one merchant.

## Corrections

- A change applies to one transaction. Similar ones are offered separately with a count, none picked in advance. Only Categorize starts with a merchant's payments ticked: it sorts them together.
- Nothing is written before the person confirms. The result says how many changed.
- The newest category change, or bulk tag or leave-out change, can be undone for an hour while the page stays open. Every other reversible choice, such as hiding, has a lasting way back where it was made.

## Messages Wisp sends

Only what the person must act on. Email and push cover reconnecting a bank and a stopped sync. On request, email also covers import and add-data reminders and a computer link. No spending, balance, budget or digest alerts.

## Brand and claims

- The product is Wisp, trade name Wisp Money.
- Public copy speaks to the whole EU, leads with what Wisp does rather than privacy, and names no bank.
- Never make up testimonials, customers, benchmarks or certificates.
