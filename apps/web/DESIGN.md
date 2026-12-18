# Design System: Wisp

The design system's single document. Product scope is in `PRODUCT.md`; what screens show is in
`docs/product-ui-rules.md`.

The interface is quiet and trustworthy, data-forward, and distinctive through proportion, spacing
and a few deliberate forms, never through effects. A signed-in screen makes the financial state, the
next action and the path to detail obvious first. Never fabricate balances, transactions or sync
outcomes, and label synthetic data as synthetic.

## Brand

### Name and colours

The product is Wisp, store and trade name Wisp Money. The brand colours:

- **Midnight** `#232B66`: the action colour in the interface (light theme), and the logo's front
  strips and wordmark.
- **Dusky** `#9E4672`, logo only: the back strips on light.
- **Blush** `#F1CCD8` and **Rose** `#D9577A`, logo only: front and back strips on dark and on the
  Midnight app-icon tile.

### Logo

The mark is a ribbon W: two wide downstrokes over two narrower upstrokes, the last upstroke split
at its top end. The wordmark sets "wisp" in Manrope ExtraBold, outlined to paths; the lockups pair
it with the symbol, side by side or stacked. The app shows the symbol (`src/assets/logo.tsx`), the
open sidebar the horizontal lockup.

The app icons use a shaded depth version, everything else the flat one. Keep one front-strip width
clear around it. The split (`split` on the symbol) shows only from 40 px up, never in favicons.

