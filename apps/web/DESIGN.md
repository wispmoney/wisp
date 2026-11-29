# Design System: Wisp

The design system's single document. Product scope is in `PRODUCT.md`; what screens show is in
`docs/product-ui-rules.md`.

The interface is quiet and trustworthy, data-forward, and distinctive through proportion, spacing
and a few deliberate forms, never through effects. A signed-in screen makes the financial state, the
next action and the path to detail obvious first. Never fabricate balances, transactions or sync
outcomes, and label synthetic data as synthetic.

## Brand

### Name and colours

The product is Wisp, store and trade name Wisp Money. Two brand colours:

- **Midnight** `#232B66`: the action colour in the interface (light theme), and the logo's bars.
- **Rose** `#D9577A`: the logo's dot only. Rose never appears in the interface.

### Logo

The mark is the Wisp symbol: three rounded Midnight bars with a floating Rose dot. Bars and dot
share one width, and the gap above the last bar equals the gaps between bars. The wordmark sets
"Wisp" with its letters outlined to paths; the lockups pair it with the symbol, side by side or
stacked. The app shows the symbol alone (`src/assets/logo.tsx`).

On dark and on the Midnight app-icon tile, the bars turn white and the dot stays Rose: the symbol component switches to the reversed
master under the `dark` class, and `favicon.svg` does the same when the device prefers dark.
These are fixed brand colours, not theme roles.

Keep clear space of one bar width all round. The smallest size is 16 px, drawn from the
pixel-snapped 16 px cut (`favicon-16.png`).

Logo files are copied from the approved masters: never redraw, recolour or decorate the mark. The favicons, app icons, maskable icon and apple-touch icon live
in `public/`, listed in `config/app-icons.ts` and wired by `manifest.webmanifest` and
`index.html`. The browser's theme colour is each theme's page background; the manifest sets none
(`docs/pwa.md`).

## Foundations

### Themes

Light, dark and system are first-class; system is the default (`ThemeProvider`), and a device with
no preference gets light. Light is the reference theme for tuning and review; every screen is still
checked in dark, with keyboard focus, reduced motion and narrow widths, before it is finished. `.dark`
sets `color-scheme: dark` so native controls and scrollbars follow.

### Colour

Midnight is for actions only, on cool neutrals; data is drawn in ink. Colour is built in three
layers in `src/index.css`.

**1. Scales.** Raw 12-step colours, both themes' values on `:root`, never used in components; no
Tailwind class reaches them. Grey (cool neutrals) and Midnight follow Radix's custom-palette method
with the Wisp anchors at their nearest steps; green, amber, red and blue are Radix's published
scales, with light step 11 of green, amber and blue darkened slightly so status text clears 4.5:1 on
the cool page. Each step's job follows Radix (backgrounds, fills, borders, solids, text). Category
colours are one fixed colour per category and theme.

**2. Roles**, named by job in Primer's style (`fgColor-*`, `bgColor-*`, `borderColor-*`,
`focus-outlineColor`, `data-*`, `categoryColor-*`). Light values are on `:root`, dark values under
`.dark`; only this layer reads the scales.

Status emphasis fills use step 11 in light, because Radix's step 9 is too light for white text at
body size, so a status colour is one strong value for text, marks and fills.

**3. Utilities.** Tailwind exposes only shadcn's names and our additions in the same style, each
pointing at a role (`src/index.css`, section 3); Tailwind's own palette is cleared, so a part added
with the shadcn tool takes on the Wisp look as installed. Inline styles and SVG attributes read
`var(--color-…)`; a job with no utility gets a role and a utility first. `primary` (Midnight) is
for actions, links and selected values only.

**Contrast.** Every pair the app renders clears WCAG AA in both themes: text 4.5:1, graphics 3:1.
`test/unit/theme-contrast.spec.ts` lists the pairs and checks them against the shipped theme file;
a new pair goes there. Hairlines (`border`) are decorative separation and are not held to 3:1;
anything a person must find to operate uses `input`. `faint` clears 3:1 only on cards, so it marks
decorative icons and never carries text or meaning.

Status is never colour alone: pair direction, sync state, categorisation state or an error with
text, an icon or another cue.

### Charts and categories

