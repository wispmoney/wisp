# File import screens

The statement file import's screens, in the Add data sheet. The design rules they follow are in `DESIGN.md`; the API behind them is `apps/api/docs/file-import.md`.

Statement file import runs in the Add data sheet, on any signed-in page, and only while the
deployment has it on: until the import list answers, Add data opens Connect a bank alone. Add data
opens the sheet on its ways in, **Import a statement file** and **Connect a bank**; the first step of each goes back to them. An
account without bank sync has the import alone, so Add data opens it directly, and a bank's answer
to a connection started before bank sync was taken away opens nothing.
On Accounts, **Import a file** and **Import a newer file** (empty page, stale bank, account panel)
open the sheet at the import's first step. `/import`, for links in emails, opens it once over Home.
No copy calls import a fallback or assumes a bank is connected.

- **Bank picker.** Import a file starts at "Which bank is the file from?", built from Connect a
  bank's picker parts over the shared bank list (`BANK_LIST` in `@wisp/contracts`). The country
  defaults to the browser's region, then the account's time zone, and stays while the sheet closes
  and opens. A search matches names and countries across every country and always keeps Another
  bank. Whether a bank is verified shows nowhere in the list; once picked, an unverified bank gets
  one muted line saying its columns may need checking once. Logos come from the connectable bank
  of the same name, so a bank of several countries names its `logoCountry`. The picked bank's id
  goes as `bankId` with the upload and with working out the columns. A page drop skips the picker
  and sends no bank.
- **Tell us your bank.** A file Wisp cannot read offers **Tell us your bank**
  (`src/features/file-import/components/tell-us-your-bank.tsx`); the file itself never goes with
  the request. Not after a verified bank's PDF or unreadable Office file: its steps name a
  readable file.
- **Drop area.** Touch screens and phone-width windows (`useIsMobile`) get no drop area: an `Alert`
  says banking apps usually can't export a statement but the bank's website can, then **Choose the
  file**. The picker accepts any extension, since banks name their exports oddly. Files dragged
  over any signed-in page show a full-column overlay while the sheet is closed and no import runs;
  it is the only drop target outside the sheet.
- **Check before you import.** Every drop is read first (`POST /bank-imports/preview`) and imported
  only from this step, one block per account it goes to. A name changed there is saved as the
  account's own name once the import is in, with the same write as Rename on Accounts. An import
  refused as busy or failed for a lost connection stays on this step with the names typed; Add data and Check on the failure's notice reopen it there.
- **First run.** While the empty Home shows, Add data opens the same steps in a centred dialog (a
  bottom sheet on phones). The dialog closes on the filled Home once the account list has the new
  accounts, and the summary arrives as the notice.
- **One sheet.** The footer stays in reach on every step. Closing the sheet does not cancel an upload; the outcome
  then arrives as a notice, and Add data reopens at a running import or a refusal that kept its files.
- **Refusals.** A drop is all or nothing, so a refusal is a `destructive` `Alert` whose description
  ends with "Nothing was imported." and names the refused file when the drop held several. Offers
  and answers from working out a file's columns are `default` Alerts; the footer carries the
  action. A drop over its limits (`BANK_IMPORT_DROP_LIMITS` and its copy in `@wisp/contracts`,
  checked in `src/features/file-import/utils/refusal-copy.ts`) is refused the same way before
  uploading.
- **Summary.** Rows on days bank sync is final for that the bank never sent sit under the counts as
  one fold, never in the attention tone or counted as a possible duplicate: nothing waits for the user.
  It adds per row or per group, never every row at once. Only the summary, not the imports list, shows
  rows a later sync removed.
- **Account question.** Native radio rows, so arrow keys move between them.
- **Possible duplicates** (`src/features/file-import/components/doubtful-rows-review.tsx`). Nothing is
  preselected, and a saved answer is final. When every row is on a synced account, a line says
  the bank has usually sent them already, so any can be skipped. Answers save one at a time, so the
  last summary the API returns is the newest.
- **Imports list.** In Settings › Your data (every import), and in an account's panel for the
  imports that wrote to it. Removing an import, or a connection it wrote to, deletes the import, so
  it leaves the list. Its confirmation names the imported accounts going with it.
- **Column preview.** The bank a layout is saved under is a `ResponsiveSelect` of the owner's own banks, then
  **Other** with a "Bank name" input. A failed load of that list is a section `LoadErrorState` and
  no notice (`quiet`), and Looks right stays disabled until it loads. With no guess from Wisp nothing is picked.
  **Not right** ignores a failed discard, since the proposal expires an hour after it is made.
- **Imported files.** An imported account sits under its bank on Accounts (Unknown bank when its
  statements named none; the panel's Bank picker changes it) and runs to its own last covered day.
  After 35 days a bank of only imported accounts shows a warning and asks for a newer file; beside sync
  the date stays muted.
