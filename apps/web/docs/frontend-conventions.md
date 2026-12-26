# Frontend conventions

Rules the frontend code follows but does not state. What screens show is in `PRODUCT.md`, how they look and behave in `DESIGN.md`. Formatting, lint and type settings live in `.prettierrc`, `eslint.config.js` and `tsconfig.app.json`.

## Layers

Code imports only from its own folder and from lower layers.

| Layer        | Holds                                                                                                                                              |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Shared    | Components, charts, hooks and utilities that know no feature                                                                                       |
| 2. `banking` | Bank data every screen needs: requests, saved-data keys and refreshing, account and category names, logos                                          |
| 3. Parts     | What several screens use: `transactions`, `merchants`, `file-import`, `add-data`, `reporting-currency`, `notifications`, `support`, `install`      |
| 4. Screens   | `home`, `trends`, `upcoming`, `accounts`, `settings`, `auth`, `operator`, each named after what the screen is called. They don't import each other |
| 5. App       | Navigation (`src/components/shell`) and routes                                                                                                     |

- `eslint-rules/layers.js` places every folder. New code goes in the folders of this table. The catalogue may import anything.
- A part imports another part only as `PART_IMPORTS` in `eslint.config.js` lists, one way and without loops. Move what both need to a lower layer before adding a pair.
- Inside a feature: `components`, `api`, `hooks`, `utils` and `types`, each only when it has something to hold. No barrel files: import from the file that defines the thing.
- A route file holds the address, its search schema, guards and loader, and renders one feature page.
- `eslint-suppressions.json` lists the known violations: fix what you touch, then `npm run lint` drops the fixed entries. When a listed file moves or part of it moves to a new file, move its entry too before running lint. Never add one.
- Copy the structure of `src/features/home`, apart from what the list names in it.

## Writing code

- Before writing a helper, look for the one that owns the job: a short date, a count, an account's name.
- Split a component when it has a second responsibility, not at a length.
- An effect only keeps React in step with something outside it. Work out values while rendering, and handle a user's action in its handler.
- A new component takes `ref` as a prop.

## Components

- Wisp owns every component and there is one per job. A screen that needs something new extends the component or adds a variant in its file, never a one-off override at the place of use.
- Base UI supplies behaviour only: focus, dismissal, keyboard and positioning. Lint keeps it inside `src/components/core`.
- Every colour, size, space, corner, shadow and duration is a named value from `src/index.css`.
- A control's hit area, hover or press fill and focus ring are one shape: `hit-area` in `src/index.css`, or the row's own fill. The ring lies inside (`focus-inside`), except on colour-filled controls and dock tabs. Standalone text buttons pad 12 px each side inside an equal negative margin.
- A component arrives with all its states on the catalogue page and its expected measurements, in the same change. A sample goes inside a `Chapter`, whose `id` is its section, and a test opens only the sections it looks at (`test/utils/catalogue.ts`). Name a new component's section in `test/catalogue/component-sections.ts`, or its test loads the whole page.
- A phone sheet and a desktop panel or popover render the same content component. Unfinished input lives above both, so crossing 1000 px keeps it, and is dropped when the signed-in person changes.
- `cn` (`src/utils/cn.ts`) must list every named type style, weight and shadow, or merging drops it.
- Parts in `src/components/ui` built on Radix, vaul or cmdk serve screens that aren't rebuilt yet. Don't use them in new work, and delete each with its last user. Their traps are under "Older parts" below.

## Feedback: one message per event

- Errors: an `Alert` when the surface the failure belongs to stays open and is where the retry happens (a dialog, form or page). A notice when it has closed or never existed (inline edits, background saves, a dialog closed while saving). A failed row may carry a line naming it instead.
- An open core sheet shows failures in place (`DESIGN.md`, "States"): `useFailureReport().inPlace`, and `failsInPlace` on the write.
- Failures the `api` wrapper (`src/utils/api.ts`) already reported get no `Alert` or notice at the call site: check `wasToasted(error)`. A loading notice goes through `toastRequest` (`src/utils/toast-request.ts`). A write Wisp makes without a user action passes `quiet: true`, so it throws without a notice. A rate-limited read is reported where it failed; a read an action awaits (`fetchQuery`) gets the notice (`src/query-client.ts`) unless it passes `meta: {background: true}`.
- A failed read with nothing saved shows `FailedLoad` with `useHeldFailure`, given every read its section needs: a retry holds the message until all have settled. No notice.
- Warnings: an `Alert` for a lasting state that needs action. A notice only for a passing one with no place on screen (offline storage unavailable, logout unconfirmed).
- Info: neither, except a notice explaining a redirect (email already verified, log in to finish).
- Success: neither when the screen shows the result where it was made. A notice for outcomes the screen does not show: email sent, session logged out, effects elsewhere, saves that can finish after a dialog closes.
- Notices (`src/components/core/notice.ts`): `stays` marks a lasting condition; `outlivesSession` survives logout.
- One shows at a time, newest first. A covered failure, warning or action waits for its full time; one that stays comes last. Same text replaces its copy. `run` returns its request. While a core layer is open, plain notices wait for it to close; others show over it. Overlays ignore presses on it (`ignoresNotices`).
- A write shows as saved once the server confirms it. A failed refresh of the rest isn't a failed save. After a lost connection, find out if it arrived first: a correction resends itself under the same save id, locked as sent until answered (`useCorrectionAttempt`).
- An edit whose result shows where it was made shows progress and outcome on the control and its status line. In transaction details it is pinned over the mark: outcome, then failed refresh.
- A flow that can fail tests that its failure message appears once.
- One corrected transaction offers Undo in its open details, without a notice, until the API's end time. A bulk edit offers it in a notice, then in the Transactions menu (`src/features/banking/api/last-bulk-edit.ts`). Other reversible choices (hide, unlink, dismiss) also need a lasting way back on the affected row (for a hidden account, its page).
- A page of steps uses one `StepFrame` with a `StepPage` per step (`src/components/core/step-page.tsx`). A page for people who are not logged in uses `AccessPage` (`src/features/auth/components/access-page.tsx`), which is built on the same parts, with its form in `StepForm`.

