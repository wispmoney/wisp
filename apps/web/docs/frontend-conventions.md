# Frontend conventions

UI rules that the code follows but does not state. Anything visual (colours, type, sizes, components, patterns) is in `DESIGN.md`; read it before any UI change. Formatting, lint and type settings live in `.prettierrc`, `eslint.config.js` and `tsconfig.app.json`; don't copy them here.

## Feedback: one message per event

Each outcome is reported once: an `Alert`, a toast, or neither. Never both.

- Errors: an `Alert` when the surface the failure belongs to stays open and is where the retry happens (a dialog, form, page or import step). A toast when that surface has closed or never existed (inline edits, background saves, a dialog that closed while saving). A row that failed may carry its own short line instead of a toast when the line says which row failed.
- Failures the `api` wrapper (`src/utils/api.ts`) already toasted get no `Alert` or toast at the call site: check `wasToasted(error)` and leave the control ready to retry. A loading toast goes through `toastRequest` (`src/utils/toast-request.ts`). A write Wisp makes without a user action passes `quiet: true`, so it throws without the wrapper's toast. A rate-limited read is reported where it failed; a read an action awaits (`fetchQuery`) gets the toast (`src/query-client.ts`) unless it passes `meta: {background: true}`.
- Warnings: an `Alert` for a lasting state that needs action (a bank needing attention). A toast only for a passing condition with no place on screen (offline storage unavailable, keep Wisp open until logout is confirmed).
- Info: neither by default. A toast only to explain a redirect (email already verified, log in to finish).
- Success: neither when the screen shows the result where it was made. A toast for outcomes the screen does not show: email sent, session logged out, effects elsewhere, saves that can finish after a dialog closes.
- Retry copy says what failed and "Try again", without "Please".
- An edit whose result shows where it was made (category select, inline fields) shows progress and outcome on the control and its status line.
- A flow that can fail asserts its failure message appears exactly once.
- A toast Undo is a shortcut only. Every reversible choice (hide, unlink, dismiss) also needs a persistent way back on the affected row (for a hidden account, its page).
- Toasts must stay clickable over modals: `src/components/ui/sonner.tsx` and `src/utils/keep-open-for-toasts.ts` each hold half of that; keep both.
- Stepped sheets use `StepFrame` (`src/components/shared/step-frame.tsx`). The Add data sheet loads on first use, then stays mounted.

## Merchant logo tiles

