# Corrections and undo

Constraints behind `src/app/modules/banking/corrections/`. How a correction reaches other rows is in `docs/derived-data-writes.md`; what each kind records and when a row is skipped is in `src/app/modules/banking/corrections/correction-records.ts` and `src/app/modules/banking/corrections/correction-undo.service.ts`.

## Locks

- Every correction, undo and owner edit of a row (note, tags, leaving out, own transfer, a tag merge or delete) locks the owner's account row before any transaction row, so they run one after another. A follow-up is planned under that lock: planned earlier, two overlapping saves would each miss the other's choice.
- The lock is `FOR NO KEY UPDATE`: a sync inserting rows that reference the account holds a key share lock, which `FOR UPDATE` would wait for.
- Undo takes the sync leases of the rows' banks, as a bulk category does, and answers 409 when a sync holds one too long. A retry can add rows at another bank while undo waits for the owner's lock; undo then starts again with that bank's lease too. The other corrections take none, so they don't wait for a running sync.

## Edits after a correction

Undo leaves alone a row the owner edited since, in any field, even back to the value the correction set, which the row alone can't show. So every owner write that changes a row takes it out of the recorded correction in the same transaction, and a new one must do the same. Every category picked by hand is a correction itself and replaces the one before. Changes from the bank don't count: a row whose description a sync changed is still put back.

## Retried follow-ups

- A save whose follow-up failed returns an undo reference even when it changed nothing itself, so the retry has a correction to add its rows to.
- The retry carries the correction's reference and changes nothing once that correction is undone, past its hour or deleted by cleanup. A retry on a replaced correction changes nothing while a newer correction of the same merchant can still be undone, which it can while it holds recorded rows: the retry's own correction is older and still within its hour. Its result would rest on a choice that undo takes back.

## Late model answers

- A worker's claim is known by the row's `categoryUpdatedAt`, which renewing moves on. After an undo returns a row to waiting and another worker claims it, hash and status match the first worker's claim too; only the claim time refuses its answer.
- Rows returned to waiting are enqueued under a job id of the undo's own. The id of an identical batch can belong to a job that is still running and whose answer will be refused.

## Retention

A replaced or undone correction keeps only its owner, counts and times; one past its hour keeps its payload until the hourly cleanup clears it. Each is kept for a day after its hour, so its reference is answered with the reason instead of 404.