Data series use `chart-primary` (ink) and `chart-secondary` (a quiet grey) whose bars carry a 1px
`chart-secondary-edge` outline at 3:1. Heat-table cells tint 5–45% of `chart-heat` behind their
amount (ink on light, a dimmer grey on dark so light text stays readable). Midnight marks only a
selected period or an action, never a data series.

In bars are `success`, Out bars `chart-primary`.

Each category keeps one colour and icon everywhere, from
`src/features/banking/utils/bank-transaction-category-meta.ts`: colours stay clearly apart and no
category borrows a navigation icon (`test/unit/category-colours.spec.ts`). The category label, its source (`Suggested by AI` or `Manual`) and pending or failed status are
always text as well.

### Typography

Inter is the product typeface, self-hosted as a variable font at weights 100–900. UI copy, headings
and money use Inter; the system monospace stack is only for identifiers such as IP addresses and
error codes.

The named styles are utilities in `src/index.css`, so a change there reaches every use; the page is
set in body. Use them rather than size and weight classes, and add no sizes outside this scale.

| Utility | Use |
| --- | --- |
| `text-page-title` | One per page (error and auth pages too), and a dialog that stands in for a page |
| `text-section-title` | Dialog and drawer titles, detail views |
| `text-card-title` | Card and group headings, empty and error states |
| `text-body` | Primary copy: row titles and amounts, menu items, navigation, field values |
| `text-body-small` | Muted descriptions and second lines, badges, button and segment labels, tooltips |
| `text-label` | Metadata, field labels, table headings, compact status |
| `text-caption` | Fixed-space labels: tabs, axis ticks, flag codes |
| `numeric` | Amounts and rates, so digits line up |