- Use `MerchantLogoTile` for leading transaction and recurring tiles, including category and activity fallbacks (which tile takes which colour: `DESIGN.md`, Tables and transaction rows).
- The tile loads `/mask-v3` as an ordinary `img` without `crossOrigin` (CSS masks would drop the API cookies) and tints it with an SVG `SourceAlpha` filter whose `floodColor` references a theme variable (the category's colour or `--color-transaction-tile-foreground`); inherited `currentColor` leaves WebKit's tint stale after a theme change. Keep SVG definitions zero-sized and out of layout.
- With Brand colours chosen in Appearance (`src/hooks/use-merchant-logo-style.ts`, kept per device like the theme), the tile loads the original instead, unfiltered on the `bank-logo-plate`. Every tile and Insights' merchant donut read it live.
- Missing or failed images show the fallback glyph. Failure state is keyed to the full source URL so a new version can recover. Never fall back from a mask to the original or add merchant-specific artwork rules.

## Phone layouts

- On an upright Android phone, Wisp draws edge to edge (`src/utils/edge-to-edge.ts`), so the phone reports the strip under its gesture bar as `env(safe-area-inset-bottom)` instead of painting it light. Held sideways it does not: an installed app would then also run under the side camera cutout. Anything fixed to the bottom of a phone screen pads with that inset. iPhones keep the default and fill the home-indicator strip with the page background.
- Touch targets inside composite controls still need 44px on phones (`max-sm:h-12` on the token field).
- Phones cannot hover: no information only in a `title` tooltip.
- Calendar days fill their seven-column cells on narrow phones; do not force seven 44px columns into a 320px viewport.
- Ordinary dialogs and drawers scroll all their content once the window is too short. A dialog that scrolls its own parts (a fixed header over a scrolling body) passes `ownScroll`. Drawer content hides vaul's below-sheet `::after` filler, which otherwise creates empty scroll space.
- A sheet or dialog that opens on a search field focuses itself, not the field (`focusSheetNotSearch` in `src/components/shared/filter-menu.tsx`), so a phone keeps its keyboard closed until the field is tapped. The bank picker in file import relies on its host doing this.
- Escape closes only the top dialog. Radix moves its Escape listener to a dialog opened over another one a render late, so `src/components/ui/responsive-dialog.tsx` makes the dialog beneath pass an early Escape to the top one instead of closing both. A `ResponsiveDialog` without an `open` prop keeps its open state there for that, and closes when it swaps between dialog and drawer.

## Scrolling and secondary disclosures

- Use the shared `ScrollArea` for scrollable content, the content card included: a gutterless bar for a mouse, a native scroller on touch screens (`pointer: coarse`). Signed in, the shell scrolls, never the window; on phones `src/components/shared/layout/phone-frame.tsx` holds what stays put. Native scrollers also stay for a full-screen phone sheet (Categorize), and a list in a vaul drawer, which tells scroll from swipe only natively. Don't add `::-webkit-scrollbar` rules: they make macOS Safari's overlay scrollbar permanent.
- A content-sized dialog with a maximum height constrains its ScrollArea with a `minmax(0,1fr)` grid row. Verify real wheel and touch scrolling reach the final action.
- Secondary folds: a ghost Button with a leading chevron; a full-width row in a details panel or a list section's heading.
- A paged list ends in `LoadMore` (`src/components/shared/load-more.tsx`), which also reports a failed later page; a failed first page shows the list's own error state.
- Hoverable list rows run to their card's edges: the card has no padding (`overflow-hidden p-0`) and its heading and rows pad 16px (`px-4`), so hover fills the row.

## Interaction feedback and motion

- Haptics are only for a committed touch selection in Select and Command, never for every Button or overlay opening; unsupported or restricted vibration never blocks the action.
- Overlays let vaul own drag transforms and release behavior; reduced motion must also switch off vaul's injected styles.
- Navigation, lists and financial values get no decorative entry motion, except a phone tab's arrival icon motion (under 0.3s; none with reduced motion).
- The tab-icon motion in `src/index.css` picks each icon's paths by their order, so a Lucide update that reorders them breaks it: check the motion after one.

## Charts

Use `ChartContainer` and `ChartTooltip` for the shared pointer behavior: touch inspection begins
with a brief hold or a horizontal drag, so the page still scrolls and
pinch-zooms. A tap runs the click action (a balance line pins the point offering it);
releasing inspection never navigates. Safari has no Vibration API, so period-change haptics are
optional. Keep exact values and actions available through the chart's accessible table (a donut: its list).

Value axes take their ticks from `axisTicks` (`src/features/dashboard/utils/chart-axis.ts`; balance lines `fittedTicks`),
passed as explicit `ticks` rather than `tickCount`. A Recharts `Bar` has no default fill: a `Cell`
without `fill` takes the bar's, and with neither the bar renders black.

One-control charts use `ChartSlider`: Home's pace line, and Cash flow's bars under 44px wide (wider: links).

## Copy

Every text a person reads follows `docs/wording.md` at the repository root.

## Routing and URL state

- Dialog state that Back closes lives in the host route's search schema (close/back rule and test: `docs/browser-and-e2e-testing.md`).
- A rail's opened item (the Insights merchant) lives in the search with `replace` (from another page, a push): beside the content from `lg`, else a `Sheet` (`Drawer` on phones).
- Input limits that reach the URL: one constant for schema and `maxLength` (`BANK_TRANSACTION_SEARCH_MAX_LENGTH`).
- Transactions ignores an address's broken part (`src/features/banking/utils/transaction-address.ts`).
- A renamed search key: the schema reads the old name, and the route strips it with `stripSearchParams` (`src/routes/transactions/index.tsx`), or the router re-applies it.
- Start-up without a saved account checks the session before loading the first page (`src/main.tsx`), so a signed-out browser shows login at once; any other answer is dropped and `App` checks again, as with a saved account.

## Query caches

- `invalidateBankDerivedData` (`src/features/banking/api/invalidate-bank-derived-data.ts`) lists every cache derived from bank transactions; a new derived query goes under one of its roots.
- A finished sync marks that data stale only when a connection leaves its in-progress status or its `lastSyncedAt` advances (`hasSyncAdvanced` in `src/features/banking/api/use-get-all-bank-connections.ts`), never on a first read or an unchanged poll. Ingestion finishing does not mean categorization, conversion or matching has.
- Home's figures poll on `HOME_REFRESH_INTERVAL_MS`, since categorization and currency conversion finish with no signal the browser can watch.
- `src/utils/saved-data.ts` alone says whether data is from this page load or within the offline limit; the current account says whose it is; `useCurrentAccountId` keys per-person browser state (the waiting note, unfinished corrections). `src/utils/storage.ts` reads and writes browser storage, which a browser may refuse; only the offline persister writes directly, as its retry drops the oldest view when a save throws.
- A changed reporting currency, from any tab or device, or its amounts becoming ready drops every cached money figure (`resetMoneyFigures`): an old figure kept while new ones load would be added to new ones under the new currency's name. A money response naming another currency, or none, reads the settings again; one that lands during that read is checked once the read is in, since the read may have begun before the change. A read can cache the new currency before a choice's answer arrives, so the chooser checks both the noted and the cached currency.
- Aggregates have their own key root (`src/features/banking/api/aggregate-query-keys.ts`). `getQueriesData` on the transaction-list root reads every entry as a page list; grep it and `setQueriesData` before caching another shape under an existing root.
- A mutation that changes a server-filtered field can patch cached lists for an immediate result, then invalidates the derived data, since the server decides membership and totals (`src/features/banking/api/use-update-bank-transaction-category.ts`).
- `useCurrentAccount` reads only query fields that change with the account: TanStack Query re-renders per field read, so `isFetching` would push the stale account into the router context while navigating.
- `keepPreviousData` is set per query. Where a period label or a total is shown, gate on `isPlaceholderData` (`src/routes/transactions/index.tsx`), so old figures never stand under a new label.
- A Transactions filter that reaches the API is a `bankTransactionFilterSchema` field, listed by `BANK_TRANSACTION_FILTER_KEYS` (`src/features/banking/types/bank-transaction.ts`); others miss the request, Clear filters and chips. The menu counts only `TRANSACTION_FILTERS`.

## Library traps

- Radix `ScrollArea` wraps its content in a `display: table` box with `min-width: 100%`. Inside a grid track with the default `min-width: auto`, wide content then widens the whole sheet; give the grid `grid-cols-1`, or make that box a block (`[&_[data-radix-scroll-area-viewport]>div]:block!`) where the content should keep the scroller's width, and measure the ancestors, not only the scrolled element. A table that scrolls sideways keeps the table box.
- Changing a part in `src/components/ui`: verify focus return, portals, DOM selectors and animation state attributes.
- `DrawerContent` places a sheet over the on-screen keyboard and clears vaul's stale placement; `repositionInputs` stays on.
