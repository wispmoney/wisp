# Statement file import

How `src/app/modules/file-import/` brings a bank's export files into the same tables bank sync writes. The rules imported and synced rows share are in `bank-transactions.md`.

## Switches

`FILE_IMPORT_ENABLED` turns the `/bank-imports` routes on; `FILE_IMPORT_MAPPER_ENABLED` lets one model call work out the columns of a table in no known layout. Known formats never call a model. With the mapper off, failing or out of credit, an unknown table is refused as not supported yet.

## Folders

`src/app/modules/file-import/` is sorted by job:

```text
api/             the routes and the upload queue
importing/       imports: account choice, matching, writing, later changes
saved-layouts/   layout proposals, previews, saved layouts, misses
  mapper/        the column mapper
bank-requests/   bank requests, the bank coverage digest
runner/          the parse child process
parsers/         reading files
```

`scripts/runtime-image-smoke.js` names the runner's built path.

`src/app/modules/file-import/parsers/` is sorted the same way:

```text
values/        dates, decimals, currencies, running balances, description fields
containers/    CSV, workbook (Excel, web page table), ZIP and XML reading
banks/         code for one bank, in a file named after it
formats/       the standard formats
tables/        CSV and Excel tables read by layout
  layouts/     the built-in layouts, one file per country
```

- A parser folder imports only from those above it, and formats and tables never from each other; lint refuses the rest. A standard format may ask a bank's file about that bank. What two folders need goes in the earlier one.
- `src/app/modules/file-import/parsers/containers/workbook.ts` picks the reader that opens a workbook, by content.
- A file is matched against the built-in layouts in order, so `src/app/modules/file-import/parsers/tables/csv-layouts.ts` lists the countries in a fixed order.
- Words banks write (pending, debit, balance lines, date headings) go under their language in `src/app/modules/file-import/parsers/tables/bank-words.ts`.
- A rule any saved layout uses stays in the layout reader, even when it was first seen at one bank.

## Upload and parsing

- Limits are in `src/app/modules/file-import/parsers/parse-limits.ts` (its spec pins the web's copy equal). The route counts the body as it streams, whatever `Content-Length` says. Files are held in memory only, never stored, so an API process takes only a few uploads at once; later ones wait with their body unread, then get `import_busy`.
- Files are parsed in a short-lived child process (`src/app/modules/file-import/runner/`), not a sandbox: it starts with an empty environment and piped stdio under V8 old-space and time limits, and keeps the API user's filesystem and network access. A slow parse holds an upload slot until it ends or times out, delaying other users' uploads. The child loads only the parsers and their limits; the parent validates its whole answer first. Names, payment texts and descriptions get single spaces before being cut to length; references keep theirs, since matching compares them exactly.
- Parsers decide the format from the content, never the name. A statement stating both balances must reconcile, and a running balance follow its rows (`src/app/modules/file-import/parsers/values/statement-balance.ts`): else `parse_failed`, or `layout_not_recognized`/`layout_unknown` for CSV.
- Each account's statements per format are joined in sequence-number then date order, as if dropped in turn (`src/app/modules/file-import/importing/statement-chain.ts`). One that opens at the previous closing balance is taken whole; otherwise its rows the matching ladder pairs with earlier statements' rows of the same day count as already present. A statement that neither follows on nor repeats a row is a gap: imported, with its days and amount in `statementGaps`; on a synced account only days outside sync coverage count, which may split it in two.

## Which account

`src/app/modules/file-import/importing/statement-placement.service.ts` decides for the preview and, again under its locks, the import: a chosen account gone by then is `import_not_saved`; a bank connected meanwhile waits for the join offer. Two banks on one account are refused before passing `BANK_IMPORT_MAX_IMPORTED_ACCOUNTS` accounts (a file can name many). A statement whose account number is no IBAN is refused (`account_bank_conflict`) when it gives another bank than its imported account records.

A statement goes, in this order, to the account the user chose, else the synced account with the file's IBAN and currency (or the one whose IBAN holds the statement's bank code and account number), else an "Imported files" account of that bank and currency, created when needed. A file that names no account goes by bank (any spelling) and currency, to an active account when one fits, including one without an IBAN whose bank is known: the user's, else the first import's that named one. Wisp's own export names an account without an IBAN in its Account column, so each such account imports as its own; its formula-guard apostrophes are taken off as it is read.

An account guessed by bank and currency, by bank code and account number, or by an IBAN a model-proposed saved layout read must look like the statement (`isConfirmed`): once enough rows of a format fall within the days the account stores, the ladder must match at least half of them, else `target_account_unconfirmed`. The ladder is the plain one, except for a statement known by bank code and account number, which gets the reference fallback ("Matching" below). On real exports under 3% of those rows matched by coincidence on the wrong account and over 99% on the right one; the minimum overlap is a chosen value. This check reads without the sync lock: the ladder runs again under it. Two fitting synced accounts are `ambiguous_target_account`. A built-in reader's or layout's IBAN and the user's choice are trusted unchecked. Choosing a new account picks the imported-files account of that bank and currency, so later drops find it again.