Typed text is 16px below `md` (`text-base md:text-body`), because iOS zooms into smaller fields.
Headline figures (a balance, a transaction's amount) are `numeric` display sizes set where drawn.

### Spacing and layout

Spacing is Tailwind's 4px scale: card padding 16px (`p-4`), cards 12px apart (`gap-3`), columns
inside a card 16px apart (`gap-4`). Every heading: description 2px under, content
12px below, a side action overhanging.

The shell (Navigation) puts a ~`80rem` content column beside the sidebar, or under a phone header
above a tab bar; Settings sections use a ~`40rem` column. From `md` up the page reserves the scrollbar's
gutter, so the column stays put. Page titles start at the column's top.
Responsive behaviour is structural, not scaled: tables scroll or become rows; nothing needs hover.

Controls are 32px tall; phone and coarse-pointer targets are at least 44px
(`max-sm:min-h-11 pointer-coarse:min-h-11`, with `min-w-11` where they can be narrow).

The financial record is the subject: no decorative headers, tile mosaics or hero space.

### Shape

Corners are small (`--radius` is 8px): `rounded-lg` for cards, grouped lists, dialogs, drawer tops
and toasts; `rounded-md` for controls, menus, popovers, tooltips and alerts; `rounded-sm` for
segments, menu items and checkboxes; `rounded-full` for badges, avatars and leading tiles. Borders
are 1px hairlines (`border`); a control's boundary uses `input`.

### Elevation

Flat tonal layering: page, surfaces, sunk areas, hairlines. Cards have no shadow; overlays and
chart tips may lift (`shadow-sm` to `shadow-lg`). Modal backdrops use `scrim` (60% light, 85% dark).
No glow, glass or nested shadows.

### Motion

Motion is brief (about 150–300 ms), subtle and reduced-motion aware; never animate financial values
continuously. Overlays animate with `.overlay-motion`, presses with `.press-feedback`; both switch off
under `prefers-reduced-motion`.

### Icons

Lucide icons, 16px in controls. A meaningful icon has a text equivalent; a decorative one is
`aria-hidden`.

### Enforcement

- **Lint** (`eslint-rules/design.js`, `eslint.config.js`): design/tokens refuses raw colours and px
  or rem arbitrary values (`text-[13px]`) in component source; use a role, a scale step or
  `--spacing(n)`. Relative values (`90dvh`, `8em`), `var(--…)` and 1px pass. design/bans refuses
  focus rings, a text colour on a destructive fill, backdrop blur and gradient backgrounds. An
  exception is `// eslint-disable-next-line design/tokens -- <why>`; every disable gives its reason.
- **Contrast and categories:** `test/unit/theme-contrast.spec.ts` and
  `test/unit/category-colours.spec.ts`.
- **Layout:** `test/e2e/home/layout.spec.ts` (Home, Insights, shell),
  `test/e2e/recurring/layout.spec.ts` and `test/e2e/settings/layout.spec.ts`: 1440 to 320px, both
  themes, demo and worst-case data.

## Components

Shared parts are shadcn parts in `src/components/ui`, restyled only through the utilities and sizes
above; own components exist only for domain parts. A part's variants and sizes live in its file; add
one there with its use, never as a per-call override.

**Focus.** Every interactive control shows the same focus indicator on `:focus-visible`: a solid 2px
outline in `ring`, offset 2px (`outline-2 outline-offset-2 outline-ring`). Where the control fills
its container (nav tabs, rows, joined segments), the outline sits inside instead
(`-outline-offset-2`). Outlines, not box-shadow rings, because they survive forced-colours mode.

### Buttons

`Button` labels are specific ("Connect a bank", "Reconnect"). `default` is the view's one primary
action, in Midnight; `outline` serves secondary, row and empty-state actions; `secondary` is a quiet
filled action beside a primary one; `ghost` serves toolbar and dismiss actions; `link` is an inline
action inside text; `destructive` confirms a destructive action and keeps its own label colour. An
`icon` button always has an `aria-label`. Every size grows to 44px on phones and coarse pointers.

`TextAction` (`src/components/shared/text-action.tsx`) is the `sm` ghost button in `primary` text
for "All" and "Open in Transactions". Pending states pair motion with text.

### Toggles and segmented controls

Pick-one buttons are a `ToggleGroup`; chosen preview tiles add a 2px `primary` edge. Separate
segments (interval, bills or income) are `outline` `sm` buttons, `secondary` when chosen.

### Cards and grouped surfaces

`Card` has no shadow or padding of its own; content uses `p-4` with a `text-card-title` heading, and
a table card insets its header and first column 16px instead. Grouped lists (settings, a day's
transactions) are one `rounded-lg` bordered list of `divide-y` rows; one long feed (Transactions)
runs them edge to edge on phones. A card is one record; never nest cards or build statistic-tile
collections.

### Inputs and fields

Inputs and select triggers match the control height. Errors are a plain-language destructive
`FormMessage`.

### Tables and transaction rows

Quiet `text-label` headers, dividers, right-aligned `numeric` amounts. Long descriptions truncate
where the row opens the full view; dialog selection rows wrap, keeping similar names distinct.
Navigating rows show keyboard focus.

Every transaction and recurring row starts with a round tile: the merchant's logo, else the category
glyph, in the category's colour on its tile (or brand colours on the `bank-logo-plate`). Transfers,
exchanges, uncategorised rows, accounts, imports and empty states use the neutral
`transaction-tile`. The shared row is a `text-body` title over a muted `text-body-small` line whose
category stays whole while the account yields; a wrapping selection row grows only for its
description. Logo loading: `docs/frontend-conventions.md`. No per-merchant exceptions; logos are
display only.

Bank artwork keeps its original colours on the `bank-logo-plate`, a light plate in both themes.

### Overlays

`ResponsiveDialog` is a `Dialog` on desktop (`side`: right `Sheet`) and a bottom `Drawer` on phones.
One control closes it (`dismiss`): Cancel beside the confirm button, or only a corner × labelled
Close when there is nothing to confirm; a stepped sheet's × leaves it, a step's Cancel goes back.
Escape, clicking outside and swiping down close any overlay; every bottom overlay is a `Drawer`, so
it drags. One by one fills a phone (a dialog from `lg`); outside taps close questions.

Details rails from `lg`, at their address: Transactions a full-height panel narrowing the list
(`Drawer` below), Recurring a `card` (`ResponsiveDialog` below).

### Badges

`Badge` is a pill beside a name: `secondary` for neutral facts (a price range), `outline` tinted
with a status colour for attention (late), `default` and `destructive` filled.

### Alerts

An inline message about the thing it sits in (a refused import, a failed save) is an `Alert`
(`src/components/ui/alert.tsx`), never a hand-styled box or bare red text.

- **Variants.** `default` explains or offers a next step; `warning` is attention that is not a
  failure; `destructive` is a refusal or a failed operation. Text stays foreground and muted; the
  glyph and the edge carry the tone.
- **Glyph.** Names the subject (`FileX` a refused file, `Clock` consent ending, `CloudOff` a failed
  load), not the tone alone.
- **Announcing.** `role='alert'` for a message that appears in answer to the user, `role='status'`
  for a quiet update, none for a notice present from the start.
- A message about one field stays on the field; a failed list or section load is a `StateMessage`.

### Toasts and skeletons

Toasts are Sonner, following the in-app theme; status toasts take that status's `-muted` field and
colour. A `Skeleton` is sized as what it stands in for (Patterns).

## Patterns

### Status, loading and feedback

Top loading bar for route and data progress, skeletons for known shapes. A skeleton keeps its section's loaded size and labels; each section fills in on its own, so
nothing moves. An inline control whose
result shows where it was edited confirms in place (its own pending state and status line); toasts
carry failures, saves finished after a dialog closed, and outcomes the screen does not show. They
stack collapsed and use the library's default lifetime. Distinct states get distinct copy; never
imply data changed before the server confirms it. Which outcome gets an alert, a toast or neither:
`docs/frontend-conventions.md`.

### Empty and error states

Empty, not-found and failed loads use `StateMessage` (`src/components/shared/state-message.tsx`),
left-aligned like the record it stands in for: a round tile, a title, a muted description, an
optional detail line and the next action. Never centre the state or float a large icon on its own.

- **Tile.** Empty and not-found states use the leading transaction tile, as in the ledger rows; a
  failed load uses `destructive`. The glyph names the state (`CloudOff` for a server failure,
  `WifiOff` offline, `SearchX` no match, `FileQuestion` not found, the feature's own glyph for
  nothing yet), never the action; the rotate glyph belongs on Try again.
- **Sizes.** `page` replaces a list or page as its own card. `section` sits inside a card or dialog
  without a frame, at the section's loaded height. A one-line gap in a list stays plain muted text.
- **Detail.** A failed load adds one monospace line with the status code (or "No response") and the
  time it failed: `503 · 14:02`. The 404 page shows `404 · <path>`.
- **Failed loads.** `LoadErrorState` derives the glyph, description and detail from the error and
  says "You're offline" when the device is. Try again hands back to the skeleton, or shows "Trying
  again…" while it waits for the connection. Extra ways out follow as ghost buttons.
- **Actions.** Outline buttons by default; a ghost button for a second, wider way out (Search all
  dates). The primary button appears only when the state carries the page's only action (Connect a
  bank, Create token).
