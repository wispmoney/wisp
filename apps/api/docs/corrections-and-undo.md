# Corrections and undo

Rules for code in `src/app/modules/banking/corrections/` and for anything that changes what a correction writes. How a correction reaches other rows is in `docs/derived-data-writes.md`.

## What is recorded

- A category (single or bulk), a bulk tag and a bulk leave-out record the rows they really changed, in the transaction that changes them. A category also records each row's category fields from before.
- Single tag edits, notes and the single leave-out switch are not recorded, so the correction before them can still be undone.
- Every correction and undo locks the owner's account row before any transaction row. An owner's corrections therefore run one after another, and recording one replaces the one before. The lock is `FOR NO KEY UPDATE`: a sync inserting rows that reference the account holds a key share lock, which `FOR UPDATE` would wait for.
- A follow-up retried from the queue adds its rows to the correction it belongs to, and changes nothing once that is undone.

## What undo restores

- Only a row still as the correction left it. A row recognized since as an own transfer or an exchange, one whose tag or flag has changed, and a deleted one are skipped and counted.
- The model's answer to a row the correction sent back to it is part of the correction, so undo replaces it.
- A row that was `PROCESSING` returns to `PENDING`, and so does one whose categorization input a sync changed since, with the new input's hash.

## Late model answers

- A worker's claim is known by the row's `categoryUpdatedAt`, which renewing moves on. After an undo returns a row to waiting and another worker claims it, hash and status match the first worker's claim too; only the claim time refuses its answer.
- Rows returned to waiting are enqueued under a job id of the undo's own. The id of an identical batch can belong to a job that is still running and whose answer will be refused.

## Sync leases

Undo takes the leases of the rows' banks, as a bulk category does, and answers 409 when a sync holds one too long. The other corrections take none, so they don't wait for a running sync.