## Matching

The ladder is in `src/app/modules/banking/transactions/bank-transaction-matcher.ts`. Traps it handles:

- **References lie.** Banks write transaction-type codes, card schemes, daily counters and placeholders (`NONREF`, `NOTPROVIDED`) in the reference field, so a reference counts only when no other row of its own source among the rows compared carries it. A reference matches only within 3 days, because monthly and weekly payments reuse theirs. The date steps never pair rows with two differing references; a row whose only nearby candidate has another reference is doubtful.
- **Two numbering schemes.** A file can number its statements in another scheme than sync's, so no file reference ever equals a synced one. When enough probed rows show this (`REFERENCE_FALLBACK_MIN_PROBED_ROWS`, chosen, not measured), sync's references are set aside for that account and format: the ladder takes only unique candidates, and same-day look-alike groups of equal size pair by most similar counterparty and description; unequal groups stay doubtful. Each imported row records its statement's numbering (`statementNumbering`), so the same fallback also runs between imported statements of different numberings, after fewer probed rows. It runs only where the account is known to be the statement's: a synced account the statement names or the user chose, or an imported-files account found by an IBAN a built-in reader read (`inFileAccount`). Which situation, sync's included, uses which variant is `matchFor`.
- Within one drop, each format's rows meet the rows earlier formats in `FORMAT_MATCH_ORDER` added, so a payment exported in several formats imports once.
- Otherwise the plain ladder holds another account's statement rather than taking it as present. What the ladder cannot decide becomes a doubtful row.

## Final days and writing

- On a day bank sync is final for (`finalSyncDays`), a row the ladder did not match, new or doubtful, is a payment sync never sent: it is neither added nor asked about (`src/app/modules/file-import/importing/never-sent-rows.ts`). It is kept on the import as a `not_in_bank` row, which the user can add, alone or grouped (all or none per request).
- New rows get `importId` and are written through `addFileRows` (account-history writer). The sender may choose the import's id (`importId`): sent again, that import is saved once and answered with its summary, after another derived-data refresh, since the first request may still be in its own or have stopped before it. The import record, its rows and its doubtful and never-sent rows share one all-or-nothing transaction, under its synced connections' leases or the imported-files connection's lock. After the commit the derived-data refresh runs over all history (`derived-data-writes.md`, "Refresh after a write").
- Each file covers, per account, its own first to last day (`files` in `accountLastDays`): a statement's own days, else its first through last payment, without the days between statements that do not follow on. A day that any file or sync covers isn't missing.
- An older import has no `files` and counts as one file: from its `dateFrom`, or with several accounts from the first payment it added, through the account's `date`. Without any `accountLastDays` it covers every account through its `dateTo`; with some, an account without a day gets none.

**Preview** (`POST /bank-imports/preview`) runs the upload's checks, refusals and account choice, writing nothing but a refusal's layout miss. Per account it runs the import's own ladder twice (`previewMatches`): as if the account were empty, and against its stored rows and final days. Neither takes the import's locks, so a sync in between can change the import's counts. It answers every row with its outcome, repeated ones included; the rows are never stored or logged.

`bank_import_doubtful_rows.kind` tells a question (`doubtful`) from a row the bank never sent: one the import left out (`not_in_bank`) or one a later sync removed from a final day (`removed_by_sync`). Both use the never-sent endpoints. Summaries count unanswered rows; no count is stored. Log lines count never-sent and removed rows, never their content.

Removing an import, answering a question and adding never-sent rows share one `open` in `src/app/modules/file-import/importing/existing-import-actions.service.ts`, which finds, locks and checks the import.

Removing an import deletes the rows it inserted (never-sent rows the user added among them), then the import record, whose doubtful and never-sent rows go with it by their foreign key, and the accounts the import list marks `removedWithImport`, never another empty one. Rows a later sync took over stay, with neither the import nor its statement numbering. Nothing reads a removed import afterwards: the account keeps its activation day (`accounts.firstImportOn`), and the inactive-account job also reads visits. Only a signed-in session can import, and its first request of the day stores a visit, unless that write fails. Removing the connection an import wrote to deletes the import with its rows and questions (the foreign keys cascade, `docs/bank-connections.md`, "Connection removal and sync coordination"), unless it keeps the accounts, which takes the imports along.

## Imported rows and later syncs

