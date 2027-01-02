# Frontend conventions

Rules the frontend code follows but does not state. What screens show: `PRODUCT.md`; how they look and behave: `DESIGN.md`.

## Layers

Code imports only from its own folder and from lower layers.

| Layer        | Holds                                                                                                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Shared    | Components, charts, hooks and utilities that know no feature                                                                                                           |
| 2. `banking` | Bank data every screen needs: requests, saved-data keys and refreshing, account and category names, logos                                                              |
| 3. Parts     | What several screens use: `transactions`, `merchants`, `file-import`, `add-data`, `reporting-currency`, `notifications`, `support`, `install`, `quick-search`, `to-do` |
| 4. Screens   | `home`, `trends`, `upcoming`, `accounts`, `settings`, `auth`, `operator`, each named after what the screen is called. They don't import each other                     |
| 5. App       | Navigation (`src/components/shell`) and routes                                                                                                                         |

- `eslint-rules/layers.js` places every folder. New code goes in the folders of this table. The catalogue may import anything.
- A part imports another part only as `PART_IMPORTS` in `eslint.config.js` lists, one way and without loops. Move what both need to a lower layer before adding a pair.
- Inside a feature: `components`, `api`, `hooks`, `utils` and `types`, each only when it has something to hold. No barrel files: import from the file that defines the thing.
- A route file holds the address, its search schema, guards and loader, and renders one feature page.
- Shared code that needs a higher layer gets it handed in by the app's start: `src/main.tsx` connects the pages to the query client and names the bank data saved for offline use.
- Copy the structure of `src/features/home`.

## Writing code

- Before writing a helper, look for the one that owns the job: a short date, a count, an account's name.
- Split a component when it has a second responsibility, not at a length.
- A list item read by its number may be missing. Take items while looping, or type a list that is never empty as `[Item, ...Item[]]`, rather than asserting one with `!`.
- An effect only keeps React in step with something outside it. Work out values while rendering; handle an action in its handler.
- A new component takes `ref` as a prop.

## Components

- Wisp owns every component and there is one per job. A screen's new need is a variant in its file; lint refuses a look set at the place of use.
- Base UI supplies behaviour only: focus, dismissal, keyboard and positioning. Lint keeps it inside `src/components/core`.
- Every colour, size, space, corner, shadow and duration is a named value from `src/design-values.css`.
- A control's hit area, hover or press fill and focus ring are one shape: `hit-area` in `src/index.css`, or the row's own fill. The ring lies inside (`focus-inside`), except on colour-filled controls, dock tabs and a link inside a quiet note, whose words it would cross. Standalone text buttons pad 12 px each side inside an equal negative margin.
- A component arrives with named samples and measurements: `test/unit/catalogue-samples.spec.ts` asks for states code uses; add hover, focus, press, long text. A sample goes inside a `Chapter`, whose `id` is its section, and a test opens only the sections it looks at (`test/utils/catalogue.ts`). Name a new component's section in `test/catalogue/component-sections.ts`, or its test loads the whole page.
- A phone sheet and a desktop panel or popover render the same content component. Unfinished input lives above both, so crossing 1000 px keeps it, and is dropped when the signed-in person changes.
- `cn` (`src/utils/cn.ts`) must list every named type style, weight and shadow, or merging drops it.

## Feedback: one message per event

