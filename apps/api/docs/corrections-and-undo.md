# Corrections and undo

Constraints behind `src/app/modules/banking/corrections/` and the undo of a join (`src/app/modules/banking/join-undo/`). How a correction reaches other rows is in `docs/derived-data-writes.md`; what each kind records and when a row is skipped is in `src/app/modules/banking/corrections/correction-records.ts` and `src/app/modules/banking/corrections/correction-undo.service.ts`.

## Locks

- Every correction, undo and owner edit of rows (note, tags, leaving out, own transfer, a tag merge or delete, a "same" answer or a join that moves an imported row's edits) locks the owner's account row before any transaction row, so they run one after another. A follow-up is planned under that lock: planned earlier, two overlapping saves would each miss the other's choice.
- The lock is `FOR NO KEY UPDATE`: an import or a join storing records that reference the account holds a key share lock, which `FOR UPDATE` would wait for.
- A tag merge locks the rows carrying the merged tag before both tags, the order a row's tag write takes them, then locks those rows again to hold any an import tagged while it waited. It also changes the tag in the edits saved with imported rows a sync removed (`replaceSavedTag`), so a row added back gets the kept one.
- Undo takes the sync leases of the rows' banks, as a bulk category does, and answers 409 when a sync holds one too long. Undo checks the banks again once it has locked the rows: a retry may have recorded rows at another bank, or an account join moved one there, while it waited. It then starts again with that bank's lease too. The lock order stays leases, owner account row, transaction rows. The other corrections take none, so they don't wait for a running sync.

## A correction sent again

After a lost connection the client can't tell a save that failed from one that landed or still will. So it gives each save an id (`saveId`) and sends the same id with every retry (`src/app/modules/banking/corrections/correction-save.service.ts`).

- The id is stored on the correction's own record, with a hash of the request, in the write that changes the rows. No other answer to "did it land?" is safe: rows alone can't tell a retry from a new save, and a retry treated as new replaces the first undo, or counts the rows that already followed as left as they are.
- The id is looked up again under the owner's lock, so of two copies sent at once the second finds the first. A bulk correction also looks before it chooses its rows, since a filter such as Uncategorized no longer matches what the first try changed, and once more when choosing answers 404, since the first try may have just committed.
- A repeat reads the rows as they are and writes nothing, even when the owner changed them since. `updated` can be higher than in the first answer once a failed follow-up was retried.
- A save that changed nothing is stored too, as already undone with nothing restored. It replaces no other correction, and a retry of it can't undo what the owner did in between.
- The id is unique per account and looked up only within it, so another account's id behaves as one never used.
- In the web app an id belongs to one attempt (`useCorrectionAttempt` in `apps/web/src/features/banking/api/use-correction-attempt.ts`). While it is unconfirmed the screen keeps it as sent, and trying again sends exactly that. A bulk change is sent again by itself when a dropped connection returns, and until it is answered the picked rows and the choice can't change, whatever a refetched list shows. An answer, cancelling the selection or leaving the screen ends the attempt. The same change made later is a new save. Reusing an id because two changes look alike would replay an old result over edits made since.
- The id is forgotten with the record, a day after the undo hour. A retry after that is a new save.

## Edits after a correction

What can be undone is a category with the rows that followed it, and a tag or leaving out set on picked rows (`CorrectionUndoService`): only the owner's newest, for an hour. A category goes back with where it came from, except on a row whose category, own-transfer or exchange recognition changed since by other means: that row is skipped. Undoing a tag or leaving out doesn't look at those. Every undo skips a deleted row.

Undo always goes through the API. A client never writes the old category back, because that would count as the person's own choice.

Undo leaves alone a row the owner edited since, in any field, even back to the value the correction set, which the row alone can't show. So every owner write takes each row it changed out of the recorded correction in the same transaction, including rows a recompute changed with it (unmarking one leg of an own transfer changes the other), and a new one must do the same. Every category picked by hand is a correction itself and replaces the one before. Changes from the bank don't count: a row whose description a sync changed is still put back.

Edits that move from an imported row to the bank's copy (a "same" answer, a join, a sync removing a row it never sent) count as edits of the copy, whoever moves them, even when the copy had them already: undoing its earlier change would otherwise take away what the owner also put on the row that is gone. A sync moves them without the owner's lock, which it would take after its connection, against the lock order: an undo waits for its lease, and it locks every receiving row before it takes any out of the correction, or it and a correction saved meanwhile could wait for each other. That holds within one bank account; across a sync's accounts the retry in `docs/bank-connections.md`, "Connection removal and sync coordination", covers it.

## Retried follow-ups

- Each failed follow-up gets its own job with no fixed job id: a shared id could drop a newer correction behind a running or exhausted job.
- A save whose follow-up failed returns an undo reference even when it changed nothing itself, so the retry has a correction to add its rows to.
- The retry carries the correction's reference and changes nothing once that correction is undone, or once its record is gone, a day after its hour. Past its hour it still applies what the owner confirmed, without recording it; a row that newer choices would now give another category is left as it is. Once replaced, it changes nothing while the owner's newest correction is within its hour and still holds a recorded category row of the same merchant: its result would rest on a choice that undo takes back. A newer correction whose rows of that merchant later edits took out no longer stops it.

## Late model answers

- A worker's claim is known by the row's `categoryUpdatedAt`, which renewing moves on. After an undo returns a row to waiting and another worker claims it, hash and status match the first worker's claim too; only the claim time refuses its answer.
- Rows returned to waiting are enqueued under a job id of the undo's own. The id of an identical batch can belong to a job that is still running and whose answer will be refused.

## Retention

A replaced or undone correction keeps only its owner, counts, times and save id; one past its hour keeps its payload until the hourly cleanup clears it. Each is kept for a day after its hour, so its reference is answered with the reason instead of 404.

## Undoing a join

`POST /bank-connections/join/undo/:undoId` undoes a join; the web app offers it in the joined account's details. A join is undone whole or not at all, within the hour, and the pair is then kept apart. About four syncs a day sweep the moved rows off days the bank is final for, so a later or partial undo would need its own rule for every case in between.

- A join copies, before it writes, every row it may change as JSON: the imported account, the transactions of both accounts with their tags, both accounts' import records and kept rows, the pairs kept apart that go with the imported account, the hidden and cancelled recurring series and the correction rows of both accounts. Once the join has written, the copy keeps only the transactions it changed and the correction rows it took out. Undo writes the copy back by id, so a column added later comes back without a change here. Correction rows come back unless their correction was undone or replaced since.
- "Changed since" is the joined account's transactions as a sync, an import or the owner set them: which rows it holds, their bank data, and the owner's category, note, tags, leaving out and own-transfer choice. The join stores their fingerprint, together with the import records and kept rows it copied, and undo compares it under the same locks. An import record can hold several accounts, so another join from the same statement changes it too: joins from one statement are undone newest first. Columns Wisp derives (converted amounts, merchant keys, own-transfer and exchange recognition, the model's category) change after any write, so they don't count; the copy puts them back and the refresh after the undo decides them again.
- A join also adds the imported account's `removedBankPeriods` to the bank's account (`totals-and-reports.md`, "What a removed bank leaves"). Undo takes exactly those off again, each once: an equal period the bank's account had stays.
- Join and undo both lock the owner's account row before any transaction row, as a correction does, so no owner edit lands between the copy and the fingerprint. Undo also takes the bank's sync lease and the imported-files connection, creating that connection when it is gone and filing the account and its imports there.
- Account and connection removals don't check for a join undo: a bank removed since leaves nothing to undo, and undo refuses it as changed.
- The copy goes after its hour with the hourly cleanup of corrections; the record stays a day longer, so its reference is answered with the reason instead of 404.
