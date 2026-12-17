# Frontend conventions

How frontend code is written: rules the code follows but does not state. What screens show is in `PRODUCT.md`, how they look and behave in `DESIGN.md`. Formatting, lint and type settings live in `.prettierrc`, `eslint.config.js` and `tsconfig.app.json`.

## Components

- Wisp owns every component and there is one per job. A screen that needs something new extends the component or adds a variant in its file, never a one-off override at the place of use. A change to a component applies to every screen that uses it.
- Base UI supplies behaviour only: focus, dismissal, keyboard and positioning. Only Wisp's components import it, never a screen.
- Every colour, size, space, corner, shadow and duration is a named value from `src/index.css`.
- A component arrives with all its states on the catalogue page and its expected measurements, in the same change.
- A phone sheet and a desktop panel or popover render the same content component. Unfinished input lives above both, so crossing 1000 px keeps it, and is dropped when the signed-in person changes.
- Parts in `src/components/ui` built on Radix, vaul, cmdk or sonner serve screens that aren't rebuilt yet. Don't use them in new work, and delete each with its last user. Their traps are under "Older parts" below.

## Feedback: one message per event

Each outcome is reported once: an `Alert`, a toast, or neither. Never both.

- Errors: an `Alert` when the surface the failure belongs to stays open and is where the retry happens (a dialog, form, page or import step). A toast when that surface has closed or never existed (inline edits, background saves, a dialog that closed while saving). A row that failed may carry its own short line instead of a toast when the line says which row failed.
- Failures the `api` wrapper (`src/utils/api.ts`) already toasted get no `Alert` or toast at the call site: check `wasToasted(error)` and leave the control ready to retry. A loading toast goes through `toastRequest` (`src/utils/toast-request.ts`). A write Wisp makes without a user action passes `quiet: true`, so it throws without the wrapper's toast. A rate-limited read is reported where it failed; a read an action awaits (`fetchQuery`) gets the toast (`src/query-client.ts`) unless it passes `meta: {background: true}`.
- Warnings: an `Alert` for a lasting state that needs action (a bank needing attention). A toast only for a passing condition with no place on screen (offline storage unavailable, keep Wisp open until logout is confirmed).
- Info: neither by default. A toast only to explain a redirect (email already verified, log in to finish).
- Success: neither when the screen shows the result where it was made. A toast for outcomes the screen does not show: email sent, session logged out, effects elsewhere, saves that can finish after a dialog closes.
- Retry copy says what failed and "Try again", without "Please".
- A write shows as saved once the server confirms it. Refreshing the rest is separate and may fail on its own without calling the save failed. After a lost connection, find out whether the write arrived before offering another try.
- An edit whose result shows where it was made (category select, inline fields) shows progress and outcome on the control and its status line.
- A flow that can fail asserts its failure message appears exactly once.
- One corrected transaction offers Undo in its open details, without a toast. A bulk edit offers it in a toast and then in the Transactions menu. Every other reversible choice (hide, unlink, dismiss) also needs a lasting way back on the affected row (for a hidden account, its page).
- Stepped sheets use `StepFrame` (`src/components/shared/step-frame.tsx`). The Add data sheet loads on first use, then stays mounted.

## Merchant logo tiles