- Errors: an `Alert` when the surface the failure belongs to stays open and is where the retry happens (a dialog, form or page). A notice when it has closed or never existed (inline edits, background saves, a dialog closed while saving). A failed row may name it in a line instead.
- An open core sheet shows failures in place (`DESIGN.md`, "States"): `useFailureReport().inPlace`, and `failsInPlace` on the write. Every write lasts until the page has landed (`src/query-client.ts`): an answer that arrives while the page is changing would count the form as open, and its message would disappear with it. Work outside a mutation awaits `pageLanded()` (`src/utils/page-changes.ts`) before it decides. Go back through `router.history`; lint refuses the browser's own.
- A write whose answer got lost may have saved: it names all it changes in `useWritesTo` (`src/utils/unconfirmed-write.ts`), which reads that again.
- Failures the `api` wrapper (`src/utils/api.ts`) already reported get no `Alert` or notice at the call site: check `wasToasted(error)`. A write Wisp makes without a user action passes `quiet: true`, so it throws without a notice. A rate-limited read is reported where it failed; a read an action awaits (`fetchQuery`) gets the notice (`src/query-client.ts`) unless it passes `meta: {background: true}`.
- A failed read with nothing saved shows `FailedLoad` with `useHeldFailure`, given the query and the other reads its section needs: a retry holds the message until all have settled. No notice.
- Warnings: an `Alert` for a lasting state that needs action; a notice for a passing one with no place on screen (offline storage unavailable).
- Info: neither, except a notice explaining a redirect (email already verified, log in to finish).
- Success: neither when the screen shows the result where it was made. A notice for what it doesn't show: session logged out, effects elsewhere, saves that finish after a dialog closes.
- Notices (`src/components/core/notice.ts`): `stays` marks a lasting condition; `outlivesSession` survives logout.
- One shows at a time, newest first. A covered failure, warning or action waits its full time; one that stays comes last. Same text replaces its copy. `run` returns its request. While a core layer is open, plain notices wait for it to close; others show, below 1000px above the layer or else above its buttons and, where it fits, off the focused text field; without room off the buttons they wait unseen, read out at once. Overlays ignore presses on it (`ignoresNotices`).
- A write shows as saved once confirmed. A failed refresh is no failed save. After a lost connection, check if it arrived: a correction resends under its save id, locked until answered (`useCorrectionAttempt`); others look (`sendOrFind`), and not found means unconfirmed: it may still be saving.
- An edit whose result shows where it was made shows progress and outcome on the control and its status line. In transaction details it is pinned over the mark: outcome, then failed refresh.
- A flow that can fail tests that its failure message appears once.
- One corrected transaction offers Undo in its open details, without a notice, until the API's end time. A bulk edit offers it in a notice, then in the Transactions menu (`src/features/banking/api/last-bulk-edit.ts`). Other reversible choices (hide, unlink, dismiss) need a lasting way back on the affected row (for a hidden account, its page).
- A page of steps uses one `StepFrame` with a `StepPage` per step (`src/components/core/step-page.tsx`). Logged-out pages use `AccessPage`.

## Hidden amounts

Only `src/utils/money.ts` and `src/utils/format-currency.ts` hide amounts. Names and bank text use `withoutIbans`, or unseen `realText` (`src/utils/account-numbers.ts`). Changing sentences ask `areAmountsHidden`. `src/utils/redraw-pages.ts` redraws pages: state and `useMemo` keep real values; a `memo` part showing these takes `useAmountsHidden()` as a prop. Name fields mask until edited. Real amounts stay only where the person checks a file's columns (`formatAmountInFile`, `signedAmountInFile`), types a balance or filters by amount (`formatTypedAmount`).

## Merchant logos

- `DESIGN.md`, "Marks", says which mark a row gets. `src/features/banking/components/merchant-mark.tsx` draws them; a recurring payment's is `SeriesMark`.
- A logo loads as an ordinary `img` without `crossOrigin`, which would drop the API cookies.
- A missing or failed image gives way to the mark without a logo. Failure is keyed to the source address, so a new version is tried. Never add merchant-specific artwork rules.

## Fonts

- Text without a font class is in Geist, which `index.html` preloads.
- Totals use `font-figure`, a small cut of Newsreader with only what amounts are written with. `src/main.tsx` starts it on Home once the session is known, or the whole typeface when signed out, for the login pages' titles. It is its own family: letters and punctuation from two files lose their kerning. Section headings need the whole typeface: a first visit to Home asks for it after the first figure, and grey headings wait for it (`src/features/home/hooks/use-first-visit.ts`).
- Start-up with a session waits at most 300 ms for Geist, then 100 for a saved Newsreader (if later: `src/components/core/use-title-font.ts`): Safari draws preloaded fonts late. The login page never waits; Help, the Privacy notice and Terms wait for both, Help for its banner too.
- A main page's title keeps room for either typeface (`roomInAnyFont`): its row never rebreaks.
- Geist and Newsreader have no Greek. `Inter Greek` names Inter's Greek files for both, which download once Greek text appears; the rest of Inter isn't in the build.
- After a Newsreader update, cut the figures again from `apps/web`, with Debian's `woff2` and `libharfbuzz-bin` packages. The licence (SIL Open Font License, no reserved name) allows it and ships with the build (`config/font-licences.ts`).

