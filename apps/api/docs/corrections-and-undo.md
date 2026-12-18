# Corrections and undo

Constraints behind `src/app/modules/banking/corrections/`. How a correction reaches other rows is in `docs/derived-data-writes.md`; what each kind records and when a row is skipped is in `src/app/modules/banking/corrections/correction-records.ts` and `src/app/modules/banking/corrections/correction-undo.service.ts`.

## Locks

- Every correction, undo and owner edit of rows (note, tags, leaving out, own transfer, a tag merge or delete) locks the owner's account row before any transaction row, so they run one after another. A follow-up is planned under that lock: planned earlier, two overlapping saves would each miss the other's choice.
- The lock is `FOR NO KEY UPDATE`: a sync inserting rows that reference the account holds a key share lock, which `FOR UPDATE` would wait for.
- A tag merge locks the rows carrying the merged tag before both tags, the order a row's tag write takes them, then locks those rows again to hold any an import tagged while it waited.
- Undo takes the sync leases of the rows' banks, as a bulk category does, and answers 409 when a sync holds one too long. Undo checks the banks again once it has locked the rows: a retry may have recorded rows at another bank, or an account join moved one there, while it waited. It then starts again with that bank's lease too. The lock order stays leases, owner account row, transaction rows. The other corrections take none, so they don't wait for a running sync.

## Edits after a correction

Undo leaves alone a row the owner edited since, in any field, even back to the value the correction set, which the row alone can't show. So every owner write takes each row it changed out of the recorded correction in the same transaction, including rows a recompute changed with it (unmarking one leg of an own transfer changes the other), and a new one must do the same. Every category picked by hand is a correction itself and replaces the one before. Changes from the bank don't count: a row whose description a sync changed is still put back.

## Retried follow-ups

- Each failed follow-up gets its own job with no fixed job id: a shared id could drop a newer correction behind a running or exhausted job.
- A save whose follow-up failed returns an undo reference even when it changed nothing itself, so the retry has a correction to add its rows to.
- The retry carries the correction's reference and changes nothing once that correction is undone, or once its record is gone, a day after its hour. Past its hour it still applies what the owner confirmed, without recording it. Once replaced, it changes nothing while the owner's newest correction is within its hour and still holds a recorded category row of the same merchant: its result would rest on a choice that undo takes back. A newer correction whose rows of that merchant later edits took out no longer stops it.

## Late model answers

- A worker's claim is known by the row's `categoryUpdatedAt`, which renewing moves on. After an undo returns a row to waiting and another worker claims it, hash and status match the first worker's claim too; only the claim time refuses its answer.
- Rows returned to waiting are enqueued under a job id of the undo's own. The id of an identical batch can belong to a job that is still running and whose answer will be refused.

## Retention

A replaced or undone correction keeps only its owner, counts and times; one past its hour keeps its payload until the hourly cleanup clears it. Each is kept for a day after its hour, so its reference is answered with the reason instead of 404.
