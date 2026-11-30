# File import screens

The statement file import's screens, in the Add data sheet. The design rules they follow are in `DESIGN.md` (Alerts); the API behind them is `apps/api/docs/file-import.md`.

Statement file import runs in the Add data sheet, on any signed-in page, and only while the
deployment has it on: the import list answering is the switch, and until it does the app shows
nothing of it (Add data then opens Connect a bank alone). Add data opens the sheet on its ways in,
**Import a statement file** and **Connect a bank**; the first step of each goes back to them.
Accounts' **Import a file**, its empty page and an account page's **Import a newer file** open the
sheet at the import's first step. No copy calls import a fallback or assumes a bank is connected.

- **Bank picker.** Import a file starts at "Which bank is the file from?", built from Connect a
  bank's picker parts over the shared bank list (`BANK_LIST` in `@wisp/contracts`). The country
  defaults to the browser's region, then the account's time zone, and stays while the sheet closes
  and opens. A search matches names and countries across every country and always keeps Another
  bank. Whether a bank is verified shows nowhere in the list; once picked, an unverified bank gets
  one muted line saying its columns may need checking once. Logos come from the connectable bank
  of the same name, so a bank of several countries names its `logoCountry`. The picked bank's id
  goes as `bankId` with the upload and with working out the columns. A page drop skips the picker
  and sends no bank.
- **Tell us your bank.** A file Wisp cannot read offers **Tell us your bank**, which posts JSON to
  `POST /bank-imports/bank-requests` with no file; the form says the file isn't sent and no reply
  comes.
- **Drop area.** Touch screens and phone-width windows (`useIsMobile`) get no drop area: an `Alert`
  says banking apps usually can't export a statement but the bank's website can, then **Choose the
  file**. The picker accepts any extension, since banks name their exports oddly. Files dragged
  over any signed-in page show a full-column overlay while the sheet is closed and no import runs;
  it is the only drop target outside the sheet.
- **Check what we found.** Every drop is read first (`POST /bank-imports/preview`) and imported
  only from this step, one block per account it goes to. A name changed there is saved as the
  account's own name once the import is in, with the same write as Rename on Accounts. An import
  refused as busy or failed for a lost connection stays on this step with the names typed; Add data and Check on the failure's toast reopen it there.
- **First run.** While the empty Home shows, Add data opens the same steps in a centred dialog (a
  bottom sheet on phones). The dialog closes on the filled Home once the account list has the new
  accounts, and the summary arrives as the toast.
- **One sheet.** Every step of the import is a step of the Add data sheet, with a footer that stays
  in reach. Closing it does not cancel an upload; the outcome then arrives as a toast, and Add data
  reopens at a running import or a refusal that kept its files.
- **Refusals.** A drop is all or nothing, so a refusal is a `destructive` `Alert` whose description
  ends with "Nothing was imported." and names the refused file when the drop held several. Offers
  and answers from working out a file's columns are `default` Alerts; the footer carries the
  action. A choice over a drop's limits (`BANK_IMPORT_DROP_LIMITS` in `@wisp/contracts`, copy in
  `src/features/file-import/utils/refusal-copy.ts`) is refused the same way before anything is
  uploaded.
- **Summary.** Rows on days bank sync is final for that the bank never sent sit under the counts as
  one fold, never in the attention tone and never counted as a look: nothing waits for the user.
  It adds per row or per group, never every row at once. Only the summary shows rows a later sync removed; the list of imports
  does not.
- **Account question.** Native radio rows, so arrow keys move between them; nothing is
  preselected, and Import stays disabled until every question has an answer.
- **Rows to check.** Each file row and the stored rows it could be form one radio choice with "It's
  a new transaction", nothing preselected. Choices change freely
  until Save, which sends only the rows with one. A saved answer is final and collapses its block;
  a failed one stays open with its choice. When every row is on a synced account, a line says they
  are almost always in Wisp already and leaving them open loses nothing.
- **Imports list.** On Accounts' Imports tab, and on an account page for the imports that wrote to
  it. An undone import stays listed, muted, without the buttons.
- **Column preview.** The bank a layout is saved under is a `Select` of the owner's own banks, then
  **Other** with a "Bank name" input. A failed load of that list is a section `LoadErrorState` and
  no toast (`quiet`), and Looks right stays disabled until it loads. With no guess from Wisp nothing is picked.
- **Imported files.** An imported-files account has "statement files" as its source, and its
  freshness line runs up to its newest import's last day. It never shows consent, sync or
  reconnecting.