- Use `MerchantLogoTile` for leading transaction and recurring tiles, including category and activity fallbacks.
- The tile loads `/mask-v3` as an ordinary `img` without `crossOrigin` (CSS masks would drop the API cookies) and tints it with an SVG `SourceAlpha` filter whose `floodColor` references a theme variable (the category's colour or `--color-transaction-tile-foreground`); inherited `currentColor` leaves WebKit's tint stale after a theme change. Keep SVG definitions zero-sized and out of layout.
- With Brand colours chosen in Appearance (`src/hooks/use-merchant-logo-style.ts`, kept per device like the theme), the tile loads the original instead, unfiltered on the `bank-logo-plate`. Every tile and Insights' merchant donut read it live.
- Missing or failed images show the fallback glyph. Failure state is keyed to the full source URL so a new version can recover. Never fall back from a mask to the original or add merchant-specific artwork rules.

## Phone layouts

- On an upright Android phone, Wisp draws edge to edge (`src/utils/edge-to-edge.ts`), so the phone reports the strip under its gesture bar as `env(safe-area-inset-bottom)` instead of painting it light. Held sideways it does not, since an installed app drawn edge to edge would also run under the camera cutout on the screen's side. Anything fixed to the bottom of a phone screen pads with that inset. iPhones keep the default and fill the home-indicator strip with the page background.
- Touch targets inside composite controls still need 44px on phones (`max-sm:h-12` on the token field).
- Phones cannot hover: no information only in a `title` tooltip.
- Calendar days fill their seven-column cells on narrow phones; do not force seven 44px columns into a 320px viewport.
- Ordinary dialogs and drawers scroll all their content once the window is too short. A dialog that scrolls its own parts (a fixed header over a scrolling body) passes `ownScroll`.

## Scrolling and secondary disclosures

- Use the shared `ScrollArea` for scrollable content, the content card included: a gutterless bar for a mouse, a native scroller on touch screens (`pointer: coarse`). Signed in, the shell scrolls, never the window; on phones `src/components/shared/layout/phone-frame.tsx` holds what stays put. Native scrollers also stay for a full-screen phone sheet (Categorize), and a list in a vaul drawer, which tells scroll from swipe only natively. Don't add `::-webkit-scrollbar` rules: they make macOS Safari's overlay scrollbar permanent.
- A content-sized dialog with a maximum height constrains its ScrollArea with a `minmax(0,1fr)` grid row. Verify real wheel and touch scrolling reach the final action.
- A long list asks for its next rows before the end comes into view, and shows a failed later page with a way to try again at its end. A failed first page shows the list's own error state. Lists not rebuilt yet end in `LoadMore` (`src/components/shared/load-more.tsx`).
- A long picker on a phone is one sheet with the likely value chosen. Never focus a search field by itself on a touch screen. Weeks start on Monday.
- Optional columns keep their grid track: an empty cell keeps the next column at the same x in every row.
- Hoverable list rows run to their card's edges: the card has no padding (`overflow-hidden p-0`) and its heading and rows pad 16px (`px-4`), so hover fills the row.

## Interaction feedback and motion

- Vibration follows `DESIGN.md` (Motion, vibration and sound). A device that can't or won't vibrate never blocks the action.
- Navigation, lists and financial values get no decorative entry motion, except a phone tab's arrival icon motion (under 0.3s; none with reduced motion).

## Charts

- A chart is drawn as Wisp's own SVG. Reading it with a finger, mouse or keys sends no request and adds no history entry; opening the transactions does.
- Touch reading begins with a brief hold or a sideways drag, so the page still scrolls and pinch-zooms. Letting go never navigates.
- A link from a figure carries its accounts, dates and spending rule, and doesn't change after it is shown.

## Settings

- Settings is a dialog over a page (`src/features/settings/utils/settings-address.ts`). `/settings/<section>` redirects to the page underneath with `?settings=<section>`, masked so the address bar keeps the first form. That page is the one the person was on, or Home on a fresh arrival.
- Opening adds a history entry, so Back closes it; switching sections replaces it. Links stay plain `<Link to='/settings/<section>'>`. Sections are registered in `src/features/settings/sections.ts`; unshipped ones aren't listed, announced ones show as disabled "Coming soon" rows.
- A form replaces its section's content through `useSettingsForm().open({title, content}, event.currentTarget)`; Cancel and success call `close()`, which closes only the form that called it. `src/features/settings/components/name-change-form.tsx` is the pattern.
- A yes/no confirmation opens over Settings, and Escape and Cancel close only it (`src/features/settings/components/session/confirm-action-dialog.tsx`).
- A form that shows something once (backup codes, a new token) calls `hold` while its request runs, so leaving can't drop the result unseen. The secret lives only in the form's state, never in a query or mutation cache. Copy sits inside the field's border, never over the text (`src/features/settings/components/access-tokens/create-token-form.tsx`).
- A managed list comes first and its setup steps below. The create action sits in the list's heading line, so it exists when the list is empty. Repeated row buttons name their item (`Revoke <name>`).
- Only the list scrolls (`src/features/settings/components/pinned-settings.tsx`). While loading, headings and actions show at once over as many rows as the list last had on this device (`src/features/settings/components/list-bones.tsx`).
- The AI tool logos are Simple Icons (CC0), in `src/assets/icons/ai-tools/`.

## Copy

- Name a feature by its use and an item by convention (tab `Integrations`, item `Access tokens`). Explain the use once on the page; keep dialogs about the item.
- Never name Wisp's bank-data, AI or logo providers in UI copy, except the registered provider in `src/components/shared/bank-connection-line.tsx`, and the privacy notice. Do not name Wisp itself in descriptions ("Bills and income found in your history"). The user's own banks, export formats and AI tools may be named.
- No setup snippets that need a local checkout path.
- When something is briefly busy or failed for a moment, say what the user can do, not which internal process is busy ("Wisp is busy right now", not "Other files are being imported"). Say "Try again in a moment." for a short wait; name a duration only when the server gives a real one (`formatRetryAfter`).
- One name per thing, in the UI, API messages, emails and AI tool text; the root `GLOSSARY.md` lists domain terms and the words they avoid. UI words: log in and log out (never sign in), Try again (never Retry), Too many requests, Choose (never Pick), Delete for what can't be undone.
- Errors may name Wisp as the actor ("Wisp couldn't read this file"); other lines drop it ("Converting amounts, which can take a minute."). Failures read "Couldn't …", not "Unable to" or "could not be …".
- One idea per sentence; no dashes or parentheses as punctuation, colons joining sentences, or filler ("manually").
- Both apps' lint and CI's email check run `.github/scripts/copy-lint.mjs`: straight quotes, "…" as one character ("Saving…"), no "Please try again", and none of its `TERMS`. A newly settled name goes into `TERMS` with this list or the glossary.

## Routing and URL state

- Dialog state that Back closes lives in the host route's search schema (close/back rule and test: `docs/browser-and-e2e-testing.md`).
- An opened item (a transaction, a merchant) lives in the search: a push from another page, `replace` when switching items.
- Input limits that reach the URL use one exported constant for the schema and the input's `maxLength` (`BANK_TRANSACTION_SEARCH_MAX_LENGTH`).
- A renamed search key: the schema reads the old name, and the route strips it with `stripSearchParams` (`src/routes/transactions/index.tsx`), or the router re-applies it.

## Query caches

- `invalidateBankDerivedData` (`src/features/banking/api/invalidate-bank-derived-data.ts`) lists every cache derived from bank transactions; a new derived query goes under one of its roots.
- A finished sync marks that data stale only when a connection leaves its in-progress status or its `lastSyncedAt` advances (`hasSyncAdvanced` in `src/features/banking/api/use-get-all-bank-connections.ts`), never on a first read or an unchanged poll. Ingestion finishing does not mean categorization, conversion or matching has.
- Aggregates have their own key root (`src/features/banking/api/aggregate-query-keys.ts`). `getQueriesData` on the transaction-list root reads every entry as a page list; grep it and `setQueriesData` before caching another shape under an existing root.
- A mutation that changes a server-filtered field can patch cached lists for an immediate result, then invalidates the derived data, since the server decides membership and totals (`src/features/banking/api/use-update-bank-transaction-category.ts`).
- `keepPreviousData` is set per query. Where a period label or a total is shown, gate on `isPlaceholderData`, as the Transactions page does (`src/routes/transactions/index.tsx`), so old figures never stand under a new label.
- A Transactions filter that reaches the API is an entry in `BANK_TRANSACTION_FILTER_KEYS` (`src/features/banking/types/bank-transaction.ts`); a param outside misses the request, Clear filters and chips. The menu counts only `TRANSACTION_FILTERS`.

## Older parts

For screens that still use them.

- Toasts must stay clickable over modals: `src/components/ui/sonner.tsx` and `src/utils/keep-open-for-toasts.ts` each hold half of that; keep both.
- When a hook changes which `sonner` methods it calls, update the `sonner` stub in hook-harness specs (see `docs/e2e-helpers.md`).
- Escape closes only the top dialog. Radix moves its Escape listener to a dialog opened over another one a render late, so `src/components/ui/responsive-dialog.tsx` makes the dialog beneath pass an early Escape to the top one instead of closing both. A `ResponsiveDialog` without an `open` prop keeps its open state there for that, and closes when it swaps between dialog and drawer.
- Overlays let vaul own drag transforms and release behavior; reduced motion must also switch off vaul's injected styles.
- Radix `ScrollArea` wraps its content in a `display: table` box with `min-width: 100%`. Inside a grid track with the default `min-width: auto`, wide content then widens the whole sheet; give the grid `grid-cols-1`, or make that box a block (`[&_[data-radix-scroll-area-viewport]>div]:block!`) where the content should keep the scroller's width, and measure the ancestors, not only the scrolled element. A table that scrolls sideways keeps the table box.
- Changing a part in `src/components/ui`: verify focus return, portals, DOM selectors and animation state attributes.
- `DrawerContent` places a sheet over the on-screen keyboard and clears vaul's stale placement; `repositionInputs` stays on.
- Drawer content hides vaul's below-sheet `::after` filler, which otherwise creates empty scroll space.
- Recharts: use `ChartContainer` and `ChartTooltip` for the pointer behavior, `ChartSlider` for one-control charts, and explicit `ticks` from `axisTicks` (`src/features/dashboard/utils/chart-axis.ts`; balance lines `fittedTicks`), never `tickCount`. A `Bar` without a `fill` on it or its `Cell` renders black.
