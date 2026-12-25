# Design

Why Wisp looks and behaves as it does, for anyone who changes a screen. It holds reasons and rules, not numbers:

- **Values** (colour, type, spacing, corners, shadow, timing) are named in `src/index.css`.
- **Components** live in `src/components/core`, each shown in every state on the catalogue page (`catalogue.html`), which only the development server serves.
- **Expected measurements** (`test/catalogue`) are browser tests that compare both with what the browser draws, at phone and desktop width in both themes.

If a value or component named here isn't in code yet, add it with the first change that needs it. Screens keep their old components until they are rebuilt.

## The idea

Wisp is calm, warm and exact. The page is nearly empty paper, and the person's own figures are what stands out: one large serif total, one thin line, a list that reads easily. Character comes from proportion, type and one colour used sparingly, never from effects.

A phone is the first design, not a small desktop. It is held in one hand, often for ten seconds. The desktop version uses its width to keep a list and its details side by side.

## Colour

- **Neutrals** are near-white and near-black with a trace of warmth. Depth comes from small steps between page, surface and overlay.
- **Mulberry** means "you can act on this" or "this is where you are". It is never decoration, so people learn to trust it.
- **Both themes are finished designs.** Each is tuned on its own; dark is not light inverted.
- **Colour never speaks alone.** Direction, status and selection also have a word, sign or icon. Incoming money has a plus sign. Problems and destructive actions use the negative colour; the spending colour never marks a problem.
- **Categories** keep one colour and icon everywhere. A merchant's logo may replace the icon, never the category's name.

Components use the named roles only. A missing role is added there first, for both themes, with its contrast checked.

## Type

- **Newsreader**, a serif, is for titles, section headings and the few large totals. It gives weight without colour or boxes.
- **Geist** is for everything else, with Inter's letters for Greek, which it and Newsreader lack. Controls and rows sit slightly heavier than body text, so they read as things to press.
- Amounts in lists use figures of equal width and line up on the right. Only a large total shrinks its cents, on the same baseline. Screen readers always get the full amount.
- Sizes adapt to the window inside the named values, never in a component. `Figure` fits an amount to its room by its length, then moves it to its own line. Amounts never break. Fields on phones are at least 16 px, because iOS zooms into smaller ones.

## Space and shape

- Space separates before lines do, and lines before boxes. A box means one thing you can act on. Boxes never sit inside boxes.
- Corners are rounder on phones and tighter on desktop.
- A pinned part covers everything that passes under it, also past its sides: `pinned-*` (such as `pinned-paper`) in `src/index.css`.
- Shadow belongs to what floats: the dock, sheets, menus, notices.
- A chart, its axis and the heading under it stay in place when a tab, account or period changes. Loading, missing and empty states take the same room as the content.
- Every page's content starts at the same height. The page frame (`src/components/core/page-columns.tsx`) owns that room, and a page adds none of its own.
- Layout changes once, at 1000 px. Only a transaction row changes twice more: in a list under 17.5 rem (`phone`), which larger text reaches sooner, date and detail go below, as does an amount too long for its line; from 1211 px (`roomy`) its account gets a column. Two controls on one line may wrap or stack to fit.
- From 320 px up, also at 150% text, everything looks right. From 250 to 319 px at usual text, everything works, reads and stays on screen; small flaws are fine.
- In a window under 300 px high, as at 400% zoom, only notices float over the page: the dock, the selection bar, the search line and the day headings scroll with it, and in a sheet its header, search and buttons scroll with the content. There the selection bar takes two rows up to 1210 px. A popover scrolls whole wherever its own room is too low for its header, buttons and two rows. The currency and time zone pickers keep their title in place.
- On a touch screen every control takes presses across at least 44 px, and its focus ring traces that area, or its label inside a sentence. A link inside a sentence is the exception: its press area grows only as far as a neighbouring link's words allow. Only option rows, property rows that can be changed and fields grow.

## Finding your way

- **Phones:** a floating dock with Home, Transactions, Trends and Upcoming. The balance on Home opens Accounts. The dock steps aside for picked rows and the keyboard.
- **The page passes behind the dock**; its last row and anything focused stay clear of the full size.
- **The dock shrinks from 58 to 52 px** after 42 px of scrolling down, past the first 108 px: names fade, icons move to the middle, counts stay. Scrolling up 32 px, coming within 72 px of the top, changing page or keyboard focus in the dock restores it. A list that grows or shrinks doesn't count. Tabs stay 48 px high to press. With reduced motion the dock keeps its size. The distances are set in `src/components/shell/use-shrink-while-scrolling.ts`, the sizes by `--spacing-dock-height` and `--dock-small` in `src/index.css`.
- **The highlight slides** to the open page's tab, on from where it is if pressed again midway. With reduced motion, or from a page without a tab, it is there at once.
- **Desktop:** the same names along the top, plus Accounts, with a panel beside the content. Opening a transaction fills the panel and leaves the list where it was.
- Settings opens from the profile button.
- **Back undoes one step**, and lands on the same day, accounts, filters and scroll position. Focus returns to what opened the view, or the next row if that one is gone.

