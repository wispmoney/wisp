# Bank connections

Rules for `src/app/modules/banking/connections/`: who owns bank data, who may sync, and how bank accounts are connected, re-authorized, joined and removed. "Connection removal and sync coordination" also holds the locks every write of bank history takes, whichever folder it is in.

## Ownership

- Every read, callback, sync and mutation is user-scoped through `bank_transactions` → `bank_accounts` → `bank_connections."accountId"`. A bank connection is not the ownership boundary: one user can have several connections, and one connection several accounts.
- Derived state is per user. Own-transfer recognition and currency-exchange pairing run one at a time per user (the lock: `docs/derived-data-writes.md`, "Refresh after a write"); categorization history hints only read the same user's rows. Money moving between two different Wisp users stays ordinary spending/income.
- Unauthorized callers get 404, never a lock-conflict signal: do the user-scoped precheck before taking any shared lock.

## Bank-sync capability

- `BANKING_INTEGRATION_ENABLED` says whether this server talks to Enable Banking at all (and needs its credentials); `accounts.bankSyncEnabled` says which accounts may. New accounts take `BANK_SYNC_DEFAULT`; the config refuses a sync default without the integration, and new accounts with neither sync nor file import (`src/app/core/config/config.schema.ts`).
- Without the capability, connecting (`authorize`), the bank list (`aspsps`) and refresh answer 403 `bank_sync_not_enabled`; the callback connects nothing, rechecking under the account row lock, and closes the new consent. Reads, bank logos and removal stay open, so leftover bank accounts remain the owner's to keep or remove. The dispatcher, the automatic sync job, the alert scan and the push re-check skip such accounts.
- `BankSyncCapabilityService.setBankSync` is the only switch. Off ends the account's Enable Banking connections like an ended session (EXPIRED, no next sync, no stored session), closes their consents after commit, removes pending authorization states, and keeps every row. On grants it again; connections stay EXPIRED until the owner reconnects.

## Provider account identity (Enable Banking)

From `src/app/modules/banking/sync/enable-banking.client.ts` `parseAccount()`:

- `uid` → `bank_accounts.providerAccountId` rotates on every authorization; `identification_hash` → `identificationHash` is stable across sessions for the same real account.
- Account upsert/dedup must try `(connection, providerAccountId)` first, then `(connection, identificationHash)`. Deduping by `providerAccountId` across sessions silently creates duplicate accounts.
- Treat `identificationHash` as an opaque fingerprint. Never reverse it into an account number or log it next to IBANs.

## Re-authorization merges into the existing connection

`startAuthorization` always inserts a pending row, so failure and cancel stay per attempt. `persistAuthorizedSession` then writes the new session, consent and accounts onto the user's existing AUTHORIZED/EXPIRED connection for the same provider + ASPSP and drops the pending row. Account upsert by hash rotates `providerAccountId` in place, keeping history.

- The authorization state records `replacesConnectionId`: an exact id must still exist and be eligible, otherwise the callback fails with `state_superseded`; `null` may pick the newest eligible connection under lock.
- Serialize first-time callbacks with the account/ASPSP scope lock before selecting a reusable connection, or two pending rows can each become an authorized connection.
- A session without accounts is refused; the connection being re-authorized keeps its own.
- In tests the newest row may be CANCELLED: never look up "the" connection by `createdAt DESC`; filter by status.
- Do not dedupe accounts globally per user by hash. It forces account re-parenting, and sync's authoritative-account reconciliation would then mark a borrowed account inactive (its `providerAccountId` is not in its own connection's session).

## Connection removal and sync coordination

Provider callbacks, background sync, deletion and Redis authorization state overlap.