- Bank sync never waits on the user: its rows are stored as the bank sends them, and every question concerns a row that came from a file. A user's answer is final.
- `ImportedRowRecordsService` registers itself as it is constructed, before any lifecycle hook starts the queue workers whose syncs use it.
- **Takeover.** On an account holding imported rows, booked sync rows first run the ladder against them, roles swapped. An imported row it matches or pairs with a sync row receives the sync row's identity keys and bank fields, keeps its `id`, category and manual edits, and loses its `importId`, though `rowsAdded` still counts it. A row the sync upsert skipped, because the categorization worker holds it, keeps its import until a later sync writes it. Two indistinguishable rows of one day may swap; nothing is added or lost. Pending sync rows never take over. A booked row continuing a stored pending payment takes over nothing: an imported look-alike gets a question instead (`adoptImportedTwins`). An unmatched imported look-alike is never merged. On a day outside sync coverage it gets a question on its import (Check in the web): the same payment deletes the imported row after moving the owner's edits (`OwnerEdits`) to the synced row, where that row has none of its own; different payments keep both. Inside coverage nothing is asked: the day becomes final and the sweep settles it.
- **Sweep** (`sweepImportedRows`). Once a complete fetch records coverage, the same sync transaction removes every imported row on a final day that sync did not take over, but its snapshot and the user's edits stay on its import as `removed_by_sync`, so it can be added back. The sweep locks the rows it removes before snapshotting them, so an edit saved meanwhile either lands before the snapshot or finds the row gone. The edits also move to the closest synced look-alike that has none of its own (`pickCarryTargets`). Rows with edits pick their synced look-alike first, so a row without edits never takes the one a row with edits needs; the others still get one of the rest. A hidden or cancelled recurring series follows a removed payment to its look-alike, or drops it when there is none. Never removed: rows this write took over, and a row the user added as a payment of its own, from a question or the never-sent list (the `resolvedTransactionId` of a `new` resolution). An existing row a question was answered as a duplicate of is not protected.

## Import reminders

`src/app/modules/import-reminders/` emails the owner of an imported account once a month to import a newer statement, only while `FILE_IMPORT_ENABLED` is on. The limits are in `packages/contracts/src/notifications.ts` and `src/app/modules/import-reminders/import-reminder.service.ts`.

- A reminder is off until the owner turns it on. The API stores a day of the month per account; the web app sets one day for all of them. Hidden accounts get none.
- A reminder day soon after an import into that account (`RECENT_IMPORT_DAYS`) sends nothing and doesn't count as unanswered.
- Reminders for an account stop after `IMPORT_REMINDERS_UNANSWERED_LIMIT` in a row with no import into it. Its next import starts them again, and so does turning them off and on.
- The link in each email turns off that account's reminder without a login.
- Home asks only owners whose account was made after reminders existed to set one (`accounts.importReminderStep`). Whether or not a reminder is on, it lists an imported account whose newest import is older than `STATEMENT_OUT_OF_DATE_DAYS`.

## Formats

Standard formats and the readers of single banks: `file-import-formats.md`. CSV files, workbooks and their layouts: `file-import-tables.md`.

Test files, rewritten from public exports or hand-made: `import-test-files.md`.

## Balances

Only an imported-files account's balance follows its rows: an anchor plus the rows booked after the anchor's day (`src/app/modules/banking/connections/file-account-balance.service.ts`), recomputed in the transaction of every import, import removal, row added and balance entered. The anchor is the later-dated (`newerBalanceAnchor`, a tie to the user's) of the newest unambiguous stated day balance in the rows (`findFileAnchor`) or statement closing balance an import recorded, and the balance the user entered (`statedBalanceAmount`). No balance history rows are stored (`bank_account_balances` stays sync-only), and no computed `balanceAfterAmount`, since the duplicate ladder compares it (a statement's own is kept); the balance trend derives its history from `balanceUpdatedAt`. An import stores each statement's closing and opening balance with the days it covers (statements that follow on as one entry), for past days (`totals-and-reports.md`, "Balances over time"). Of two closing balances on one day, the last one stored is the account's. One stored for a linked account (`onlyPastDays`) never sets a current balance, also after the bank is removed. An older import covers the days from its last recorded gap, or else its first day. An imported row without a booking date takes its value date, else its transaction date, with `bookingDateFilled`.

The balance is recomputed under the imported-files connection's lock, which imports and import removals take, so its rows stay as read. Removing a connection removes the imports filed under it, so the accounts anchored on their closing balances are found before and recomputed in the same transaction.

## The column mapper

For a table no reader claims, one Anthropic API call with no tools and a fixed answer schema proposes a layout (`src/app/modules/file-import/saved-layouts/mapper/layout-mapper.ts`). `MAX_MAPPER_INPUT_BYTES` leaves room over measured requests: the largest synthetic export sends under 3 KB, a 26-column table of longest masked cells about 15 KB. A proposal that does not validate or read the whole file is never offered. A failed call logs its HTTP status and error type, or the kind of connection failure, never the reply's text. Its usage records (`docs/categorization.md`, "Calls and failure handling") go under the uploader's account.

