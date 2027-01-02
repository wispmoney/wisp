# Closed tasks

Rules for `src/app/modules/closed-tasks/`: the tasks an owner closed, kept with their account so that every device agrees.

- The API stores what the owner saw when they closed a task, and when. It never decides whether a task is open or shows again: the web app puts the list of tasks together, and `isTaskClosed` (`apps/web/src/features/banking/utils/closed-tasks.ts`) compares a task with its closing. A second copy of rules such as "this bank no longer syncs" would drift.
- The state is a fixed set of values per kind (`closedTaskSchema` in `packages/contracts`), never free text, a name or an amount. A new kind says there which facts bring it back.
- Closing a task again replaces its state and time, so a task that came back stays closed from then on.
- The import reminder is not a kind: `accounts.importReminderStep` already holds it, also for the question after an import.
- Nor is the note about the main currency, which isn't a task: `accounts.currencyNoteClosedFor` holds it (`docs/reporting-currency.md`).

## Storage

One row per account, kind and subject in `closed_tasks`. `subjectId` is the bank connection, the bank account, or the account itself for a task about neither, because a unique key over the two nullable references would let a task be stored twice. The references exist to delete the row with its bank, bank account or account.
