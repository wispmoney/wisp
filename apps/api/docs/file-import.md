# Statement file import

How `src/app/modules/file-import/` brings a bank's export files into the same tables bank sync writes. The banking rules imported and synced rows share are in `banking-invariants.md`.

## Switches

`FILE_IMPORT_ENABLED` turns the `/bank-imports` routes on; `FILE_IMPORT_MAPPER_ENABLED` lets one model call work out the columns of a table in no known layout. Known formats never call a model. With the mapper off, failing or out of credit, an unknown table is refused as not supported yet.

## Upload and parsing

- Limits are in `src/app/modules/file-import/parsers/parse-limits.ts` (its spec pins the web's copy equal). The route counts the body as it streams, whatever `Content-Length` says. Files are held in memory only and never stored, so only a few uploads per API process are read and imported at once; later ones wait before their body is read, then get `import_busy`.
- Files are parsed in a short-lived child process (`src/app/modules/file-import/runner/`): 256 MB, 10 seconds, no database or network handle, and it loads only the parsers and `src/app/modules/file-import/parsers/parse-limits.ts`. The parent validates the child's whole answer before using it.
- Parsers decide the format from the content, never the name. A statement stating both balances must reconcile (opening plus its booked entries equals closing), or it is `parse_failed`.
- Each account's statements per format are joined in sequence-number then date order, as if dropped in turn (`src/app/modules/file-import/statement-chain.ts`). One that opens at the previous closing balance is taken whole; otherwise its rows the matching ladder pairs with earlier statements' rows of the same day count as already present. A statement that neither follows on nor repeats a row is a gap: imported, with its days and amount in `statementGaps`; on a synced account only days outside sync coverage count, which may split it in two.

## Which account

A statement goes to the account the request names (`bankAccountId`, or the `accountChoices` entry `<bank>:<currency>` of a file that names no account), else the synced account with the file's IBAN and currency (or the one whose IBAN holds the statement's bank code and account number), else an "Imported files" account (connection `provider = 'file'`), created when needed. A file that names no account goes by bank (any spelling) and currency (to an active account when one fits); it, and a statement found by its bank code and account number, must look like that account before anything is written (`isTargetConfirmed`): in the format with the most rows within the first and last day the account stores, once enough fall there, the plain ladder (the reference fallback for a bank code and account number) must match at least half of them, else the drop is refused with `target_account_unconfirmed`. Two fitting synced accounts refuse it with `ambiguous_target_account`. A statement read by a user's saved layout whose IBAN found an account, synced or imported, is checked the same way (the model chose where that IBAN came from) and asked about under the layout's bank. A statement of a built-in reader or layout goes by its IBAN unchecked. The answer `new` goes to the imported-files account of that bank and currency, created when missing, so a later drop of that bank's files finds it again; once it exists it is a candidate and the question says `new` creates nothing (`newAccount: false`). An answered statement is not checked again.

## Matching

