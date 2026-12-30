# File import screens

The statement file import's screens, as steps of the Add data page. The design rules they follow are in `DESIGN.md`; their API is `apps/api/docs/file-import.md`.

Add data is a page of its own, `/add-data`, without the app's navigation. Every step has an address there
(`src/features/file-import/utils/step-address.ts`, `src/features/add-data/utils/add-data-address.ts`), so Back,
the browser's Back and a reload do what the address says. For a new owner it is the **first setup** (root `GLOSSARY.md`),
which confirming the email opens; nothing else opens it by itself.

- **Chosen files live in memory.** After a reload, a step that needs them leads to the one before it, which asks for the file again and says why. An import's summary, possible duplicates and removal are read again by the import's id.
- **Where it leads back to.** The page a person came from is kept in the history entry, and with the bank while they are away at it. Once an import has started, leaving goes there, never back into the steps. An address opened by itself leads to Home.
- **Leaving cancels nothing.** The steps stay mounted after first use (`src/features/add-data/components/add-data-provider.tsx`): an upload and working out the columns run on, their outcome arrives as a notice with a way back, and Add data offers it first as **Continue**, a refused file too. Without one, **Continue** opens the file step of the bank picked last, which the account keeps until the next import, so it is there on another device as well.
- **One import at a time.** An earlier import opened from Import history or Settings is looked at beside the one in progress and never replaces it.
- **Importing off.** **Add a statement** is absent, and an import address leads back. Without bank sync, Connect a bank still shows, and its step says that bank sync isn't available yet.

**Add a statement** on empty pages and **Add a (newer) statement** on Accounts open the first step. `/import`, for links in emails, leads there too.
No copy calls import a fallback or assumes a bank is connected.

- **Find your bank.** The same list as for connecting a bank
  (`src/features/banking/components/bank-finder.tsx`), over the shared bank list (`BANK_LIST` in `@wisp/contracts`). The country
  defaults to the browser's region, then the account's time zone, and stays while Add data closes
  and opens. A search matches names and countries, across every country until one is chosen, and always keeps Another
  bank. The person's own banks stand above it: those picked for an import, or the only bank a file's layout belongs to. Once picked, an unverified bank gets one muted line saying its columns may need checking once. Logos come from the connectable bank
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
  whose app isn't known to export says that its website usually can. There **Email me a link for my computer** sends the owner that bank's file step: the main button when the bank gives the file only on its website, a quiet one otherwise. The link keeps its step through login (`src/routes/add-data.tsx`), since the computer has no page to go back to. Any extension is accepted, since banks name exports oddly. Files dragged
  over any signed-in page show a full-column overlay while Add data is closed and no import runs.
- **Check before you import.** Every drop is read first (`POST /bank-imports/preview`) and imported
  only from this step, one block per account it goes to. A name changed there is saved as the
  account's own name once the import is in. The counts stand
  above the accounts only when a file overlaps with what Wisp has; a file with nothing new can still be imported,
  because it moves the day the statements run to. The step stays while the import runs. An import
  refused as busy or failed for a lost connection stays on this step with the names typed.
- **Searching an import's rows.** The check lists the rows its reading answered, the summary the transactions that import
  still holds, hidden accounts' too. The file's rows and their search stay in memory while their step is open: never in the
  address, the saved data or an error report. The summary can't tell why a transaction left, so it only says how many remain.
- **A lost reply**, or a proxy's error. The API may have saved the import, whose id the browser chose, so it is sent
  again under that id, which the API saves once (`src/features/file-import/api/use-import-files.ts`). Until the API
  answers about saving, the check says it may have gone through.
- **Waiting steps.** Check before you import, the account question and the columns survive leaving, with what was typed
  and chosen. **Continue** and the buttons on empty pages and Accounts reopen them; **Add a statement** on the start page starts over.
- **First run.** From the empty Home and in the first setup, the summary shows once the account list has the new accounts, with the filled Home
  behind it. The notice comes only after leaving. The first Home after it (`src/utils/first-home.ts`) says what was imported, and adds that it is sorted into categories once that is true. Leaving Home or a reload ends it.
- **Reading and refusals.** A step stays while its files are read, also after an answer about the account or the columns, and so does a failure, whose button shows the wait. A drop is all or nothing, so whatever stops it
  shows in the drop area's place: what happened, what was kept and one next step. With several files it names the one
  refused and says the others can go without it.
  All its words come from `src/features/file-import/utils/refusal-copy.ts`; the API's own refusals are worded in
  `@wisp/contracts`. An empty file and a drop over `BANK_IMPORT_DROP_LIMITS` are refused before uploading.
- **Summary.** Asks for one missing balance; the others are entered on Accounts. **Your matches** and a new account's reminder get a second before the summary shows, then a place with room.
- **Transactions the bank never sent** (`src/features/file-import/components/never-sent-step.tsx`), on days bank sync is final for. The summary has a row for them, never in the attention tone, that opens their own page; the ones a later sync removed have another. Nothing is ticked at first: Wisp can't tell a bank's gap from a payment that never happened.
- **Account question.** Back leads to the files, still chosen.
- **Possible duplicates** (`src/features/file-import/components/duplicates-step.tsx`). Asked even with a single match, because deciding alone could lose a payment or count it twice. One question at a time, each
  with its own address; answers live in memory until the last page saves them for good, one at a time, so
  the last summary the API returns is the newest. While an answer's match is gone, that page stays
  open until the question is answered again.
- **Imports list.** In Settings › Your data (every import), and in an account's details for the
  imports that wrote to it. Removing an import, or a connection it wrote to, deletes the import, so
  it leaves the list. Your data keeps the group, with the failure in it, while the list can't be
  loaded, whatever the reason; it is away, and so is "Imports" in search, only once Wisp has heard that
  file import is off, which it remembers while it asks again (`src/features/file-import/api/use-bank-imports.ts`).
- **Check the columns.** A layout's bank is one of the owner's own banks, or
  **Other** with a "Bank name" input. An answer counts only while the step it was asked from is current.
  A date question's answer is sent as a correction.
- **Change columns.** The first proposal's
  account line counts whenever no column holds the account.
- **Imported files.** An imported account sits under its bank on Accounts (Unknown bank when its
  statements named none; the Bank step of its details changes it) and runs to its own last covered day.
  After 35 days each old account has its own line under a bank without sync, which asks for a newer
  statement; beside sync its row says how far it runs, muted, and asks for nothing.
