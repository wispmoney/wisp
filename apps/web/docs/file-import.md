# File import screens

The statement file import's screens, in the Add data sheet. The design rules they follow are in `DESIGN.md` (Alerts); the API behind them is `apps/api/docs/file-import.md`.

Statement file import runs in the Add data sheet, on any signed-in page, and only while the
deployment has it on: the import list answering is the switch, and until it does the app shows
nothing of it (Add data then opens Connect a bank alone). Add data opens the sheet on its ways in,
**Import a statement file** and **Connect a bank**; the first step of each goes back to them.
Accounts' **Import a file**, its empty page and an account page's **Import a newer file** open the
sheet at the import's first step. No copy calls import a fallback or assumes a bank is connected.

- **Bank picker.** Import a file starts at "Which bank is the file from?", built from Connect a
  bank's picker parts. The country is the browser's region when listed, else the country of the
  account's time zone when listed, else the first by name, and it stays while the sheet closes and
  opens. The list holds that country's banks from the shared bank list (`BANK_LIST` in
  `@wisp/contracts`), then the banks that serve several countries from one app, then Another bank.
  A search matches names and countries across every country and always keeps Another bank. Whether
  a bank is verified shows nowhere in the list. Each row leads with the logo Connect a bank shows
  for the connectable bank of the same name (ignoring case, spacing and a note in brackets) in the
  bank's country, or its `logoCountry` for a bank of several countries. The file choice shows the
  bank's export steps, with **Change** back to the picker while no files are kept; for an
  unverified bank one muted line says no file of it has been seen yet and that its columns may need
  checking once. The picked bank's id goes as `bankId` with the upload and with working out the
  columns. A page drop skips the picker and sends no bank.
- **Tell us your bank.** A file Wisp cannot read (its columns could not be worked out, the owner
  said the worked-out ones were not right, or this deployment cannot work them out) offers **Tell
  us your bank**. Its step asks for the bank name, the country and the files the bank lets you
  download, and Send stays disabled until all three are given. It posts JSON to
  `POST /bank-imports/bank-requests` with no file, and the form says the file isn't sent and no
  reply comes.
- **Drop area.** Touch screens and phone-width windows (`useIsMobile`) get no drop area: an `Alert` says
  banking apps usually can't export a statement but the bank's website can, then **Choose the
  file**. The picker accepts any extension, since banks name their exports oddly. Files dragged
  over any signed-in page show a full-column overlay while the sheet is closed and no import runs;
  a drop opens the sheet and reads the files at once. It is the only drop target outside the sheet.
- **Check before you import.** Every drop is read first (`POST /bank-imports/preview`) and imported
  only from this step: one block per account it goes to, in the summary's order, with a name
  field, a `New` or `Matched` badge and the account's details. A name changed there is saved as the
  account's own name once the import is in (the same write as Rename on Accounts: left empty or
  typed as the account's own name, it goes back to that name; unchanged, nothing is saved), and a
  failed save says so in a toast. An import refused as busy or failed for a lost connection stays
  on this step with the names typed and its `Alert` (none when the shared toast already said so);
  Add data reopens it there, and so does Check on the failure's toast. The account question's
  **Continue**, a page drop and Looks right after working out the columns all come back here.
- **First run.** While the empty Home shows, Add data opens the same steps in a centred dialog
  (a bottom sheet on phones). The dialog closes on the filled Home once the account list has the
  new accounts, and the summary arrives as the toast.
- **One sheet.** Every step of the import, from choosing files to the undo confirmation, is a step
  of the Add data sheet, with a footer that stays in reach. It closes by itself only after a first
  run's import. Closing it does not cancel an upload; the outcome then arrives as a toast, and Add
  data reopens at a running import or a refusal that kept its files. Focus returns to whatever
  opened it.
- **Refusals.** A drop is all or nothing, so a refusal is a `destructive` `Alert` whose
  description ends with "Nothing was imported." and names the refused file when the drop held
  several. An offer to work out a file's columns is a `default` Alert, and every answer from
  working them out is shown the same way; the footer carries the action. A choice over a drop's
  limits (shared from `@wisp/contracts`, read in `src/features/file-import/utils/refusal-copy.ts`)
  is refused the same way before anything is uploaded.
- **Summary.** Counts, the period and the accounts it went to; a drop that added nothing shows an
  all-done state instead. Skipped days get a `warning` Alert listing each gap's days and missing
  amount; a gap split by sync coverage shows its whole amount on both lines. Rows on days bank sync
  is final for that the bank never sent sit under the counts as one fold ("Not added: 4 rows your
  bank never sent"), never in the attention tone and never counted as a look: nothing waits for the
  user. Opened, it lists them grouped by counterparty (else description), largest group first, with
  **Add** per row and **Add N** per group; nothing adds every row at once. Rows of the import a
  later sync removed get a second fold ("Removed: …") offering **Add back**. Only the summary shows
  removed rows; the list of imports does not. An undone import opens with an Alert saying when and
  what the undo removed, its counts in the past tense.
- **Account question.** Native radio rows, so arrow keys move between them; nothing is
  preselected, and Import stays disabled until every question has an answer.
- **Rows to check.** Each file row and the stored rows it could be form one block: one radio
  choice between those rows and "It's a new transaction", nothing preselected; each stored row says
  how its day sits against the file row's ("2 days later"). Choices change freely until Save, which
  sends only the rows with one. A saved answer is final and collapses its block; a failed one stays
  open with its choice and an error line, or, when the shared toast already reported the failure,
  with its choice alone. A long list shows 50 rows, then **Show 50 more**, which focuses the first
  row it adds. When every row is on a synced account, a line says they are almost always in Wisp
  already and leaving them open loses nothing.
- **Imports list.** On Accounts' Imports tab, and on an account page for the imports that wrote to
  it: newest first, with Undo named with its date, after Review while rows are still to check. An
  undone import stays listed, muted, without the buttons. Undo confirms with the destructive
  variant and says what goes and what stays.
- **Column preview.** The bank a layout is saved under is a `Select` of the owner's own banks
  (`GET /bank-imports/layout-proposals/:proposalId/banks`), then **Other** with a "Bank name"
  input. Once Looks right is pressed the list is not read again; a failed load is a section
  `LoadErrorState` and no toast (`quiet`), and Looks right stays disabled until it loads. Wisp's
  guess starts picked when it names a listed bank (ignoring case and spacing), else Other with the
  guess typed in; with no guess nothing is picked and Looks right stays disabled. A name the API
  refuses says why under the control.
- **Imported files.** An imported-files account has "imported files" as its source, and its
  freshness line runs up to its newest import's last day. It never shows consent, sync or
  reconnecting; its page offers Import a newer file, and Remove account in its Settings card.