The ladder (`src/app/modules/banking/bank-transaction-matcher.ts`): bank reference within 3 days; amount, value date and balance after; the same day; the only candidate within 3 days. A reference counts only when it is no placeholder (`NONREF`, `NOTPROVIDED` and the like) and no other row of its own source among the rows compared carries it (the drop's rows of that account and format, or the stored rows within 3 days of them, per import and for sync); banks write transaction-type codes, card schemes and daily counters there. The 3 days hold off a monthly or weekly payment's reused reference. The date steps never pair rows with two differing references; a row whose only nearby candidate has another reference is doubtful. The exception, decided per account and format of a drop, is a statement numbered in another scheme than sync's (`matchWithReferenceFallback`). A file row with a reference is probed when a synced row (no `importId`) of the same amount and currency at most 3 days away has one too. When enough were probed and none of the file's references is one sync stored, sync's references are set aside, the ladder takes only unique candidates, and each same-day look-alike group as large on both sides pairs, most similar counterparty and description first (`pairLookAlikeGroups`). A group of unequal size stays doubtful, and one shared reference keeps every reference. Rows an import stored keep theirs (`sameNumbering`), so a file row still conflicts with an earlier statement's row. This runs only on a synced account the statement names (its IBAN, or a bank code and account number that IBAN holds) or the user chose (`bankAccountId` or an `accountChoices` answer). On an imported-files account a built-in reader's IBAN found, it runs between statement numberings after fewer probed rows: each imported row records its statement's (`statementNumbering`), and only rows of another recorded numbering lose their references there. Otherwise the plain ladder holds another account's statement rather than taking it as present. What the ladder cannot decide becomes a doubtful row. Later rows of another import on its account, day, amount and currency join its candidates. Candidates keep their stored (microsecond `createdAt`) order.

## Final days and writing

- On a day bank sync is final for (`finalSyncDays`), a row the ladder did not match, new or doubtful, is a payment sync never sent: it is neither added nor asked about (`src/app/modules/file-import/never-sent-rows.ts`). It is kept on the import as a `not_in_bank` row, counted in `rowsNotInBank` and listed under `GET /bank-imports/:importId/never-sent-rows`, where the user adds rows one by one or a group at a time (all or none per request).
- New rows get `importId` and are written through `addFileRows` (account-history writer), once per account, and take their group's next free occurrence. The import record, its rows and its doubtful and never-sent rows share one all-or-nothing transaction, under its synced connections' leases or the imported-files connection's lock. A bank-less file account keeps the drop's strongest bank (name over BIC) while it has rows; conflicting non-IBAN ids are refused. After the commit the derived-data refresh runs over all history (`banking-invariants.md`).

**Preview** (`POST /bank-imports/preview`) runs the upload's checks, limits, refusals and account choice (`planDrop`), writing nothing but a refusal's layout miss. It lists the accounts the summary would: found, or `id` null for one to create, each with its days and the rows the import would add to it if it held none yet (`rowsAddedToEmpty`): the import's own ladder (`matchOnAccount`) over the rows earlier parts added, held as stored, so a payment two parts state counts once and a doubtful row not at all.

`bank_import_doubtful_rows.kind` tells a question (`doubtful`) from a row the bank never sent: one the import left out (`not_in_bank`) or one a later sync removed from a final day (`removed_by_sync`). Both are listed and added through the never-sent endpoints; an added row is resolved `new` with the row it became. Log lines count never-sent and removed rows, never their content.

Undo (`DELETE /bank-imports/:id`) deletes the rows that import inserted (never-sent rows the user added among them) and its open doubtful and never-sent rows, removed ones included, and nothing else; rows a later sync took over stay.

## Imported rows and later syncs

- **Takeover.** On an account holding imported rows, booked sync rows that would be inserted first run the ladder against them, the roles swapped (the imports' references set aside when sync's never equal them). Two indistinguishable rows of one day may swap; nothing is added or lost. A booked row continuing a stored pending row is checked the same way, and its imported look-alike is never merged into it. Only on a day outside coverage does an imported look-alike left unmatched get a question on its import (`bank_import_doubtful_rows.importedTransactionId`, the synced rows as candidates; Check in the web): the same payment deletes the imported row after its manual category and own-transfer override move to the synced row where that has none; different payments keep both. Inside coverage nothing is asked: the day becomes final and the sweep settles it; questions already open there stay until answered or swept. A question goes when sync takes its row over, and with the row on undo.
- **Sweep** (`sweepImportedRows`). A removed row's snapshot stays on its import (`kind = 'removed_by_sync'`, its manual category and own-transfer override in `ownerEdits`), counted in `bank_imports.rowsRemovedBySync` instead of `rowsAdded` and added back with those edits, which also move to the closest synced look-alike that has none of its own (`pickCarryTargets`: same amount and currency within the match window, best pair first, one per removed row, never a row this write took over); recurring hides follow it there or drop the id. Its open questions go; answered ones stop pointing at it. Its former own-transfer counterparts and the override targets join the own-transfer recompute; exchanges are recomputed too. Never removed: rows this write took over (also one the upsert skipped), and any row a resolution `new` points at through `resolvedTransactionId`: a never-sent row added or added back, a doubtful row answered `new`, an imported row kept as a payment of its own.

## Formats

The formats read, what each reader takes from the text, and the built-in bank CSV layouts: `file-import-formats.md`.

Real exports of the verified banks are checked by a local corpus check outside CI: `real-file-corpus.md`.

## Balances

An imported-files account's balance is an anchor plus the rows booked after the anchor's day (`src/app/modules/banking/services/file-account-balance.service.ts`), recomputed in the transaction of every import, undo, row added as new and balance entered. The anchor is the newer of the newest of the last 30 booking days with stated balances whose rows close the day unambiguously (`findFileAnchor`) and the newest statement closing balance a live import recorded (`bank_imports.closingBalances`, dated no earlier than the statement's last booking day), the rows' on a tie, else the balance the user entered (`statedBalanceAmount`, dated their today), else none. `balanceUpdatedAt` is midnight UTC of the later of that day and the newest booking day, from which the balance trend derives its history. Removing a synced connection recomputes accounts its imports anchored or it keeps. No balance history rows and no computed per-row balances are stored. An imported row without a booking date takes its value date, else its transaction date, with `bookingDateFilled`.

## The column mapper

For a table no reader claims (`layout_unknown`, or `layout_not_recognized` for a known header that does not validate), `POST /bank-imports/layout-proposals` with the one file makes one Anthropic API call (`src/app/modules/file-import/mapper/layout-mapper.ts`) with no tools and a fixed answer schema. `src/app/modules/file-import/parsers/table-mask.ts` decides everything the model may learn. Before any call, a table with lines above or below it that look like rows (two or more cells like values, as rows wider than the rest are, or a last row cut short) is refused with `layout_not_mappable`: a layout skipping those lines would drop them from every later file. So is a header too long for a saved layout, or a model input over `MAX_MAPPER_INPUT_BYTES` (32 KB). The answer is offered only once it validates and reads the whole file. Saving it for that user needs the bank and the currency, unless the sample showed its ISO code or a one-currency symbol like `€`.

What the model is sent: the header, masked like rows unless it names a date over a date column (a holder's details line above a headerless table can pass for a header), cells with any numeral (`²`, `Ⅻ`) always; three rows and the lines around the table with every letter and numeral masked; per column, the distinct masked shapes over the whole file and whether every row holds the same value. Sent as written besides the header: ISO currency codes and direction or status words (`PLAIN_WORDS` in `src/app/modules/file-import/parsers/table-mask.ts`). No other row value is: in a short export a repeated name looks like a direction column. Masking that costs no accuracy stays; showing more needs a measured gain on synthetic exports. AI features send what they need to work well, nothing more.

A saved layout never skips lines above or below the table that look like rows either: one that would is passed over, and when no other layout reads the file it is refused with `layout_not_mappable`.

A saved layout without header or account can read another bank's export of its shape, so a drop without `bankAccountId` or `accountChoices` asks which account (its bank's fitting ones first), with each file's first rows as read.

Proposals and saved layouts are limited per user. Proposals store the header and column shapes, never row content. Learned layouts are never shared between users; a layout worth sharing is added to `src/app/modules/file-import/parsers/csv-layouts.ts` by a change like any other.

## Picked bank, misses and bank requests

- **Picked bank.** An upload or layout proposal may send `bankId` (a `BANK_LIST` id or `other`), which the import, the proposal and its confirmed layout keep.
- **Misses.** When the pick is a verified bank and no reader its entry names (`layouts`, `formats`) read the file, `bank_import_layout_misses` keeps the bank, the time and which path read or refused the file. Reader misses are written with the import, so a resent drop counts once; upload-limit refusals reach no reader. Never anything of the file.
- **"Tell us your bank"** (`POST /bank-imports/bank-requests`) keeps a plain-text bank name, country and file types in `bank_requests`, rate-limited per user. The name is data, never instructions.
- **Adding a bank.** At most once a day `BankCoverageDigestService` emails `OPERATOR_ALERT_EMAIL` the banks requests or saved layouts name that no digest listed, plus verified banks' misses since the last digest; Redis keeps both. A built-in layout needs one such request or layout and a real export showing the columns: a public sample, or that layout's settings and headers, never rows. A headerless export needs two independent files.

## Refusals

Every refusal is a typed code (`src/app/modules/file-import/bank-import-refusal.exception.ts`, mirrored in `@wisp/contracts`) and the web has copy for each (`apps/web/src/features/file-import/utils/refusal-copy.ts`). The parse child can only reach the codes in `PARSE_REFUSAL_CODES`.

## Measured (staging, one CPU each for API and database, synthetic data)

| Rows in one drop | Import time | Longest wait for other requests |
| ---------------- | ----------- | ------------------------------- |
| 300              | 0.8 s       | 0.4 s                           |
| 1,000            | 1.3 s       | 0.5 s                           |
| 5,000            | 3.9 s       | 0.6 s                           |
| 20,000           | 13 to 16 s  | 1.7 to 2.2 s                    |

Peak API memory stayed near 420 MB of 768 MB. The import runs inside the upload request: an immediate result, no job state or stored uploads, at the cost of the wait above and two imports at a time. Repeat the measurement on any new host.

## Testing

`test/e2e/file-import/bank-import.e2e.spec.ts` and `test/e2e/file-import/bank-import-preview.e2e.spec.ts` cover the routes with the model mocked (`provider-testing.md`). Fixtures are synthetic; real exports never enter the repository.
