# Product UI rules

Standing rules for what Wisp's screens show and how they behave, for new and changed screens. Anything visual (colours, type, sizes, components and patterns) is in `DESIGN.md`, which wins where this file seems to disagree; shared code rules are in `docs/frontend-conventions.md`.

## Pages

- Each page answers one question. Home is for status: this month's spending against the usual pace, the balance, what to do next and what is unusual. Reports (cash flow, categories, year tables) belong in Insights, bills in Recurring, account management and imports in Accounts.
- Home is one fixed page; empty sections are left out. It greets by first name when one is set.
- "Stands out this month" on Home holds at most four lines, each leading to its category, recurring payment or transaction. It is left out when nothing stands out and while totals are unavailable; Latest transactions is longer then.
- Home compares spending with usual only once this month has data, and dates an older balance. "Due by" counts only bills in the main currency.
- When Home's figures cannot be shown, a message takes their place: adding data, data on its way, the currency question or a recalculation.
- Home's headings show at once, over as many placeholders as last time.
- An account without bank sync sees no bank picker, connect step, bank alert or sync state; empty states ask for a statement file.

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
- Absolute views over relative ones: even round ticks, bars from zero with headroom; a balance line fits its range unless near or below zero.
- Every incomplete period (the running one, and one cut short by where history starts) is marked apart from complete ones and labelled "so far". Averages count complete periods only.
- Weekly comparisons use the median of earlier full weeks, since one rent week inflates the mean.
- Hide a header average while fewer than two full periods exist. Word it as the exact span plus money per period: "Per month, <Mon YYYY> – <Mon YYYY>: €X spent · €Y earned · €Z kept". Round each figure to the displayed unit before deriving "kept".
- Summary cards lead with figures that compare month to month ("Monthly bills", "Monthly income"), not countdowns that shrink to zero. Income is green with a +, costs stay neutral, and amber is only for problems.
- Wide tables do not just scroll sideways at 320 to 430 px: give them a phone form (one row per item with the latest value and change, older periods on tap). Desktop keeps the table.

## Lists and detail views

- One row spec per entity: anything standing for transactions uses the transaction row's height and tile size on every surface; the Transactions list alone goes to one shorter line where it is wide (`apps/web/DESIGN.md`). Layout specs measure rows and tiles at 1440 and 390 px on each surface.
- A category keeps its own small icon beside its label, even when the row's tile shows a merchant logo.
- Fact grids are two lines: a label over one value; a properties panel (`apps/web/DESIGN.md`) puts the value beside its label instead. Fold secondary detail into the label ("Next · in 29 days"). A value that can grow without bound moves to a wrapping badge. Estimates are whole amounts with "about" ("about €63"); in a fact grid the "about" goes in the label.
- Detail views list their items inline, newest first, with Load more and the shared row, and keep the open entity in the URL (with `replace`).
- A row needing the owner's category shows "Uncategorized" in warning colour, any other without one muted; Categorize lists AI suggestions.
- Transactions has no tabs or status filter: the count by the title lists uncategorized rows, the waiting note's Show the waiting ones. Its header (`apps/web/src/routes/transactions/index.tsx`) is one line; More holds Select and Export this view. Where the rail opens (`apps/web/src/hooks/use-has-rail.ts`) the header pins over the list; the filter chips and Clear sit under it on one line that scrolls sideways; opening the rail never wraps the header or moves the rows. Each day label pins while its day is on screen, under that header, the phone header, or else at the top of the window; a window too short to spare the room pins nothing. The view's totals, with the dates they cover, pin under the list, above the phone tab bar, as count and Net when the list is narrow; they are hidden on the uncategorized rows, when nothing matches, and while rows are picked, when the dock for picked rows takes their place. A transaction's details are a properties panel that scrolls as one. Own transfer names each side by its alias, else its bank (both are the holder's). The rail opens only for an open row or for a step started in its details, until that step is saved or cancelled.
- Bulk actions (picking rows: `apps/web/DESIGN.md`): the next wider selection is offered beside the count: every row shown, then every matching row past the loaded ones. While rows are picked a press picks a row instead of opening it. An action that can reach other rows asks once ("Just these 3 / Change all 7") and reports the result in a toast.
- Leave out of totals: a switch in a transaction's details, not on internal movements, and Leave out for picked rows. A left-out row stays listed, muted, its amount struck through and "Left out" under it; Cash flow › Left out of totals filters them. Every total skips it; balances keep it.
- Account panel: an account opens in the rail (a sheet on phones) at `/accounts?accountId=`, where `/accounts/$accountId` leads. Name renames in place; under the hide switch, Remove takes an imported account alone, a synced one with its bank. A hidden account leaves the list until Show N hidden; its transactions stay, marked like left-out rows, and totals skip them. Removing an imported account lists what goes with it and offers Hide it instead.
- Optional columns keep their grid track: render an empty cell so the next column starts at the same x in every state. The amount column has a fixed width, so no row's figure moves the columns before it; their text is cut short instead.

## Filters and pickers

- Parent and child checkboxes: the parent selects or clears all children and shows a mixed state when some are selected.
- Filters are removable chips, kept in the address, on a row under the list's header: one line scrolling sideways on phones and wherever the rail can open, wrapped otherwise. Long values are cut short; a chip shows all on hover. Filter and sort, one header button, lists filters and the order under a search box that finds a value in any filter, and a filter by the start of its name. Its count skips chips the menu doesn't list. A panel is no taller than the full menu, or a cap from a chip or found filter, with one scroll area: the options, under a search that stays put. Weeks start on Monday. Accounts are listed by name over bank and currency. On phones it is one stepped bottom sheet with the options straight on it in rows at least 48 px, and the calendar keeps the system month and year pickers; on desktop they are the app's own menus.
- The amount filter compares the size of an amount in the main currency, whichever way the money went; a row not yet converted never matches.
- Long-list pickers (country, bank) on phones are one stepped bottom sheet with the likely value preselected. Never auto-focus search on a touch screen.
- Restyle, don't replace: flags stay flags (small 4:3, small radius) and badges keep the pill radius.

## Loading

First load shows skeleton rows shaped like the real list. A refetch keeps the old rows and fades them after about 150 ms. Changing figures fade in as a whole line, never rolling digit by digit.

## Setup and settings pages

- A managed list comes first and one-time setup steps below it; setup copy never refers to where the list sits.
- Setup steps are terse, with only key terms in medium weight.
- Settings sections each have one address (`/settings/<section>`), listed on the left on desktop and as a tap-in list with a way back on phones. Sections whose feature has not shipped are not listed; announced ones show as disabled rows marked "Coming soon".
- Settings › Categories lists every category with how many transactions it holds over the whole history, in either direction, as the Transactions category filter counts them; rows without a category follow while there are any.