- Sync and connection removal share one per-connection Redis lease (`banking:sync:<connection-id>`, `src/app/modules/banking/sync/banking-connection-lock.service.ts`). Removal fails with 409 while sync holds it.
- Account deletion takes no lease. A sync write that locked its connection first commits before the deletion removes it, and reports ownership lost if its run went before it reported; a later one finds its connection gone.
- Bulk corrections (`correctSelection`) take no sync lease: they write only owner edits, which a sync carries onto a row only where it has none, adding tags beside its own.
- Connection removal and account deletion first delete each connection's provider session (`DELETE /sessions/{id}`, which closes the bank consent where the bank supports it), then the rows. Removal does it under the lease, after the same refusals the transaction checks, so a refused removal revokes nothing. Revocation (`src/app/modules/banking/connections/banking-consent-revocation.service.ts`) is best-effort, logging failures by code and status. An unconfirmed session becomes a pending provider delete (`src/app/modules/banking/connections/pending-provider-delete.service.ts`), its reference encrypted, in the transaction that drops it, as no row names it later. One the provider no longer knows counts as deleted. Switching bank sync off and a refused callback record first, then drop confirmed ones; so do account deletion for sessions saved meanwhile and inactive-account cleanup. Rows outlive their account.
- A sweep every minute retries due rows through the provider's adapter, counting each try before calling. The first retry also waits out the first try's time limit. After the last try a row stays, given up, so the operator can revoke it by hand; an operator alert (one a day at most, without the reference) says where. The alert precedes the mark, and a row whose last try lost its outcome is given up too.
- Sync re-reads the owned connection **after** acquiring the lease, or it continues with a stale entity. Every success, failure and status write is fenced by the run identity (`syncStatus = RUNNING` + `syncStartedAt`); a zero-row fenced update means ownership was lost: roll back.
- Database lock order: owner account row, imported-files connection, pending authorization row(s), reusable connection, then children. Account deletion locks the owner's row; the delete's cascade takes the rest in an order Postgres picks. Within a history write (see below), a sync's write locks its connection, by run ownership, before its accounts. Import records are locked before their rows, in id order within one bank account: removing a bank deletes its import records, then clears their rows' import, so a sync locks the import records of its account's imported rows before it takes any over or sweeps them. An import, a change to one (`ExistingImportActionsService`) and connection removal lock the connection before the import record. `account_busy` refuses a file-import write whose accounts or rows a removal, re-authorization, join or join undo moved since its read: its locks are stale.
- A history write (`AccountHistoryWriterService.write`) takes its locks in this order: the sync leases of the synced connections it writes, in id order; then, in the transaction, the reporting-currency lock as its first statement, then the owner's account row and imported-files connection when it asks for them; then whatever the work locks (a sync's own connection, an import record and its connection, or the account row and then transactions for a correction).
- No order covers every transaction row: a sync writes them in the bank's order, account by account, and a cascade or clearing a deleted row's counterpart follows no order, also at the owner's other banks. Two writes can therefore deadlock, and Postgres cancels one. A history write, a connection removal, a recompute, a reporting currency change (chosen or automatic) and an owner's change that spans many rows run in `transactionWithDeadlockRetry` (`src/app/core/database/transaction-with-deadlock-retry.ts`), which runs the whole transaction again, a few times at most. Its callback can run more than once: it returns what it counted or collected instead of adding to variables outside it, and calls no provider and queues no job. Account deletion, the amount conversion pass (which repeats on a schedule), turning AI categorization off and the categorization worker's own updates don't use it.
- Destructive removal of AUTHORIZED/EXPIRED connections requires the exact body `confirmation: "DELETE"` unless it keeps the accounts (`keepAccounts: true`). Pending/cancelled/failed connections with child data are protected separately (409).
- Keeping moves accounts and imports to the imported-files connection: rows, edits and `identificationHash` stay, each account records the connection's `bankIdentity` (`src/app/modules/banking/bank-identity.ts`), the bank's last balance becomes the stated one. Each takes its IBAN's imported-files identity if free. Authorizing again takes them back by hash, else IBAN and currency, never one made from files; its balance time moves from midnight UTC to that day's start in the owner's zone.
- Joining (`src/app/modules/banking/connections/bank-account-join.service.ts`) takes over imported rows as a sync does, one history write per pair, and stores kept-apart pairs after every join. An import record that still holds another imported account's rows stays under the imported-files connection.
- Authorization states expire only by their Redis TTL, so removal and account deletion delete them through their indexes, never by scanning (`src/app/modules/banking/connections/banking-authorization-state.service.ts`, `src/app/modules/account/account-redis-keys.ts`). Deleting a state keeps its consumed marker, so a racing callback is not taken for expiry.
- Delete, then remove Redis authorization state for every invalidated connection after commit. Release the lease in `finally`; a cleanup or logging failure must not turn a committed deletion into a reported failure.
- FKs from `bank_accounts`, `bank_transactions`, `bank_account_balances` and `bank_sync_runs` cascade on delete. Expired consent or an inactive account keeps rows; only explicit DELETE erases them.

## Joining accounts

`src/app/modules/banking/connections/bank-account-join.service.ts`:

- A candidate pairs an imported-files account with an account of a connection holding bank data, in one currency: the same IBAN, or, for an imported account without one, the same bank and, when both accounts have one, the same cash account type. A synced account an open IBAN pair holds is in no bank pair. Pairs the owner kept apart are left out. Hidden accounts are offered too: hiding takes an account out of totals, not out of the owner's history.
- A request is refused before anything is written: 400 for an imported account joined twice or a pair both joined and kept apart, 404 for an account that is not the owner's, 409 for a pair that is not a current candidate. Each pair then joins in its own transaction and is checked again under its locks, as an import, removal or authorization may have changed either account. Kept-apart pairs are stored once every join has; a refused join keeps the earlier joins, stores no pair, and still runs the derived-data refresh for them. A kept-apart pair of a joined account is not stored. The web app ticks the pairs with one IBAN in advance and leaves those found by bank unticked; a pair left unticked is kept apart, so it isn't offered again.
- A join runs the takeover's ladder with the synced account's booked rows in sync's role: a pair keeps the bank's row, which receives the imported row's edits (where it has none of its own) and its place in a hidden or cancelled recurring series, and the imported row goes. The rest move over with identity keys of the synced account. Outside the synced account's sync coverage an unpaired imported look-alike is asked about, as after a sync; inside it the sweep settles it.

## An account's bank

- `accountBank` (`src/app/modules/banking/bank-identity.ts`) names an account's bank, because an imported account's connection is "Imported files". Lint refuses reading the connection's own name (`aspspName`) except in the files `ACCOUNT_BANK_EXCEPTIONS` in `eslint.config.js` lists, each with its reason, such as provider calls. A synced account shows its connection's bank. An imported one shows its bank's name in the spelling stored with it, else the bank its files were filed under when it was made, else Unknown bank, also when all it has is a BIC.
- A bank identity (`bankIdentity`) is a bank's name or a BIC. A name and a BIC never match, but don't contradict each other either (`differentBanks`).
- An imported account without a bank identity takes the strongest one of the next import that gives one, a name before a BIC (`recordBankIdentities` in `src/app/modules/file-import/importing/bank-import.service.ts`). It then keeps it, also once its imports are removed, until the owner sets another bank. The owner's choice counts everywhere the identity is read.