## Sheets, panels and menus

A phone sheet and a desktop panel or popover are two presentations of one content, sharing its unfinished input. Crossing 1000 px in the middle of a change loses nothing.

- A sheet follows the finger, stays clear of the keyboard and the phone's edges, and closes one step at a time.
- A task with steps stays in one sheet and changes its content: the new step fades in from the right. A sheet never opens another sheet.
- A task that goes through many things, such as Categorize, fills the phone and is a dialog of one height from 1000 px: buttons, amount and the line under it keep their place, and a longer name grows upwards. A low window leaves out the mark.
- A short message is one bar in the ink colour, dark on the light theme and light on the dark one, above the dock or at the bottom right from 1000 px. It is as wide as its text. One shows at a time, for four seconds, or six when it is a failure, a warning or has an action; a waiting or lasting one stays until it is over. It fades in with a small rise and fades out faster, with reduced motion without the rise. A swipe left, right or down puts it away. A failure, a warning and a waiting message have an icon.
- A dialog is for a decision that must come first, such as deleting something. If the page itself can change, it does.
- A popover keeps the side it opened on, below or above its button.
- Closing is always visible, and Escape, pressing outside and swiping down do the same.

## Controls

- A view has one filled button: the action that finishes the task. Its label says the result ("Show 6 transactions").
- Light actions such as Select and Clear are coloured text. Icon buttons have a soft fill and a spoken name.
- A control has one place on a screen. What it has set may show as a chip that opens it.
- Hover is one neutral tint for rows, options and list items. An open row is tinted; a chosen option gets an action-coloured check. Where something is chosen, as in Filters, its value stays on its label's line and ends in "…", down to the room of a short word, then the label does; the details may wrap it. Keyboard focus is one uncovered outline, apart from hover.
- The mouse pointer is a hand on everything a click acts on, a text cursor in text fields, a crosshair on charts read by moving, an arrow on anything off or busy.
- Pressing, hovering, focusing or loading moves and resizes nothing. The dock changes only inside its own place.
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
- If a chart needs a sentence to explain it, the chart is wrong.

## States

Every component and screen has a design for loading, refreshing, empty, no matches, failed, offline and long content.

- **Loading** has the shape of what is coming. Headings and controls are there at once, except on a first visit to Home: its lower sections are one shape until they have answered, 2 seconds at most, so nothing a person reads moves. A refresh keeps the old figures until the new ones arrive.
- **Empty** says what will be here and offers the one next step. No matches names the search or filters and how to clear them.
- **Failed** says what failed and what to do, where it happened, and keeps what the person typed. A retry appears on the control that failed, in the same place and size.
- **Failed in an open sheet**, panel, popover or confirmation: the failure takes the place of text that is already there, so nothing moves. For a row or switch that saves at once that is its label, and a switch goes back. For a field it is the line under it, or its label when there is no line. Beside an action or another field, an empty line is kept under the field or the pair. For a button it is the explaining line above it, and the button becomes "Try again" in the same size. The room of the longer text is kept from the start. The failure has the negative colour and an icon, and gives way on the next try, on a change to what failed, or when the sheet opens again. If the sheet closed before the answer came, it is a message instead.
- **Unclear** (the connection dropped during a change): a screen that can find out whether the change arrived does that first; where it can't, the line says to check, and the button may say "Try again".
- **Offline** shows saved data with its date, under a phone's header, and switches off changes, with the reason in words.

## Motion, vibration and sound

Motion explains where something came from or that a press was felt. It is short and uses the named timings. With reduced motion nothing moves, and a press only dims. Figures change; they don't count up. Vibration is off until the person turns it on, then marks only a saved change. There is no sound.

## Words

Few. A sentence stays only if it helps someone choose, understand a consequence or recover. No text under a chart or heading that repeats it. Tone and wording: `docs/wording.md` at the repository root.

## Logo and icons

- The logo files copy the approved masters. Never redraw, recolour or decorate them, and keep a quarter of the mark's height clear around it. The icon files are listed in `config/app-icons.ts`.
- Interface icons are Lucide, all at one stroke width, with the open page's icon slightly heavier. An icon that means something has a text equivalent.

## Enforcement

- Lint (`eslint-rules/design.js`) refuses raw colours, one-off sizes, custom focus rings and the older colours, type styles and corners. Only `src/components/ui` may use older values; other older uses are listed in `eslint-suppressions.json`, which only shrinks. An exception is a disable comment with its reason. Which lengths are one-offs is in `isOneOff`.
- Browser tests check measurements, sideways overflow, contrast and accessibility.
- A deliberate change updates value, component, catalogue and expected measurement together.
- The catalogue: `npm run dev`, then `/catalogue.html` (`?theme=dark` for dark, `?logged-out` for a message's place without the dock, `?section=buttons,tabs` for those sections alone). Measurements: `npx playwright test --project=catalogue`. Elements marked `data-force` draw hover, focus or press without the pointer.
