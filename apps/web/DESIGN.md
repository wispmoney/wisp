# Design

Why Wisp looks and behaves as it does: rules, not numbers.

- **Values** (colour, type, spacing, corners, shadow, timing) are named in `src/index.css`.
- **Components** live in `src/components/core`, each shown in every state on the catalogue page (`catalogue.html`), which only the development server serves.
- **Expected measurements** (`test/catalogue`) compare both with what the browser draws, at phone and desktop width in both themes.

A value or component named here but missing in code comes with the first change that needs it. Screens keep old components until rebuilt.

## The idea

Wisp is calm, warm and exact. The page is nearly empty paper, so the person's own figures stand out: one large serif total, one thin line, a list that reads easily. Character comes from proportion, type and one sparing colour, never effects.

The phone comes first, not as a small desktop: held in one hand, often for ten seconds. The desktop version keeps a list and its details side by side.

## Colour

- **Neutrals** are near-white and near-black with a trace of warmth. Small steps between page, surface and overlay give depth.
- **Mulberry** means "you can act on this" or "this is where you are". It never decorates.
- **Both themes are finished designs**; dark isn't light inverted.
- **Colour never speaks alone.** Direction, status and selection also have a word, sign or icon. Incoming money has a plus. Problems and destructive actions use the negative colour; the spending colour never marks a problem.
- **Categories** keep one colour and icon everywhere. A merchant's logo may replace the icon, never the category's name. The made-up merchant in Settings has its own colour.

Components use the named roles only. A missing role is added there first, for both themes, with its contrast checked.

## Type

- **Newsreader**, a serif, gives titles, section headings and the few large totals weight without colour or boxes.
- **Geist** is for everything else, with Inter's letters for Greek, which it and Newsreader lack. Controls and rows are slightly heavier than body text, to read as pressable.
- Amounts in lists use equal-width figures and line up right. Only a large total shrinks its cents, on the same baseline. Screen readers always get the full amount.
- Sizes adapt to the window inside the named values, never in a component. `Figure` fits an amount to its room by its length, then moves it to its own line. Amounts never break. Fields on phones are at least 16 px, because iOS zooms into smaller ones.

## Space and shape

- Space separates before lines do, and lines before boxes. A box means one thing you can act on, never inside another box.
- Corners are rounder on phones and tighter on desktop.
- A pinned part covers everything that passes under it, also past its sides: `pinned-*` (such as `pinned-paper`) in `src/index.css`.
- Shadow belongs to what floats: the dock, sheets, menus, notices.
- A chart, its axis and the heading under it stay in place when a tab, account or period changes. Loading, missing and empty states take the same room as the content.
- Every page's content starts at the same height. The page frame (`src/components/core/page-columns.tsx`) owns that room, below 1000 px together with the state line's place above it, and a page adds none of its own.
- Layout changes once, at 1000 px. Only a transaction row changes twice more: in a list under 17.5 rem (`phone`), which larger text reaches sooner, date and detail go below, as does an amount too long for its line; from 1211 px (`roomy`) its account gets a column. Two controls on one line may wrap or stack to fit.
- From 320 px up, also at 150% text, everything looks right. From 250 to 319 px at usual text, everything works and stays readable on screen; small flaws are fine.
- In a window under 300 px high, as at 400% zoom, only notices float over the page: the dock, the selection bar, the search line and the day headings scroll with it, and in a sheet its header, search and buttons scroll with the content. There the selection bar takes two rows up to 1210 px. A popover scrolls whole wherever its own room is too low for its header, buttons and two rows. The currency and time zone pickers keep their title in place.
- On a touch screen every control takes presses across at least 44 px, and its focus ring traces that area, or its label inside a sentence. A press area never covers a neighbouring link's words or text button. Only option rows, property rows that can be changed and fields grow.

## Finding your way

