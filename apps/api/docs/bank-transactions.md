# Bank transactions

Rules for `src/app/modules/banking/transactions/`: how a payment is recognized when it arrives again, and how its row is written and normalized. The locks of a write are in `docs/bank-connections.md`, "Connection removal and sync coordination"; which rows a total counts is in `docs/totals-and-reports.md`.

## Transaction identity

- Rows are unique on `(bankAccountId, stableIdentityKey)`. The key comes from `src/app/modules/banking/transactions/bank-transaction-identity.ts`: a core group (dates, amount, currency, direction) plus an occurrence number; descriptions, counterparty and references only disambiguate occurrences inside a group. The group hash uses the stored values as they are, so changing its normalization changes every stored key.
- Inside a group, a new row first takes the stored row with the same details; equal numbers of leftovers are provider edits and pair up, never booked with pending (`src/app/modules/banking/transactions/bank-transaction-identity.spec.ts`). Unequal leftovers get new occurrences.
- Provider transaction ids and entry references are hints, scoped to their account, never globally unique.
- A row keeps its key when it moves to another group, so a group's occurrence keys can be held by rows of other groups. Before allocating, look up the keys themselves (`findOccupiedTransactionIdentityKeys`: each incoming group's occurrences from 1 until there are as many free ones as incoming rows), never just the stored rows of the group, or an upsert can overwrite a different payment.
- Sync and file import fill a missing booking date, sync a value date too, and flag it (`bookingDateFilled`, `valueDateFilled`). Transaction replies answer null; exports keep it for file import. A booked row continues a stored pending row across groups when it is the only candidate either way with the same transaction date, amount, direction, entry reference and details, and every date sent for the pending row is unchanged. Merge no other amount/date look-alikes; repeated payments must survive.
- Pending rows are temporary. After a complete transactions fetch, `removeUnreturnedPendingTransactions` deletes the account's `PDNG` rows within the fetched window that the fetch did not return: a released hold, or a payment booked as another row, for example at a changed amount. A fetch that failed a page or dropped unreadable rows removes nothing. Deleting needs no other cleanup: recurring payments never use pending rows, a leg's counterpart reference is set to null and decided again by the recompute after the sync, and categorization claims skip missing rows. User edits on a removed pending row go with it.
- Takeovers of imported rows by sync (`docs/file-import.md`, "Imported rows and later syncs"), joins and a statement's look-alike groups on an account its own IBAN confirmed are the only places amount/date look-alikes merge.
- Date hydration depends on PostgreSQL `DateStyle`: use `to_char(date, 'YYYY-MM-DD')` in migrations and trust the stored group key during reconciliation.

## Writing bank rows

- `createdAt` keeps the order the bank or file lists a day's rows, newest first. Rows carry no time of day and every row of one database transaction shares `now()`, so each row is stamped a microsecond before the one listed above it, counting on across the writes of one transaction; updates never set it. Writers stamp inside a transaction, or each chunk of a large import starts from its own `now()`.
- A pending row starts on its earliest date, and the account's next fetch starts no later than its oldest pending row's start. A pending row without any date counts as inside a complete fetch's window.
- Owner-edit snapshots (`OwnerEdits`) stored on imports may lack `leftOutOfTotals`, `note` and `tagIds`.
- For conflict upserts, inspect the generated SQL and run it against real PostgreSQL; qualify target-table columns in `ON CONFLICT ... WHERE`, or they become ambiguous with `EXCLUDED`.

## Imported-row records

- Banking keeps file import's records (import records, doubtful and never-sent rows) true through `ImportedRowRecords` (`src/app/modules/banking/transactions/imported-row-records.ts`), which file import implements and registers, so banking does not depend on the file-import module. Every call runs in the caller's transaction.
- A statement closing balance is the signed amount at the end of its day. An import's coverage of an account is the newest booking day it gave the account, plus the gaps between two of its statements whose balances do not follow on, from the earlier statement's closing day to the later one's opening day.

## Provider field normalization

- Normalize currency and debit/credit codes at the authorization/sync persistence boundary.
- The counterparty is the party the direction names: creditor for `DBIT`, debtor for `CRDT` (Enable Banking: the creditor receives the funds, the debtor sends them). Its name and locality come only from that party. If it is missing, store neither name nor location; the other party may be the account holder. Keep only city, region and a valid two-letter country.
- `description` is bank text: the PSU note, else the remittance, else the bank transaction code's description. It never falls back to the counterparty name; display and merchant identity read that field themselves.
