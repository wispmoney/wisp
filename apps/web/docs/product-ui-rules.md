# Product UI rules

Standing rules for what Wisp's screens show and how they behave, for new and changed screens. Anything visual (colours, type, sizes, components and patterns) is in `DESIGN.md`, which wins where this file seems to disagree; shared code rules are in `docs/frontend-conventions.md`.

## Pages

- Each page answers one question. Home is for status: this month's spending against the usual pace, how far the synced and imported data runs, and what to do next. Reports (cash flow, categories, year tables) belong in Insights, bills in Recurring, account management and imports in Accounts.
- Home greets by first name only when a name is set; otherwise it shows no greeting. Before any data it is one Add data panel ("Choose your bank", and a drop hint on desktop) beside Getting started, the setup steps whose features exist. While a bank is on its first fetch (not fetched yet, not failed) and no transaction is in from any bank or file, it says the data is on its way instead of showing empty figures.
- An account without bank sync sees no bank picker, connect entry, bank alert or sync state anywhere. Empty states ask for a statement file, and a bank left from before reads as a plain account: its bank, its number and how far its data runs.

## Density and copy

- A lean dashboard: each number is shown once, with no repeated or decorative content. A new summary widget needs the decision it helps the user make.
- Glanceable headers use horizontal space: the headline on the left, a two-line comparison beside it.
- No explanatory sentences under charts and cards.
- An info icon only for a definition the screen cannot show (a formula, a computed rule such as "usual"), never to restate labels or the legend.
- Hide an empty-state card that has nothing to act on. On phones, also hide all-clear status lines; problems and expiring-consent warnings still show.
- Words over signed percentages: "€X now · €Y less than on <d Mon>", and nothing more. No caveats, not even conditional ones.
- Before rewording a headline figure, read how it is computed and make the words match what the chart shows.
- The offline indicator never covers UI: a small inline label with detail in a tooltip (beside a phone sub-page's title, the word alone, or the icon below 375px), never a floating or undismissable banner. No toast that blocks the screen or cannot be closed.

## Charts and periods

- A page with a period picker (Insights) applies the one period to every figure on it, the rail included, and keeps it in the address; figures that describe the present rather than a span (bills a month) say so in their label.
- Absolute, comparable views over relative ones: a fixed scale with even round ticks and headroom over the tallest bar.
- Every incomplete period (the running one, and one cut short by where history starts) is marked apart from complete ones and labelled "so far". Averages count complete periods only.
- Weekly comparisons use the median of earlier full weeks, since one rent week inflates the mean.
- Hide a header average while fewer than two full periods exist. Word it as the exact span plus money per period: "Per month, <Mon YYYY> – <Mon YYYY>: €X spent · €Y earned · €Z kept". Round each figure to the displayed unit before deriving "kept".
- Summary cards lead with figures that compare month to month ("Monthly bills", "Monthly income"), not countdowns that shrink to zero. Income is green with a +, costs stay neutral, and amber is only for problems.
- Wide tables do not just scroll sideways at 320 to 430 px: give them a phone form (one row per item with the latest value and change, older periods on tap). Desktop keeps the table.

## Lists and detail views

- One row spec per entity: anything standing for transactions uses the transaction row's height and tile size on every surface. Layout specs measure rows and tiles at 1440 and 390 px on each surface.
- A category keeps its own small icon beside its label, even when the row's tile shows a merchant logo.
- Fact grids are two lines: a label over one value. Fold secondary detail into the label ("Next · in 29 days"). A value that can grow without bound moves to a wrapping badge. Estimates are whole amounts with "about" ("about €63"); in a fact grid the "about" goes in the label.
- Detail views list their items inline, newest first, with Load more and the shared row, and keep the open entity in the URL (with `replace`).
- A row to check shows "To check" in the warning colour in place of a category: there is no guess to show.
- Transactions keeps the To check count on its tab. Where the rail opens (`apps/web/src/hooks/use-has-rail.ts`), the title scrolls away and one slim toolbar row (`apps/web/src/routes/transactions/index.tsx`) pins over the list, with the filter chips and Clear on one line under it that scrolls sideways; opening the rail never wraps the toolbar or moves the rows, since only the search gives way and labels drop to icons. Each day label pins while its day is on screen, under that toolbar, the phone header, or else at the top of the window; a window too short to spare the room pins nothing. The view's totals, with the dates they cover, pin under the list, above the phone tab bar, as count and Net when the list is narrow; they are hidden on To check, when nothing matches, and while rows are picked, when the bulk bar takes their place. Select all heads the list. A transaction's details read like a receipt (tile, name, amount, date and type), then grouped rows, scrolling as one. Own transfer names each side by its alias, else its bank (both are the holder's). Its rail opens only for an open row or for a step started in the details or the bulk bar, until that step is saved or cancelled.
- Bulk actions: on desktop a list has a checkbox column that is always there at full strength, with Select all and Shift-click ranges; Select all can reach past the loaded rows to every matching one. Phones show checkboxes only in Select mode. While rows are picked a press picks a row instead of opening it, and a bar under the list holds the actions. An action that can reach other rows asks once ("Just these 3 / Change all 7") and reports the result in a toast.
- Notes and tags: a note box and the row's tags in the transaction's details, under its category. The note saves when the box loses focus or the details close. Add tag picks or creates a tag; Tag in the bulk bar does the same for every picked row. A row shows a note icon and its first tag after its name, with how many more. Tags is a filter in "+ Add filter", and Settings › Tags lists every tag with how many transactions carry it, to rename or delete.
- Leave out of totals: a switch in the transaction's details and Leave out in the bulk bar. A left-out row stays in the list, muted, its amount struck through and "Left out" under it; Cash flow › Left out of totals filters to them. Every total skips it; balances keep it.
- Account settings: Rename, Hide from lists and totals and, for an imported-files account only, Remove; a synced account is removed with its connection. An empty name goes back to the bank's. A hidden account moves to a Hidden card at the end of Accounts; its transactions stay in the list, marked like left-out rows, and every total skips them. Remove is a plain confirmation listing what goes with the account, saying it can't be undone, with Hide it instead.
- Optional columns keep their grid track: render an empty cell so the next column starts at the same x in every state. The amount column has a fixed width, so no row's figure moves the columns before it; their text is cut short instead.

## Filters and pickers

- Parent and child checkboxes: the parent selects or clears all children and shows a mixed state when some are selected.
- Filters are removable chips, kept in the address, on a row of their own under "+ Add filter": on one line that scrolls sideways on phones and wherever the rail can open, wrapped otherwise. A chip cut short shows its whole label on hover. "+ Add filter" is as tall as its step needs, up to a cap, and has exactly one scroll area: the options, under a search that stays put. A value too long for its row is cut short. Accounts are listed by their own name over bank and currency. On phones it is one stepped bottom sheet with the options straight on it in rows at least 48 px, and the calendar keeps the system month and year pickers; on desktop they are the app's own menus.
- A view of the rows that wait for the owner (To check) is a tab with its count beside All, not a filter chip.
- Long-list pickers (country, bank) on phones are one stepped bottom sheet with the likely value preselected. Never auto-focus search, on any device.
- Restyle, don't replace: flags stay flags (small 4:3, small radius) and badges keep the pill radius.

## Loading

First load shows skeleton rows shaped like the real list. A refetch keeps the old rows and fades them after about 150 ms. Changing figures fade in as a whole line, never rolling digit by digit.

## Setup and settings pages

- A managed list comes first and one-time setup steps below it; setup copy never refers to where the list sits.
- Setup steps are terse, with only key terms in medium weight.
- Settings sections each have one address (`/settings/<section>`), listed on the left on desktop and as a tap-in list with a way back on phones. Sections whose feature has not shipped are not listed; announced ones show as disabled rows marked "Coming soon".
- Settings › Categories lists every category with how many transactions it holds over the whole history, in either direction, as the Transactions category filter counts them; rows without a category follow while there are any.