- **Phones:** a floating dock with Home, Transactions, Trends and Upcoming. The balance on Home opens Accounts. The dock steps aside for picked rows and the keyboard.
- **The page passes behind the dock**; its last row and anything focused stay clear of the full size.
- **The dock shrinks from 58 to 52 px** after 42 px of scrolling down, past the first 108 px: names fade, icons move to the middle, counts stay. Scrolling up 32 px, coming within 72 px of the top, changing page or keyboard focus in the dock restores it. A list that grows or shrinks doesn't count. Tabs stay 48 px high to press. With reduced motion the dock keeps its size. The distances are set in `src/components/shell/use-shrink-while-scrolling.ts`, the sizes in `src/index.css`.
- **The highlight slides** to the open page's tab, from where it is if pressed midway; with reduced motion, or from a page without a tab, at once.
- **Desktop:** the same names along the top, plus Accounts, with a panel beside the content. Opening a transaction fills the panel and leaves the list where it was.
- The profile button opens Settings.
- **Back undoes one step**, and lands on the same day, accounts, filters and scroll position. Focus returns to what opened the view, or the next row if that one is gone.

## Sheets, panels and menus

A phone sheet and a desktop panel or popover show one content and share its unfinished input, so crossing 1000 px midway loses nothing.

- A sheet follows the finger, stays clear of the keyboard and phone's edges, and closes step by step.
- A task with steps changes the content of its one sheet. A sheet never opens another.
- A short message is one bar in the ink colour, above the dock or at the bottom right from 1000 px. It is as wide as its text. One shows at a time, for four seconds, or six when it is a failure, a warning or has an action; a waiting or lasting one stays until it is over. It fades in with a small rise and fades out faster, with reduced motion without the rise. A swipe left, right or down puts it away. A failure, a warning and a waiting message have an icon.
- A dialog is for a decision that must come first, such as deleting. If the page itself can change, it does.
- A popover keeps the side of its button it opened on.
- Closing is always visible, and Escape, pressing outside and swiping down do the same.

## Controls

- A view has one filled button: the action that finishes the task. Its label names the result ("Show 6 transactions").
- Light actions such as Select and Clear are coloured text. Icon buttons have a soft fill and a spoken name.
- A control has one place on a screen. What it set may show as a chip that opens it.
- Hover is one neutral tint for rows, options and list items. An open row is tinted; a chosen option gets an action-coloured check. Where something is chosen, as in Filters, its value stays on its label's line and ends in "…", down to the room of a short word, then the label does; the details may wrap it. Keyboard focus is one uncovered outline, unlike hover.
- The mouse pointer is a hand on everything a click acts on, a text cursor in text fields, a crosshair on charts read by moving, an arrow on anything off or busy.
- Pressing, hovering, focusing or loading moves and resizes nothing; the dock changes only inside its place.
- Editable values in details are Mulberry with a faint underline, and the whole row is the button. Facts are in plain ink.

## Transactions

A transaction looks the same wherever it appears: round mark, name, one quiet second line, amount on the right. One row component draws all of them.

- A payment in another currency shows a small grey second amount: in the main currency, or the bank's original one. The row keeps its height, except in a narrow list sorted by amount, at large text or below 320 px: there the second amount has its own line under the first, and only that row can grow.
- Days group the list in date order, also when filtered, with a total from two payments on. Sorted by amount, each row starts with its date, with the year unless the chosen dates lie within this one.
- Dates are a filter like the others, and sorting is in the three-dots menu. Each active filter, and any order but newest first, shows as its own chip that can be edited or removed.
- Picking has a visible button, and a long press on touch. While picking, a press picks instead of opening.
- Details start with merchant, amount and date, then what can change, then the rest.
- A category change shows the effect before it is saved. Similar transactions are a separate choice.

## Charts