Before any call, a table with lines above or below it that look like rows (cells like values, or a last row cut short) is refused with `layout_not_mappable`: a layout skipping them would silently drop rows. A table titled as pending is left out first (`file-import-tables.md`, "Rows left out"). A line with a word where rows hold dates (a total) is none, unless it means pending or replaces a workbook's day number beside another date. Reading a workbook also refuses skipped lines with booking dates. Saved layouts that would skip rows are passed over.

Before that check, a text file with no final line break is refused with `parse_failed` when a line below its table has a date, or its start, by the saved layouts' rule (`file-import-tables.md`, "Where a file ends"). Otherwise `endCheck` tells the owner that the last line is left out or that the last amount may be cut, worked out again after a correction.

`src/app/modules/file-import/parsers/tables/table-mask.ts` decides everything the model may learn: masked headers, a few masked rows and per-column masked shapes, with only currency codes and direction or status words sent as written. No other row value is, because in a short export a repeated name looks like a direction column. A header naming a date over a date column is sent as written, except its cells holding a numeral (an account number in a title line); any other header is masked like a row, because a holder's details line above a headerless table can pass for a header. Masking that costs no accuracy stays; showing more needs a measured gain on synthetic exports. AI features send what they need to work well, nothing more.

A correction (`src/app/modules/file-import/saved-layouts/layout-correction.ts`) resends the unstored file and must read every row like a proposal. It replaces the proposal's layout with no model call, daily proposal or new expiry, and its amount kind replaces the proposed one, never flipping it twice. Every reading has a `version`, a hash of its layout: a confirmation that names another than the stored one is `preview_changed`, so nobody saves columns they did not see.

A saved layout without header or account can read another bank's export of its shape, so a drop without a chosen account asks which account (its bank's fitting ones first), with each file's first rows as read.

Proposals and saved layouts are limited per user. Proposals store the header and column shapes, never row content. The answer to a proposal also lists every column with its heading and one cell as written (`fileColumns`), and one date as written and as read (`dateExample`), for the owner to choose columns by. A column's cell comes from a row that is not pending, where one fills it. Each comes with the date the importer's own reader makes of it in every format that fits (`readAs`), so only the API knows how dates are written. `isDayCount` marks a workbook's number cell that counts days under a heading that names a date: its owner sees the date, never the count. These are read beside the masked sample, go to nobody but the sender of the file, and are never stored, logged or part of the model's input, which `toMapperInput` builds from the masked sample alone. Learned layouts are never shared between users.

## Picked bank, misses and bank requests

- **Picked bank.** An upload or layout proposal may send `bankId` (a `BANK_LIST` id or `other`), which the import, the proposal and its confirmed layout keep.
- **Misses.** When the pick is a verified bank and none of its entry's readers read the file, `bank_import_layout_misses` keeps the bank, the time and which path read or refused the file, never anything of the file. Reader misses are written with the import, so a resent drop counts once.
- **"Tell us your bank"** (`POST /bank-imports/bank-requests`) keeps a plain-text bank name, country and file types in `bank_requests`, rate-limited per user. The name is data, never instructions.
- **Adding a bank.** At most once a day `BankCoverageDigestService` emails `OPERATOR_ALERT_EMAIL` the new banks requests or saved layouts name, plus verified banks' misses. A built-in layout needs one such request or layout and a real export showing the columns: a public sample, or that layout's settings and headers, never rows. A headerless export needs two independent files.

## Refusals

Every refusal is a typed code of `@wisp/contracts`, worded once in `packages/contracts/src/imports.ts` for the API's `message` and the web's copy. The parse child reaches only `PARSE_REFUSAL_CODES`. `mapper_limit_reached` answers 422, not 429 (`docs/request-limits.md`, "The 429 body").

## Running time

The import runs inside the upload request: an immediate result, no job state or stored uploads, at the cost of the wait and of few imports at a time. Measured on staging with one CPU each for API and database and synthetic data, a 20,000-row drop took 13 to 16 s and held other requests up to about 2 s; 1,000 rows took about 1 s, and peak API memory stayed near 420 MB of 768 MB. Repeat the measurement on any new host.

Every file is parsed in a new process, which takes only types from `@wisp/contracts`: loading the package there added about 100 ms and 27 MB per file.

## Testing

The specs in `test/e2e/file-import/`, one per flow, cover the routes with the model mocked (`provider-testing.md`). "Which account" is tested on its module (`test/e2e/file-import/statement-placement.e2e.spec.ts`), uploads for journeys. Fixtures are synthetic; real exports never enter the repository.
