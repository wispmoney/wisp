# Product

## Users

Wisp is for anyone with accounts at a bank Enable Banking covers, in any country; sign-up is open. Each user owns their account and its data and may use several bank accounts and devices. Success means being able to pull up current banking information whenever needed and use it to understand spending and financial habits.

## Product Purpose

Wisp is a personal finance application for tracking real financial data across connected bank accounts. It should make current account information, balances, and transactions easy to retrieve and inspect, then support richer understanding through transaction categorization with user-controlled manual correction, and spending and habit statistics.

The product is useful when it gives each user a dependable, always-available view of their finances.

## Positioning

Wisp is a read-only financial record for each user, on any of their devices. It takes real bank data two ways. Live sync through Enable Banking is the main path where it is available, because it stays current by itself. Statement files the user imports are the other path: for history that sync does not reach, and for banks or accounts without live sync. An account can have either or both.

## Operating Context

- Enable Banking is the live-sync integration. Its UK coverage is weak; don't assume it.

## Capabilities and Constraints

- Banking connects real bank accounts through Enable Banking, syncs them in the background and shows read-only transaction lists and details with automatic category suggestions and manual correction.
- Opening the verified, signed-in app in the foreground refreshes eligible bank connections while saved data remains visible. Returning from a hidden app starts a fresh opening; route changes, ordinary focus, polling and reconnect do not trigger bank refreshes. The refresh runs quietly: there is no Refresh button and no inline progress or result text, and its outcome raises no toast of its own, since failed, incomplete and rate-limited syncs retry on their own; only shared problems such as a lost connection or an expired session do. Each bank's line on Accounts shows expired consent at once, and a failing sync only once the bank has gone 24 hours without a fully successful sync, the same point at which the user is emailed. Foreground work stops when the app hides or the session changes; requests are never queued or automatically replayed. A completed refresh updates saved banking and derived financial views, including partial or failed ingestion.
- An account without bank sync (`GLOSSARY.md`) gets a file-first app: no screen offers to connect a bank or mentions live sync, Add data opens the import, empty states ask for a statement file, the app asks banks for nothing when it opens, and banks left from before show as plain accounts with no access, sync or reconnect state. There is no upsell to live sync.
- The application is read-only toward banks. Transaction categories are Wisp metadata and may be suggested automatically or corrected manually; Wisp must not initiate payments or mutate bank-account data.
- Statement file import sits behind `FILE_IMPORT_ENABLED` on the API (with it off, Accounts and Settings show nothing of it) and its column mapper behind `FILE_IMPORT_MAPPER_ENABLED`. Behavior: [`apps/api/docs/file-import.md`](../api/docs/file-import.md) and [`docs/file-import.md`](docs/file-import.md).
- Accounts lists accounts by bank (`GLOSSARY.md`, Bank identity): a synced bank holds its synced accounts, then the imported accounts whose bank has its name; other imported accounts group under their bank's name, and those whose statements named no bank under Unknown bank, last. The owner can change an imported account's bank. After a bank's approval, Wisp asks once whether to join the imported accounts that may be the same accounts; joining can't be undone.
- Home answers how this month is going: spending against the usual pace up to the last day the data covers, the balance and the bills due soon, what needs the user, and what stands out this month. It is not a general prediction engine; the years live in Insights.
- Insights splits a month's or year's spending by category, by merchant or, for an owner with tags, by tag. Every row is compared like the total. A tag's share is of the whole period's spending, as a transaction can carry several. Below the split it names the period's one-off purchases and, for a month, its recurring changes.
- Merchant details total what was paid to a merchant or person, grouping merchant names that share an identified brand. They open in the Insights rail, at their own address.
- Integrations provides expiring, revocable, read-only access tokens and a hosted Streamable HTTP MCP endpoint; clients connect with the server URL and a bearer token.
- Privacy, security, and financial-data correctness take priority over growth.
- Currency scope and the accessibility target are open decisions.

## Brand Commitments

- The product is named **Wisp**.
- The brand identity (name, logo, palette, typography) is defined in `DESIGN.md`, which is the binding reference for visual work.
- Wisp has no legal, testimonial, customer, benchmark, or other proof assets. Never fabricate them.

## Product Principles

- Bank sync is authoritative and never asks the user about what it fetched; questions to the user concern only rows from imported files.
- Recurring payments keep merchant identity apart from payment-stream continuity: no fuzzy name matching, alias registry, merchant-specific code or manual combine control.
- Notifications interrupt only for what the user must act on: push covers reconnecting a bank and stopped sync, and email covers the import reminders the user turns on for imported accounts. Wisp sends no spending, large-transaction, low-balance, budget or digest alerts.
- Settings and Profile have no data-cleanup controls.
- Public copy outside the app addresses the whole EU, leads with product value rather than privacy, and never names a specific bank.
- Never imply bank coverage, financial insight, or prediction quality that the integration and data cannot support.

## Accessibility & Inclusion

No product-specific accessibility standard or user need is set; the target standard is an open decision. Interface work preserves standard web accessibility and usable access across personal devices.