## Merchant logo tiles

- Use `MerchantMark` for a transaction's leading tile and `SeriesMark` for a recurring payment's, including category and activity fallbacks.
- The tile shows the original logo, unfiltered on the `bank-logo-plate`. With Category colours chosen in Appearance (`src/hooks/use-merchant-logo-style.ts`, kept per device like the theme), it tints the logo instead. Every tile reads the choice live.
- A tinted tile loads `/mask-v3` as an ordinary `img` without `crossOrigin` (CSS masks would drop the API cookies) and tints it with an SVG `SourceAlpha` filter whose `floodColor` references a theme variable (the category's colour or `--color-transaction-tile-foreground`); inherited `currentColor` leaves WebKit's tint stale after a theme change. Keep SVG definitions zero-sized.
- Missing or failed images show the fallback glyph. Failure is keyed to the full source URL: new versions recover. Never fall back from a mask to the original or add merchant-specific artwork rules.

## Fonts

- `index.html` preloads Geist. Inter starts in `src/main.tsx` on every page but `PAGES_WITHOUT_INTER`; a page joins once it draws nothing in Inter, or its text would change font.
- Totals use `font-figure`, a small cut of Newsreader with only what amounts are written with. `src/main.tsx` starts it on Home once the session is known, or the whole typeface when signed out, for the login pages' titles. It is its own family: letters and punctuation from two files lose their kerning. Section headings need the whole typeface: a first visit to Home asks for it after the first figure, and grey headings wait for it (`src/features/home/hooks/use-first-visit.ts`).
- Start-up with a session waits for Geist, 300 ms at most (`src/main.tsx`): Safari draws a preloaded font a few frames late, moving buttons at the right edge. The login page never waits; Help, the Privacy notice and Terms wait for both typefaces, Help also for its banner.
- Geist and Newsreader have no Greek. `Inter Greek` names Inter's Greek files for both, which download once Greek text appears.
- After a Newsreader update, cut the figures again from `apps/web`, with Debian's `woff2` and `libharfbuzz-bin` packages. The licence allows it (SIL Open Font License, no reserved name) and ships with the build (`config/font-licences.ts`).

```sh
cp node_modules/@fontsource-variable/newsreader/files/newsreader-latin-opsz-normal.woff2 /tmp/newsreader.woff2
woff2_decompress /tmp/newsreader.woff2
hb-subset /tmp/newsreader.ttf --layout-features='*' --output-file=/tmp/newsreader-figures.ttf \
  --unicodes="$(sed '/}/q' src/assets/fonts/fonts.css | grep -oE 'U\+[0-9A-F-]+' | paste -sd, -)"
woff2_compress /tmp/newsreader-figures.ttf
mv /tmp/newsreader-figures.woff2 src/assets/fonts/
```

## Phone layouts

- On an upright Android phone, Wisp draws edge to edge (`src/utils/edge-to-edge.ts`), so the phone reports the strip under its gesture bar as `env(safe-area-inset-bottom)` instead of painting it light. Held sideways it does not: an installed app would run under the side camera cutout. Anything fixed to the bottom of a phone screen pads with that inset. iPhones keep the default and fill the home-indicator strip with the page background.
- Touch targets inside composite controls still need 44px on phones (`max-sm:h-12` on the token field); `DESIGN.md` names the one exception.
- Phones cannot hover: no information only in a `title` tooltip.
- Ordinary dialogs and drawers scroll all their content once the window is too short. A dialog that scrolls its own parts (a fixed header over a scrolling body) passes `ownScroll`.

## Scrolling and secondary disclosures

- Use the shared `ScrollArea` for scrollable content, the page scroller included: a gutterless bar for a mouse, a native scroller on touch screens (`pointer: coarse`). Signed in, the shell scrolls, never the window; on phones `src/components/shared/layout/phone-frame.tsx` holds what stays put. Native scrollers also stay for a list in a vaul drawer, which tells scroll from swipe only natively. Never add `::-webkit-scrollbar` rules: they make macOS Safari's overlay scrollbar permanent.
- A content-sized dialog with a maximum height constrains its ScrollArea with a `minmax(0,1fr)` grid row. Verify that wheel and touch reach the final action.
- A long list asks for its next rows before its end comes into view, where a failed later page offers another try. A failed first page shows the list's own error state. Older lists end in `LoadMore` (`src/components/shared/load-more.tsx`).
- A long picker on a phone is one sheet with the likely value chosen. Never focus a search field yourself on touch screens. Weeks start Monday.
- Optional columns keep their grid track, so the next column has the same x in every row.
- Hoverable list rows run to their card's edges: the card has no padding (`overflow-hidden p-0`); its heading and rows pad 16px (`px-4`).

## Interaction feedback and motion

- Vibration follows `DESIGN.md` (Motion, vibration and sound). A device that can't or won't vibrate never blocks the action.
- Navigation, lists and financial values get no decorative entry motion. Layer steps use `StepMovement`: `place` is a step's position; `placesItself` is for one that opens at its chosen row.

## Charts

- New screens draw with `LineChart` and `PeriodBars` in `src/components/charts/`. Both take amounts in cents and a controlled reading: the screen holds which point is read, and null means the latest.
- A chart is drawn as Wisp's own SVG. Reading it with a finger, mouse or keys sends no request and adds no history entry; opening the transactions does.
- Touch reading begins with a brief hold or a sideways drag, so the page still scrolls and pinch-zooms. A chart library never sees a finger's moves: its own marker would stay after a scroll. Letting go never navigates.
- A link from a figure sets only filters a person would recognise: its dates, its flow or category, and its accounts only when the person chose accounts on that screen. It never narrows to rows in the totals, and doesn't change after it is shown.

## Settings

- Settings is a dialog over a page (`src/features/settings/utils/settings-address.ts`). `/settings/<section>` redirects to the page underneath with `?settings=<section>`, masked so the address bar keeps the first form. That page is the one the person was on, or Home on a fresh arrival; a phone shows Home once Settings closes.
- Opening adds a history entry, so Back closes it; switching sections replaces it. Links stay plain `<Link to='/settings/<section>'>`. Sections are registered in `src/features/settings/sections.ts`; unshipped ones aren't listed, announced ones show as disabled "Coming soon" rows.
- A form replaces its section's content through `useSettingsForm().open({title, content}, event.currentTarget)`; Cancel and success call `close()`, which closes only the form that called it. `src/features/settings/components/name-change-form.tsx` is the pattern.
- A yes/no confirmation opens over Settings; Escape and Cancel close only it (`src/features/settings/components/session/confirm-action-dialog.tsx`).
- A form that shows something once (backup codes, a new token) calls `hold` while its request runs, so leaving can't drop the result unseen. The secret lives only in the form's state, never in a query or mutation cache. Copy sits inside the field's border, not over text (`src/features/settings/components/access-tokens/create-token-form.tsx`).
- A managed list comes first and its setup steps below. The create action sits in the list's heading line, also when the list is empty. Row buttons name their item (`Revoke <name>`).
- Only the list scrolls (`src/features/settings/components/pinned-settings.tsx`). While loading, headings and actions stand over as many rows as the list last had on this device (`src/features/settings/components/list-bones.tsx`).
- The AI tool logos are Simple Icons (CC0), in `src/assets/icons/ai-tools/`.

## Copy

Every text a person reads follows `docs/wording.md` at the repository root.

## Routing and URL state

- Dialog state that Back closes lives in the host route's search schema (close/back rule and test: `docs/browser-and-e2e-testing.md`).
- An opened item (a transaction, a merchant) lives in search: push from another page, `replace` when switching.
- Input limits that reach the URL: one constant for schema and `maxLength` (`BANK_TRANSACTION_SEARCH_MAX_LENGTH`).
- Transactions ignores an address's broken part (`src/features/banking/utils/transaction-address.ts`).
- A renamed search key: the schema reads the old name, and the route strips it with `stripSearchParams` (`src/routes/transactions/index.tsx`), or the router re-applies it.
- Start-up without a saved account checks the session before loading the first page (`src/main.tsx`), so a signed-out browser shows login at once. `App` keeps that answer; it checks again only when the check failed for another reason than being signed out.
- After a session ends by itself, the next login by the same account returns to the page that was open; the first page kept wins until then. The browser tab keeps the account's id from login on, because saved data goes after a day, and at the end the page's address with it (`src/utils/return-page.ts`), never in the login page's address, since an address can hold search text. Logging out by hand forgets it.

## Query caches

- A request's options are defined once with `queryOptions`, in its feature's `api` folder, or in `src/features/banking/api` when several features read it. Refreshing goes by key group (`bankQueryKeys`, `merchantQueryKeys`).
- `invalidateBankDerivedData` (`src/features/banking/api/invalidate-bank-derived-data.ts`) lists every cache derived from bank transactions; a new derived query goes under one of its roots.
- A finished sync marks that data stale only when a connection leaves its in-progress status or its `lastSyncedAt` advances (`hasSyncAdvanced` in `src/features/banking/api/use-get-all-bank-connections.ts`), never on a first read or an unchanged poll. Ingestion finishing does not mean categorization, conversion or matching has.
- Spending's reads on Home and Trends (the figures and the days covered) poll on `HOME_REFRESH_INTERVAL_MS`, since categorization and currency conversion finish with no signal to watch. Other sections have a timer of their own.
- `src/utils/saved-data.ts` alone says whether data is from this page load or within the offline limit; the current account says whose it is; `useCurrentAccountId` keys per-person browser state (the waiting note, unfinished corrections). `src/utils/storage.ts` reads and writes browser storage, which a browser may refuse; only the offline persister writes directly, as its retry drops the oldest view when a save throws.
- A changed reporting currency, from any tab or device, or its amounts becoming ready drops every cached money figure (`resetMoneyFigures`): an old figure kept while new ones load would be added to new ones under the new currency's name. A money response naming another currency, or none, reads the settings again; one that lands during that read is checked once the read is in, since the read may have begun before the change. A read can cache the new currency before a choice's answer arrives, so the chooser checks both the noted and the cached currency.
- Categorize reads under its own root, one key per opening: a changed currency drops those reads, a saved transaction doesn't.
- Aggregates have their own key root (`src/features/banking/api/aggregate-query-keys.ts`). `getQueriesData` on the transaction-list root reads every entry as a page list; grep it and `setQueriesData` before caching another shape under an existing root.
- Writes to a transaction go through `writeTransactions` (`src/features/banking/api/transaction-writes.ts`), one at a time per transaction; reads begun before an answer are read again. The server decides membership and totals.
- `useCurrentAccount` reads only query fields that change with the account: TanStack Query re-renders per field read, so `isFetching` would push the stale account into the router context while navigating.
- `keepPreviousData` is set per query. Where a period label or a total is shown, gate on `isPlaceholderData`, as the Transactions page does (`src/features/transactions/components/transactions-page.tsx`), so old figures never stand under a new label.
- A Transactions filter that reaches the API is a `bankTransactionFilterSchema` field, listed by `BANK_TRANSACTION_FILTER_KEYS` (`src/features/banking/types/bank-transaction.ts`); others miss the request, Clear filters and chips. The Filters count includes the dates and leaves out the search and the order.

## Older parts

- Escape closes only the top dialog. Radix moves its Escape listener to a dialog opened over another one a render late, so in `src/components/ui/responsive-dialog.tsx` the dialog beneath passes an early Escape to the top one. A `ResponsiveDialog` without an `open` prop keeps its open state there for that, and closes when it swaps between dialog and drawer.
- A press while a core layer is open is noted in the capture phase (`src/components/core/page-marks.ts`), so an older dialog beneath stays open once the layer closes.
- Overlays let vaul own drag transforms and release behavior; reduced motion must also switch off vaul's injected styles.
- Radix `ScrollArea` wraps its content in a `display: table` box with `min-width: 100%`. In a grid track with `min-width: auto`, wide content then widens the whole sheet: give the grid `grid-cols-1`, or make that box a block (`[&_[data-radix-scroll-area-viewport]>div]:block!`), and measure the ancestors too. A table that scrolls sideways keeps the table box.
- Changing a part in `src/components/ui`: verify focus return, portals, DOM selectors and animation state attributes.
- A sheet or dialog that opens on a search field focuses its title, not the field (`initialFocus` in `src/components/core/layer.tsx`), so a phone keeps its keyboard closed until the field is tapped.
- `DrawerContent` places a sheet over the on-screen keyboard and clears vaul's stale placement; `repositionInputs` stays on.
- Drawer content hides vaul's `::after` filler, which creates empty scroll space.
- Recharts draws the charts that aren't rebuilt yet: use `ChartContainer` and `ChartTooltip` for the pointer behavior, `ChartSlider` for one-control charts, and explicit `ticks` from `axisTicks` (`src/components/charts/chart-axis.ts`; balance lines `fittedTicks`), never `tickCount`. A `Bar` without a `fill` on it or its `Cell` renders black.