```sh
cp node_modules/@fontsource-variable/newsreader/files/newsreader-latin-opsz-normal.woff2 /tmp/newsreader.woff2
woff2_decompress /tmp/newsreader.woff2
hb-subset /tmp/newsreader.ttf --layout-features='*' --output-file=/tmp/newsreader-figures.ttf \
  --unicodes="$(sed '/}/q' src/assets/fonts/fonts.css | grep -oE 'U\+[0-9A-F-]+' | paste -sd, -)"
woff2_compress /tmp/newsreader-figures.ttf
mv /tmp/newsreader-figures.woff2 src/assets/fonts/
```

## Phone layouts

- On an upright Android phone, Wisp draws edge to edge (`src/utils/edge-to-edge.ts`): `env(safe-area-inset-bottom)` is the strip under its gesture bar. Held sideways it doesn't: an app would run under the camera cutout. Anything fixed there pads with it. iPhones keep the default and fill the home-indicator strip with the page background.
- Touch targets inside composite controls still need 44px on phones; `DESIGN.md` names the one exception.
- Phones cannot hover: no information only in a `title`.
- Ordinary dialogs and drawers scroll whole once the window is too short; one that scrolls only its body, under a fixed header, passes `ownScroll`.

## Scrolling and secondary disclosures

- Use the shared `ScrollArea` for scrollable content, `AppScroller` for the page in the app shell: a gutterless bar for a mouse, a native scroller on touch screens (`pointer: coarse`). Signed in, the shell scrolls, never the window; on phones `src/components/shared/layout/phone-frame.tsx` holds what stays put. Never add `::-webkit-scrollbar` rules: they make macOS Safari's overlay scrollbar permanent. A surface that scrolls names its colour with `ground-*`. In Safari both keep the part being read in place themselves (`src/utils/hold-place.ts`); elsewhere the browser does, so never turn `overflow-anchor` off on a scroller. Help holds its place in every browser. Note fields don't fade: it would cover the line being typed.
- Don't match a scrolling list with `:has()`: in Chromium, ticking a row then restyles the whole list.
- A content-sized dialog with a maximum height constrains its ScrollArea with a `minmax(0,1fr)` grid row. Verify that wheel and touch reach the final action.
- A long list asks for more rows before its end, where a failed page can be retried. One loaded whole uses `LoadedListEnd` with `useGrownList`; opened lists too. A failed first page shows the error state.
- A long picker on a phone is one sheet with the likely value chosen. A layer with a search field focuses its title (`initialFocus` in `src/components/core/layer.tsx`), so a phone's keyboard stays closed; quick search, not on phones, focuses the field. Weeks start Monday.
- Optional columns keep their grid track, so the next column's x never changes.
- Hoverable list rows run to their card's edges: the card has no padding (`overflow-hidden p-0`); its heading and rows pad 16px (`px-4`).

## Interaction feedback and motion

- Vibration (`DESIGN.md`): a mutation that saves a change has `meta: {savesChange: true}`; a choice that sends several writes is one mutation.
- Navigation, lists and financial values get no decorative entry motion. A route opening over others names its `screen` in `staticData` (`PageMovement`). Layer steps use `StepMovement`: `placesItself` is for one that opens at its chosen row. It moves lost focus to its first heading or control.

## Charts

- New screens use `LineChart` and `PeriodBars` (`src/components/charts/`). Both take cents (`PeriodBars` also counts: `currency={null}`) and a reading the screen holds; null is latest. `onPoint` gives the pointed day. `tableInHeading`: a `TableButton` in the heading opens it.
- A reading of a running period has an `axis`: every day of the period (or every later week or month end), with the comparison by then. What comes after its `days` is room on the axis, never a day someone can read: no reading, keyboard stop, table row or link. Only Spending draws the comparison there. Trends' four tabs share the axis, so it stays when the tab changes; a finished period and Accounts have none.
- On a period's last day, running or finished, Spending's comparison is the whole period's: earlier periods can be longer, and the line never drops. Income, Left over and the categories compare by that day until the period has ended. Above the chart a running period's usual has the day it runs to ("Usual by 4 Nov"), in every view that says one; at the line's end stands the whole period's ("€1,993 by 30 Nov"), which the slider's description names as the usual.
- How last month ended, on Home, comes from the same request and words (`differenceWords`) as that month's own page. In that first week its room stands from the start, on every period and while Spending loads or fails, until a visit with all accounts has shown that this month has no such line (`noLastMonthIn`). With accounts chosen the room always stands: one account's history says nothing about the next one's.
- Charts are Wisp's own SVG. Reading adds no history entry or request, except for Home's transactions once it rests.
- Touch reading begins with a brief hold or sideways drag, so the page scrolls and pinch-zooms. Letting go never navigates.
- A link from a figure sets only filters a person would recognise: its dates, flow or category, and accounts only when somebody chose them or the figure is one account's (`chosenAccounts`). Hidden accounts' payments then show, marked and outside the sums. It never narrows to rows in the totals, and doesn't change after it is shown.