- **First run.** A list's nothing-yet state may show three static, fading rows in the row shape
  (`previewRows`), hidden from assistive technology and never pulsing.

### Navigation

Navigation is a quiet index without breadcrumbs; the title and active item say where you are.
Pages: `/`, `/transactions`, `/insights` (with `categories/<key>`, `months/<YYYY-MM>`), `/recurring`,
`/accounts`, `/settings/<section>`; old `/bank-connections` and `/bank-transactions` redirect with
their query.

- **Desktop (`md` up):** the shadcn `Sidebar`, collapsing to icons (kept per device; always icons
  below 1024px). Top: logo, collapse button, Add data in `primary`. Then the pages, and Plan dimmed,
  marked "Coming soon". Bottom: the name and email, truncated, and the Settings gear.
- **Phones:** a sticky header with the logo, Add data (+) and Settings (gear), and a bottom bar of
  four tabs (Home, Transactions, Insights, Accounts), padded for the safe area. Toasts sit above it.
  Settings and sub-pages show back and a centred title, with month arrows beside a month. Settings'
  back returns where it was opened.
- **Badges:** the count to check on Transactions (`99+` above 99), a `warning` dot on Accounts for
  a bank that needs attention; the link's name says what each means.

Settings sections (`src/features/settings/sections.ts`) have addresses and sit in labelled groups
(Account, App), then red Log out. `/settings` opens Profile on desktop.

### Settings lists and forms

Settings are grouped rows under a `text-card-title` heading, a medium label over a muted value; the
whole row is the target: `SettingsRowButton` opens an overlay, `SettingsSwitchRow` toggles in place;
Log out and Delete account are `destructive` text rows without a chevron. Account deletion is its
own group. Appearance tiles preview each theme (a phone on phones) and logo style, tinted when
chosen.

## Writing

Wording follows `docs/product-ui-rules.md` and `docs/frontend-conventions.md`. Empty and error
titles say what failed, in sentence case with no final period ("Couldn't load transactions");
descriptions give the cause in plain words and never reassure about what obviously did not change. A
filtered-empty state quotes the search and points at the filter chips.
