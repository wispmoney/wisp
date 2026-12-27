# File import screens

The statement file import's screens, as steps of the Add data page. The design rules they follow are in `DESIGN.md`; their API is `apps/api/docs/file-import.md`.

Add data is a page of its own, `/add-data`, without the app's navigation. Every step has an address there
(`src/features/file-import/utils/step-address.ts`, `src/features/add-data/utils/add-data-address.ts`), so Back,
the browser's Back and a reload do what the address says.

- **Chosen files live in memory.** After a reload, a step that needs them leads to the one before it, which asks for the file again and says why. An import's summary, possible duplicates and removal are read again by the import's id.
- **Where it leads back to.** The page a person came from is kept in the history entry, and with the bank while they are away at it. Once an import has started, leaving goes there, never back into the steps. An address opened by itself leads to Home.
- **Leaving cancels nothing.** The steps stay mounted after first use (`src/features/add-data/components/add-data-provider.tsx`): an upload and working out the columns run on, their outcome arrives as a notice with a way back, and Add data offers it first as **Continue**, a refused file too.
- **One import at a time.** An earlier import opened from Import history or Settings is looked at beside the one in progress and never replaces it.
- **Importing off.** Import statements is absent, and an import address leads back. Without bank sync, Connect a bank still shows and opens Settings › Plan.

**Add a statement** on an empty page, and on Accounts **Import a file** and **Import a newer file** (stale bank, account
panel) open the import's first step. `/import`, for links in emails, leads there too.
No copy calls import a fallback or assumes a bank is connected.

- **Find your bank.** The same list as for connecting a bank
  (`src/features/banking/components/bank-finder.tsx`), over the shared bank list (`BANK_LIST` in `@wisp/contracts`). The country
  defaults to the browser's region, then the account's time zone, and stays while Add data closes
  and opens. A search matches names and countries, across every country until one is chosen, and always keeps Another
  bank. The person's own banks stand above it: those picked for an import, or the only bank a file's layout belongs to. Whether a bank is verified shows nowhere in the list; once picked, an unverified bank gets
  one muted line saying its columns may need checking once. Logos come from the connectable bank
  of the same name, so a bank of several countries names its `logoCountry`. The picked bank's id
  goes as `bankId` with the upload and with working out the columns. A page drop skips the picker
  and sends no bank.
- **Tell us your bank.** A file Wisp cannot read offers **Tell us your bank**
  (`src/features/file-import/components/tell-us-your-bank.tsx`); the file itself never goes with
  the request. Back waits while it is sent. Not after an unsupported file of a verified bank: its steps name a
  readable one.
- **Get your file.** The bank list says where each step is followed: website, app, either, or unstated when
  the bank's own help doesn't say. The app's steps come first below 1000 px, the website's from there on, and
  the other way is folded. A bank imported before has its steps folded too.
- **Drop area.** Touch screens below 1000 px and phone-width windows (`useIsMobile`) get **Choose file** instead. On touch, a bank
  whose app isn't known to export says that its website usually can. The picker accepts any extension, since banks name their exports oddly. Files dragged
  over any signed-in page show a full-column overlay while Add data is closed and no import runs;
  it is the only drop target outside the step.
- **Check before you import.** Every drop is read first (`POST /bank-imports/preview`) and imported
  only from this step, one block per account it goes to. A name changed there is saved as the
  account's own name once the import is in, with the same write as Rename on Accounts. The counts stand
  above the accounts only when a file overlaps with what Wisp has; a file with nothing new can still be imported,
  because it moves the day the statements run to. The step stays while the import runs. An import
  refused as busy or failed for a lost connection stays on this step with the names typed.
- **A lost reply**, or a proxy's error. The API may have saved the import, whose id the browser chose, so it is sent
  again under that id, which the API saves once (`src/features/file-import/api/use-import-files.ts`). Until the API
  answers about saving, the check says it may have gone through.
- **Waiting steps.** Check before you import, the account question and the columns survive leaving, with what was typed
  and chosen. **Continue**, **Add a statement** and **Import a file** reopen them; **Import statements** starts over.
- **First run.** From the empty Home, the summary shows once the account list has the new accounts, with the filled Home
  behind it. The notice comes only after leaving.
- **Reading and refusals.** A step stays while its files are read, also after an answer about the account or the columns, and so does a failure, whose button shows the wait. A drop is all or nothing, so whatever stops it
  shows in the drop area's place: what happened, what was kept and one next step. With several files it names the one
  refused and says the others can go without it.
  All its words come from `src/features/file-import/utils/refusal-copy.ts`; the API's own refusals are worded in
  `@wisp/contracts`. An empty file and a drop over `BANK_IMPORT_DROP_LIMITS` are refused before uploading. A file without
  transactions is refused after reading.
- **Summary.** Asks for one missing balance; the others are entered on Accounts. Rows the bank never sent, on
  days bank sync is final for, sit in a fold, never in the attention tone. Add per row or per group, never all at once. Only the summary shows
  rows a later sync removed. **Your matches** and a new account's reminder get a second before the summary shows, then a place with room.
- **Account question.** Native radio rows, so arrow keys move between them. Back leads to the files, still chosen.
- **Possible duplicates** (`src/features/file-import/components/duplicates-step.tsx`). One question at a time, each
  with its own address; answers live in memory until the last page saves them for good, one at a time, so
  the last summary the API returns is the newest.
- **Imports list.** In Settings › Your data (every import), and in an account's panel for the
  imports that wrote to it. Removing an import, or a connection it wrote to, deletes the import, so
  it leaves the list. Its confirmation names the imported accounts going with it.
- **Check the columns.** A layout's bank is one of the owner's own banks, or
  **Other** with a "Bank name" input. Columns refused as `preview_changed`
  are read again. An answer counts only while the step it was asked from is current.
  **Not right** ignores a failed discard, since the proposal expires within the hour.
- **Change columns.** The first proposal's
  account line counts whenever no column holds the account.
- **Imported files.** An imported account sits under its bank on Accounts (Unknown bank when its
  statements named none; the panel's Bank picker changes it) and runs to its own last covered day.
  After 35 days a bank of only imported accounts shows a warning and asks for a newer file; beside sync
  the date stays muted.