## Balance readings

`balanceReadings` (`src/features/accounts/utils/balance-readings.ts`) alone works out a balance over time on Accounts. The figure, its label, the sentence, the line and the table all read its result.

- **An added account** hides nothing the others showed, in Trends too. `balanceStarts` names it with its first day, unless it started at zero or on the first day shown.
- **Accounts:** the total counts shown accounts, an account's line only itself. It is asked for alone, hidden or not, so no other holds it back. Both go on after the last covered day to today (`afterCoveredDays=carryOn`), faint, to the large figure. The dot stays on that day, even reading later ones.
- **Currency:** the one currency of every balance that isn't zero, at every point; otherwise the main one.
- **One known day** draws no line (`TooFewPoints`); days within one month are drawn by day, without ranges. The API's `knownDays` decides.
- **Unknown:** a sum is unknown where one of its accounts is. One starting later counts as nothing until then, even without an exchange rate. A gap stays, also at the range's start.
- **Day:** at rest the figure is today's; a read point gives its own day and balance. No amount stands beside a day without data: a carried point (`carriedFrom`) gives the last covered day and its balance, links to its transactions and starts no comparison.
- **Change:** only between points that know the same accounts, also in Trends. Today's figure has one only if the line is in its currency and the last point knows every account in it.
- **The sentence's room** is for €99,999.99 while loading, loaded and in every range, so nothing moves. Only a larger balance or change (`mostToSay`) makes it longer.
- **Months** are the owner's, for the range and the points.
- **An import that ends the total's line early** is named under the range buttons (`TotalNotes`).
- **The link's room** is the longest link's, in every range and view (`src/features/banking/utils/line-room.ts`).

## Settings

- Settings is a screen (`src/features/settings/components/settings-screen.tsx`): below 1000 px a list, then a section; from 1000 px the list beside the section. Register sections in `src/features/settings/sections.ts`; link with a plain `<Link>`.
- On a phone, form, section, list and page of origin are one Back step each. From 1000 px, changing section replaces the entry.
- Every Settings entry carries the entry Settings was opened from in its history state (`src/features/settings/utils/settings-address.ts`), so leaving returns there, else Home.
- Pages unmount while Settings is open. Text not yet in the address is kept by `useEntryDraft` (`src/hooks/use-entry-draft.ts`).
- A form opens in the sheet and is named in the address (`?form=`): register it in `src/features/settings/components/form-sheet.tsx`, open it with `useOpenSettingsForm()` and end it with `close()`. Every opening starts at its first step, empty or with the saved value; `useStepBack` leads back. `useReauth` handles password and code. `SettingsFormActions` keeps the failure's room and stands in the layer's foot.
- A yes/no confirmation is a core `Dialog`; closed while running, it reports a failure as a message (`src/features/settings/components/session/log-out-dialog.tsx`).
- A form that shows something once (backup codes, a new token) calls `hold` while its request runs, blocking every way out. The secret lives only in the form's state (requests: "Query caches"). Copy sits inside the field's border, not over text (`src/features/settings/components/access-tokens/create-token-form.tsx`).
- A managed list comes before its setup steps. Create sits in the list's heading line. Row buttons name their item (`Delete <name>`).
- A long list's heading stays in view, except in a short window (`PropertyGroup pinned`). A loading list keeps its row count (`useKnownSize`).
- AI tool logos: Simple Icons (CC0), in `src/assets/icons/ai-tools/`.

## Copy

Every text follows the repository's `docs/wording.md`.

## Routing and URL state