Logo files copy the approved masters: never redraw, recolour or decorate the mark (Appearance's samples recolour it). The
icons are listed in `config/app-icons.ts`. The browser's theme colour is each theme's phone page
colour; the manifest sets none (`docs/pwa.md`).

## Foundations

### Themes

Light, dark and system are first-class; system is the default. Light is the reference theme for
tuning and review; every screen is still checked in dark, with keyboard focus, reduced motion and
narrow widths, before it is finished.

### Colour

Midnight (`primary`) is for actions, links and selected values only, on plain neutral greys. Colour
is built in three layers in `src/index.css`.

**1. Scales.** Raw 12-step colours that components never use. Grey (untinted neutrals) and Midnight
follow Radix's custom-palette method with the Wisp anchors at their nearest steps; green, amber, red
and blue are Radix's published scales, light step 11 darkened slightly so status text clears 4.5:1
on the page and a hovered or open row, and used for light status fills.

**2. Roles**, named by job in Primer's style; only this layer reads the scales.

**3. Utilities.** Tailwind exposes only shadcn's names and our additions in the same style, each
pointing at a role; Tailwind's own palette is cleared, so a part added with the shadcn tool takes
on the Wisp look as installed. Inline styles and SVG attributes read
`var(--color-…)`; a job with no utility gets a role and a utility first.

**Layers.** Both themes step from the page to the `content` card to `card` surfaces (cards, details panels,
popovers, sheets, drawers, dialogs), each lighter, in smaller steps in light. Controls sit on `muted`; `sunk` soft fills are translucent and darken whatever they sit on.

**Row states.** Rows, list items and the items of menus, selects and searchable lists take
`wash-hover` under the pointer or keyboard highlight. The open row, picked rows, a picked item and
the days between a chosen date range's Midnight ends sit on `wash-selection`, a shade deeper, and `wash-selection-hover`
under the pointer. The wash alone marks the selection: a picked item adds its check, and picked
rows their checked box. All three wash the text colour over whatever is below. Buttons and toggles keep
`accent`, so they read as controls.

**Contrast.** Every pair the app renders clears WCAG AA in both themes; a new pair goes in
`test/unit/theme-contrast.spec.ts`. Decorative hairlines (`border`) are exempt;
controls use `input`. `faint` clears 3:1 only on cards, so it marks
decorative icons and never carries text or meaning (a disabled item's label excepted).

Status is never colour alone: pair direction, sync state, categorisation state or an error with
text, an icon or another cue.

### Charts and categories

Data series are `chart-primary`, softer than text, and a quiet grey whose bars carry an edge at 3:1;
money-in marks are `chart-in`. Merchants share one neutral shade; with brand logos, a slice takes the
logo's hue at category tone. "Other" is quietest. Midnight marks only an action; a chart sets a
selected period apart by fading the others (exempt from 3:1).

Each category keeps one colour and icon everywhere, from
`src/features/banking/utils/bank-transaction-category-meta.ts`; `test/unit/category-colours.spec.ts`
keeps the colours apart and off the navigation icons; `test/unit/tag-colours.spec.ts`, off tag
colours. A category's label, source and pending or failed status are always text.

### Typography

Inter is the product typeface, self-hosted as a variable font; the system monospace stack is only
for identifiers such as IP addresses and error codes.

The named styles, from `text-page-title` to `text-caption`, and `numeric` for amounts so digits
line up, are utilities in `src/index.css`. Use them rather than
size and weight classes, and add no sizes outside that scale. One `text-page-title` per page, error
and auth pages too.

Typed text is 16px below `md` (`text-base md:text-body`), because iOS zooms into smaller fields.
Headline figures (a balance, a transaction's amount) are `numeric` display sizes set where drawn.

### Spacing and layout

Spacing is Tailwind's 4px scale: card padding `p-4`, cards `gap-3` apart, columns inside a card
`gap-4` apart. A heading has its description just under, content below, a side action overhanging.

The shell puts one content column beside the sidebar, or on phones between title row and tab bar.
It scrolls (`SidebarInset`), from `md` in a `content` card 8px inside the
window, 24px in. Scrollbars rest at 3:1
(`ScrollArea`).
Responsive behaviour is structural: tables scroll or become rows; nothing needs hover.

Controls are 32px tall; phone and coarse-pointer targets at least 44px (a thin donut slice: its row).

The financial record is the subject: no decorative headers, tile mosaics or hero space.

### Shape

Corners are small: `rounded-lg` for surfaces, `rounded-md` for controls and small overlays,
`rounded-sm` for parts inside them, `rounded-full` for badges, avatars, checkboxes and leading tiles. Borders
are 1px hairlines; a control's boundary uses `input`.

### Elevation

Flat tonal layering: page, content, surfaces, sunk fills, hairlines. Cards have no shadow; overlays and
chart tips may lift. Modal backdrops use `scrim`. No glow, glass or nested shadows.

### Motion

Motion is brief, subtle and off under reduced motion; never animate financial
values continuously. Overlays and presses share motion classes (`src/index.css`).

### Icons

Lucide, 16px in controls; the phone tab bar's are 22px. A meaningful icon has a text
equivalent; a decorative one is `aria-hidden`.

### Enforcement

- **Lint** (`eslint-rules/design.js`) refuses raw colours, one-off sizes and focus rings in
  component source; an exception is a disable comment that gives its reason. A one-off size is an
  absolute length (px, rem) or a bare number on a type utility (`leading-[1.1]`); em and ch are
  one-offs too, except on size utilities, where they size a column to its text (`max-w-[60ch]`);
  viewport, container and percentage lengths have no scale step and pass.
- **Layout:** the layout specs under `test/e2e`, 1440 to 320px, both themes, demo and
  worst-case data.

## Components

Shared parts are shadcn parts in `src/components/ui`, restyled only through the utilities and sizes
above; own components exist only for domain parts. A part's variants and sizes live in its file; add
one there with its use, never as a per-call override.

**Focus.** Every interactive control shows the same `:focus-visible` outline in `ring`; where the
control fills its container (nav tabs, rows, joined segments), it sits inside instead, except on a
Midnight fill (a date range's ends), where an inner `ring` outline can't be seen, so it sits outside.
Outlines, not box-shadow rings, because they survive forced-colours mode.

### Buttons

`Button` labels are specific ("Reconnect"). `default` is the view's one primary
action, in Midnight (empty Accounts: Connect a bank, or without sync Import a file; else Add data).
`tonal` fixes or continues items in place: Reconnect, Import a newer file, Review.
`outline` serves secondary, row and empty-state actions; `ghost`
serves toolbar and dismiss actions; `destructiveGhost` opens a confirmed removal; `row` is a Show
more footer that spans a flush card; `link` is an action inside text (wrapping sentences: `TEXT_LINK`); `quiet` muted ghost text (`heading` beside a heading); `destructive` confirms a destructive action, `default` a merge. An `icon` button has an `aria-label`. `chip` and `chipRemove` size a filter chip's halves.

`TextAction` (`src/components/shared/text-action.tsx`) is the `sm` ghost button in `primary` text
for "Open in Transactions" and each row's Add under a group's outline Add. Pending states pair motion with text, inside the saving field.

### Toggles and segmented controls

Pick-one buttons are a `ToggleGroup`. Separate
segments (interval, view, amount range, file type, theme) are `segment`, `secondary` when chosen, `segmentFit` sharing a row's width. A
`Checkbox` is a circle, ticked or dashed when mixed; a pick-one list (`PickOneList`) shows a bare tick instead.

### Cards and grouped surfaces

`Card` (`src/components/ui/card.tsx`) is a flat bordered surface; a table card aligns its header and
first column with the card's padding. Grouped rows (Settings) sit under a `PropertyGroup` line with
no card; Transactions runs them edge to edge with no card; Home's (`PageSection`) have none. A card is one
record; never nest cards or build statistic-tile collections.

### Inputs and fields

Inputs and select triggers match the control height. Errors are plain-language and destructive:
`FormMessage` in a form, else `FieldError`.

### Tables and transaction rows

Quiet `text-label` headers, dividers, right-aligned `numeric` amounts. Long descriptions truncate
where the row opens the full view; dialog selection rows wrap, keeping similar names distinct.
Navigating rows show focus.

Transaction and recurring rows start with a round tile: the merchant's logo, else the category
glyph (or brand colours on the `bank-logo-plate`). A tile is one recipe: its colour as the icon, at
30% as the border, at 10% as the fill. The colour is the category's or grey (`transaction-tile`). A category's own row
has its tile; beside its name it is a line icon (`BankTransactionCategoryIcon`), grey for a transfer, an exchange or
no category, a `warning` alert icon when uncategorized; never a dot. A phone row's second line holds the category, not the account.
Logo loading: `docs/frontend-conventions.md`.

Transactions is a flat list: hairline-divided rows edge to edge under day headings. Two row
forms: on a wide list one line with a small tile and Category and Account columns; on phones
and narrow lists two lines. Its header is one line: title, a `quiet` uncategorized count (phones: icon and number; below under 360px), a `muted` search, ghost `icon` buttons, More.

**Selecting rows.** A row's checkbox takes its tile's place: on hover, on focus, and on every row
of a touch screen while picking, which a held row starts. `SelectionDock`
(`src/components/shared/selection-dock.tsx`) replaces the list's footer with ghost actions; where
narrow its `SelectionLine` replaces the header. An action's question opens over its button. A
total shows only when exact.

A bank's logo is a `rounded-md` square, in its own colours on the always-light `bank-logo-plate`.

### Filters and sort

A list has one `FilterMenu` (`src/components/shared/filter-menu.tsx`): each panel opens beside it, no
taller than the full menu; on phones a sheet closed by "Show N transactions". A search box in a menu, panel or pop-up is
`CommandInput`'s line (`SearchInput` `panel`), its caret the focus sign. `FilterChips` show what is in force, a
non-default order included: icon and value ("First +2"), a value with a panel edits, × removes, Clear from two.

### Overlays

`ResponsiveDialog` is a `Dialog` on desktop (`side`: right `Sheet`) and a bottom `Drawer` on phones.
One control closes it (`dismiss`): Cancel then confirm on the right (every pair; stacked on phones, confirm on
top), or only a corner × labelled Close when there is nothing to confirm; a stepped sheet's × leaves it, a step's Cancel goes back.
Escape, clicking outside and swiping down close any overlay; bottom overlays are dragging `Drawer`s. Categorize fills a phone (a dialog from `lg`); its other-payments step replaces categories.
Phone value pickers are `Drawer`s; a few actions stay a menu.

Details open at their address: a `DetailsRail` card from `lg`, else a `Drawer` or
`ResponsiveDialog`; a right `Sheet` floats 8px in; plain ghost `corner` Close and Back (`PanelCornerButton`), payments opening inside.

### Properties panel

Details lead with a `PropertyHeader`
(`src/components/shared/property-list.tsx`): the panel's type (icon and label), the headline amount, then tile and name; no cards
below. Facts are a `PropertyList`: a muted label, its value beside it, a hairline under
each row. A field in a row is `quiet` (`fieldVariants`): grey on hover or focus, a pencil ending a name, text aligned (`PROPERTY_FIELD`); an
uncategorized row's category takes a `warning` edge. A setting is a `flush` `SwitchRow`
(`src/components/shared/switch-row.tsx`), any status under it. Sections below are flat
under `text-label` headings, lists and charts under `text-card-title`; a pinned Close sits on the panel's fill.

### Badges

`Badge`: `secondary` for neutral facts, `warning` for attention (late, pricier).

### Alerts

An inline message about the thing it sits in (a refused import, a failed save) is an `Alert`
(`src/components/ui/alert.tsx`), never a hand-styled box or bare red text.

- **Variants.** Borderless fills, not `Card`s, so they fit in one. `default` explains or offers
  next steps; `warning` is attention, not failure; `destructive` a refusal or failure.
- **Glyph.** Carries the tone and names the subject (`FileX` a refused file, `Clock` consent
  ending, `CloudOff` a failed load).
- **Text.** Foreground; muted under a title; links `TEXT_LINK`.
- **Closing.** `AlertDismiss`: top right on phones.
- **Announcing.** `role='alert'` for a message answering the user, `role='status'` for a quiet
  update, none for a notice present from the start.
- A message about one field stays on the field; a failed list or section load is a `StateMessage`.

### Toasts

Toasts are Sonner, following the in-app theme; status toasts take that status's `-muted` field and
colour.

## Patterns

### Status, loading and feedback

Top loading bar for route and data progress, skeletons for known shapes. A skeleton keeps its
section's loaded size and labels; each section fills in on its own, so nothing moves. Distinct
states get distinct copy; never imply data changed before the server confirms it. Which outcome
gets an alert, a toast or neither: `docs/frontend-conventions.md`.

### Empty and error states

Empty, not-found and failed loads use `src/components/shared/state-message.tsx`. The state
is left-aligned in a `sunk` card: a round tile, a title, a muted description and the next action.
A `section` state, already inside a card or panel, gets no card. Never centre the state or float
a large icon on its own.

- **Tile.** Empty and not-found states use the leading transaction tile, as in the ledger rows; a
  failed load uses `destructive`. The glyph names the state (`CloudOff` for a server failure,
  `WifiOff` offline, `SearchX` no match, `FileQuestion` not found, the feature's own glyph for
  nothing yet), never the action.
- **Gaps.** A one-line gap in a list stays plain muted text.
- **Actions.** Outline buttons by default; a ghost button for a second, wider way out (Search all
  dates). The primary button only for the page's only action (Connect a bank).
- **First run.** A list's nothing-yet state may preview static rows in the row shape, hidden from
  assistive technology and never pulsing.

### Navigation

Navigation is a quiet index without breadcrumbs.

- **Desktop (`md` up):** the shadcn `Sidebar`, collapsing to icons (kept per device), with Add data
  as its one `primary` action, unshipped pages dimmed ("Coming soon" in `faint`) and only Settings
  in its footer.
- **Phones:** fixed title row and tab bar, safe-area padded, toasts above.
  The open tab has a pill and a semibold label.
  Sub-pages show back and a centred title.
- **Pages to read:** Help, the privacy notice and Terms use
  `src/features/support/components/document-layout.tsx`, not the app shell, in a new tab.
- **Badges:** the uncategorized count on Transactions, a `warning` dot on Accounts for a bank that needs
  attention; the link's name says what each means.

### Settings

Settings is a dialog over the current page, 896 by 704px with a 208px section list; on phones,
full screen, titles in `text-page-title`. Forms open inside it, yes/no confirmations over it
(`docs/settings-screens.md`). Sections are quiet rows, not cards: `PropertyRow`, `PropertyGroup`,
`ChangeRow` and flush `SwitchRow`. Log out and Delete account are `destructive`.

## Writing

Wording follows `docs/product-ui-rules.md` and `docs/frontend-conventions.md`. Empty and error
titles say what failed, in sentence case with no final period ("Couldn't load transactions");
descriptions give the cause in plain words and never reassure about what obviously did not change. A
filtered-empty state quotes the search and points at the filter chips.