- A solid line is what happened, a dashed line is usual, hatching is missing data. These never swap meaning. A balance carried on past an account's last day with data is a faint solid line.
- Dragging along a chart reads it and changes nothing else; a separate action opens the transactions behind the point. The page scrolls under the finger, except on a ring: a finger held on it reads all the way round while the page stays still. Arrow keys, Home and End read it too.
- Every chart has a table with the same figures and links.
- Bars start at zero. A period still running is a pale, outlined bar or a line's hollow end; stripes mean missing days.
- A balance's axis holds zero only when the balance comes near it.
- Lines and round markers keep their thickness and shape at any size.
- A chart that needs a sentence to explain it is wrong.
- A payment calendar is a month grid from 1000 px and a sideways date strip below. Days with payments have a fill and can be pressed; the others can't. Pressing one narrows the list and leaves the calendar and the figures above it as they are. Today is said in words, a late day has the attention icon.

## States

Every component and screen handles loading, refreshing, empty, no matches, failed, offline and long content.

- **Loading** has the shape of what is coming. Headings and controls come at once, except on a visit to Home with nothing saved that may have notes on missing data: its lower sections are one shape until they answer, 2 seconds at most, and Income and Left over come with the figures, so nothing readable moves. Pages without data stay grey until file import is known, 1.8 seconds at most. A refresh keeps old figures and notes until it ends.
- **Empty** says what will be here and offers the one next step. No matches names the search or filters and how to clear them.
- **Failed** says what failed and what to do, where it happened, and keeps what the person typed. A retry appears on the control that failed, in the same place and size.
- **Failed in an open sheet**, panel, popover or confirmation: the failure takes the place of text that is already there, so nothing moves. For a row or switch that saves at once that is its label, and a switch goes back. For a field it is the line under it, or its label when there is no line. Beside an action or another field, an empty line is kept under the field or the pair. For a button it is the explaining line above it, and the button becomes "Try again" in the same size. The room of the longer text is kept from the start. The failure has the negative colour and an icon, and gives way on the next try, on a change to what failed, or when the sheet opens again. If the sheet closed before the answer came, it is a message instead.
- **Unclear** (the connection dropped during a change): a screen that can find out whether the change arrived does so first; otherwise the line says to check, and the button may say "Try again".
- **Offline** shows saved data with its date and switches off changes, saying why.
- **The state line** says that figures are older: offline, or after a failed refresh. Its place stays free: above a phone's title, or in the top bar against the profile button.
- **A whole page or window without content** (missing, broken, can't open) has a title, a sentence or two and what to do, in the middle. Alone, it starts with the symbol; inside the app with an icon.

## Motion, vibration and sound

Motion explains where something came from or that a press was felt. It is short and uses the named timings. With reduced motion nothing moves, and a press only dims. Figures don't count up. Vibration is off until the person turns it on, then marks only a saved change. There is no sound.

## Words

A sentence stays only if it helps someone choose, understand a consequence or recover. None repeats the chart or heading above it. Tone and wording: `docs/wording.md` at the repository root.

## Logo and icons

- The logo files copy the approved masters. Never redraw, recolour or decorate them, and keep a quarter of the mark's height clear around it. The full name and the symbol never stand together. The icon files are listed in `config/app-icons.ts`.
- Interface icons are Lucide, all at one stroke width, with the open page's icon slightly heavier. An icon that means something has a text equivalent.

## Enforcement

- Lint (`eslint-rules/design.js`) refuses raw colours, one-off sizes, custom focus rings and the older colours, type styles and corners. Only `src/components/ui` may use older values; other older uses are listed in `eslint-suppressions.json`, which only shrinks. An exception is a disable comment with its reason. Which lengths are one-offs is in `isOneOff`.
- Browser tests check measurements, sideways overflow, contrast and accessibility.
- A change updates value, component, catalogue and expected measurement together.
- The catalogue: `npm run dev`, then `/catalogue.html` (`?theme=dark` for dark, `?logged-out` for a message's place without the dock, `?section=buttons,tabs` for those sections alone). Measurements: `npx playwright test --project=catalogue`. Elements marked `data-force` draw hover, focus or press without the pointer.