- Dialog state that Back closes: `docs/browser-and-e2e-testing.md`.
- `src/hooks/use-grown-list.ts` keeps a list's loaded length in the history entry.
- **Details** are named by `open=`, on their own page by its parameter; its entry holds steps and start (`src/utils/details-address.ts`). `src/hooks/use-opener.ts` opens them, `useDetailsSteps` further ones; pages with side panels call `useDetailsPlace`.
- Input limits that reach the URL: one constant for schema and `maxLength` (`BANK_TRANSACTION_SEARCH_MAX_LENGTH`).
- Transactions ignores an address's broken part (`src/features/banking/utils/transaction-address.ts`).
- Start-up without a saved account checks the session before loading the first page (`src/main.tsx`), so a signed-out browser shows login at once. `App` keeps that answer; it checks again only when the check itself failed.
- After a session ends by itself, that account's next login opens the page that was open, or the last one asked for in that tab since. A Settings page asked for while logged out, or where a session ended, opens for any account, by path alone, unless another page opens first. The tab keeps both (`src/utils/return-page.ts`), plus the account's id as saved data lasts a day; never the login page's address, which could hold search text. Logging out forgets both, and the pages Back links lead to; finding another account also opens Home (`src/utils/tab-account.ts`).

## Query caches

- A request's options are defined once with `queryOptions`, in its feature's `api` folder, or in `src/features/banking/api` when several features read it. Refresh by key group (`bankQueryKeys`, `merchantQueryKeys`).
- `invalidateBankDerivedData` (`src/features/banking/api/invalidate-bank-derived-data.ts`) lists every cache derived from bank transactions; a new derived query goes under one of its roots. Empty answers from before the first transactions are dropped: a section would stay closed until its new one lands.
- A change that adds, removes, hides, shows, joins or separates accounts refreshes through `invalidateAfterImportChange`: import reminders list the same accounts as the connections, and To do waits while the two differ.
- A finished sync marks that data stale only when a connection leaves its in-progress status or its `lastSyncedAt` advances (`hasSyncAdvanced`), never on a first read or an unchanged poll.
- Spending's reads on Home and Trends poll on `HOME_REFRESH_INTERVAL_MS`: categorization and currency conversion finish without a signal. How last month ended isn't polled: that month is over, and a finished sync reads it again.
- `src/utils/saved-data.ts` alone says whether data is from this page load or within the offline limit; the current account says whose it is; `useCurrentAccountId` keys per-person browser state (unfinished corrections). `src/utils/storage.ts` reads and writes browser storage, which may be refused; only the offline persister writes directly.
- A changed reporting currency, from any tab or device, or its amounts becoming ready drops every cached money figure (`resetMoneyFigures`): old figures would be added to new ones under the new name. A money response naming another currency, or none, reads the settings again; one landing meanwhile is checked after it. The chooser checks the noted and the cached currency: a read can cache the new one before a choice's answer.
- Figures by the owner's month, a merchant's included, are read with `readScoped` (Upcoming keeps calendar months): an answer with another start day than the account's waits for an account read. A changed day drops them (`watchMonthStart`).
- Categorize reads under its own root, one key per opening: only a changed currency drops them.
- Aggregates have their own key root (`src/features/banking/api/aggregate-query-keys.ts`). `getQueriesData` on the transaction-list root reads every entry as a page list; grep both it and `setQueriesData` before caching another shape there.
- Writes to a transaction go through `writeTransactions` (`src/features/banking/api/transaction-writes.ts`), one at a time per transaction; reads begun before an answer are read again. The server decides membership and totals.
- `useCurrentAccount` reads only query fields that change with the account: TanStack Query re-renders per field read, so `isFetching` would push the stale account into the router context.
- A read that a write waits for runs in its mutation or `useAwaitedRead`: a query pauses offline, a bare request misses an ended session.
- A question before a deletion or a merge states and allows only what a read begun after opening says (`src/hooks/use-fresh-answer.ts`): from cached data someone would delete more than they were told.
- A finished request, password included, goes after one second (`src/query-client.ts`).
- `keepPreviousData` is set per query. Where a period label or a total is shown, gate on `isPlaceholderData` (as in `src/features/transactions/components/transactions-page.tsx`), so old figures never stand under a new label.
- A Transactions filter that reaches the API is a `bankTransactionFilterSchema` field, listed by `BANK_TRANSACTION_FILTER_KEYS` (`src/features/banking/types/bank-transaction.ts`); others miss the request, Clear filters and chips. The Filters count includes the dates and leaves out the search and the order.
