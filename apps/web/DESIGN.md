# Design

Why Wisp looks and behaves as it does: rules, not numbers.

- **Values** (colour, type, spacing, corners, shadow, timing) are named in `src/index.css`.
- **Components** live in `src/components/core`, each shown in every state on the catalogue page (`catalogue.html`), which only the development server serves.
- **Expected measurements** (`test/catalogue`) compare both with what the browser draws, at phone and desktop width in both themes.

Screens keep old components until rebuilt.

## The idea

Wisp is calm, warm and exact. The page is nearly empty paper, so the person's own figures stand out: one large serif total, one thin line, a list that reads easily. Character comes from proportion, type and one sparing colour, never effects. The one ornament is a ribbon: above login and sign-up, and where adding data opens.

The phone comes first, not as a small desktop: held in one hand, often for ten seconds. Desktop shows list and details side by side.

## Colour

- **Neutrals** are near-white and near-black with a trace of warmth. Small steps between page, surface and overlay give depth.
- **Mulberry** means "you can act on this" or "this is where you are". It never decorates.
- **Both themes are finished designs**; dark isn't light inverted.
- **Colour never speaks alone.** Direction, status and selection also have a word, sign or icon; incoming money a plus. Problems and destructive actions use the negative colour; the spending colour never marks a problem.
- **Categories** keep one colour and icon everywhere. A logo never replaces the category's name.

Components use the named roles only. A missing role is added there first, for both themes, contrast checked.

## Type

- **Newsreader**, a serif, gives titles, section headings and the few large totals weight without colour or boxes.
- **Geist** is for everything else, with Inter's letters for Greek, which it and Newsreader lack. Controls and rows are heavier than body text, to read as pressable.
- Amounts in lists use equal-width figures, lined up right. Only a large total shrinks its cents, on the same baseline. Screen readers get the full amount.
- A title's last two words stay together where possible. A short one shrinks up to 15% for one line, else breaks evenly.
- Named values adapt sizes to the window, never a component. `Figure` fits an amount to its room by its length, then moves it to its own line. Amounts never break. Fields on phones are at least 16 px, as iOS zooms into smaller ones.

## Space and shape

- Space separates before lines do, and lines before boxes. A box is one thing to act on, never inside another box.
- A pinned part covers all that passes under it, also past its sides (`pinned-paper`). The bar above a scroll area covers its first hairline once scrolled; a sheet's area starts under it (`under-lid`).
- Shadow belongs to what floats: the dock, sheets, menus, notices.
- A chart, its axis and the heading under it stay in place when a tab, account or period changes, except for own dates across two years. Loading, missing, empty and failed states take its room.
- Every page's content starts at the same height. The page frame (`src/components/core/page-columns.tsx`) owns that room, below 1000 px with the state line's place, and a page adds none. A back button stands 12 px before its title, at every width.
- Layout changes once, at 1000 px. Only rows change more: in a list under 17.5 rem (`phone`), which larger text reaches sooner, date and detail go below, as do a too long amount and a whole detail without room beside the amount; from 1211 px (`roomy`) a transaction's account gets a column. Beside a date (`dated-columns`) amount and category stay whole, the account joins from 1000 px if it fits, the name takes the rest. Two controls side by side may wrap or stack.
- From 320 px up, also at 150% text, everything looks right. From 250 to 319 px at usual text, everything works and is readable; small flaws are fine.
- In a window under 300 px high (400% zoom), only notices float over the page: the dock, selection bar, search line and day headings scroll with it, and a sheet's header, search and buttons with its content. A popover scrolls whole wherever its own room is too low for its header, buttons and two rows. Currency and time zone pickers keep their title.
- On touch screens every control but a calendar day (38 px at 320 px) takes presses across 44 px, and its focus ring traces that area, or its label in a sentence. A press area never covers a neighbouring link's words or text button. Only option rows, places, changeable property rows and fields grow.

## Finding your way

- **Phones:** a floating dock with Home, Transactions, Trends and Upcoming. The balance on Home opens Accounts. The dock steps aside for picked rows and the keyboard.
- **The page passes behind the dock**; its last row and anything focused stay clear of the full size.
- **The dock shrinks** after some scrolling down, past the top of the page: names fade, icons move to the middle, counts stay. Scrolling up a little, nearing the top, changing page or keyboard focus in it restores it. A list that grows or shrinks doesn't count. Tabs stay 48 px high to press.
- **The highlight slides** to the open page's tab, from where it is if pressed midway; from a page without a tab, at once.
- **Desktop:** the same names and Accounts along the top, in equal gaps; a count stands raised inside one. A transaction or merchant opens beside the list, which stays.
- **Back undoes one step**, and lands on the same day, accounts, filters and scroll position. Focus returns to what opened the view, or the next row if that one is gone.

## Sheets, panels and menus

A phone sheet and a desktop panel or popover share one content and its unfinished input, so crossing 1000 px loses nothing.

- A sheet follows the finger, stays clear of the keyboard and phone's edges, and closes step by step.
- Adding data is a page without navigation: its steps need a full screen and an address to return to. From 1000 px the title stands beside the content, at one height after the first step, lower under its ribbon; there banks or an import's transactions fill the height left and scroll alone, unless under five fit.
- **A step's buttons** stay in view and end right under the content, which fades out above them only while they hide some. Focused controls stay clear. Under 480 px high they scroll along.
- Login, sign-up, their follow-up pages and adding data share one frame, with a fixed start and equal gaps, so changing page moves no title or field; login and sign-up keep room for the Terms line.
- From 1000 px a button without a field above starts level with the title.
- Every short text (introductions, hints, messages, empty states) is balanced; a link's words stay together.
- Any other task's steps change its sheet's content. The next step fades in from the right, an earlier one from the left. A new step opens at its top, a seen one where it was left. The second press of a double click that opened a step does nothing. A sheet never opens another.
- **A searchable list** marks the row Enter would take only once the keyboard is used.
- **A menu item that leads on** has an arrow and shows its step inside the same popover or sheet, with Back to that item. In every layer with steps, Escape and a press outside go one step back, and close it on the first.
- Settings saved by choosing open at their row, those with Save in the sheet.
- **A switch under a page title** (`PageSwitch`) has one place on every page below 1000 px.
- A task through many things (Categorize) fills the phone; from 1000 px it is a dialog of one height. Buttons, amount and the line under it keep their place, and longer names grow upwards.
- A short message is one bar in the ink colour, above the dock or a page's own buttons, or at the bottom right from 1000 px, as wide as its text. One shows at a time, for four seconds, or six for a failure, warning or action; a waiting or lasting one until it is over. A swipe left, right or down dismisses it. Failures, warnings and waiting messages have an icon.
- A dialog is for a decision that must come first, such as deleting. If the page can change, it does.
- A popover keeps its side of the button; a second press closes it. A list with a search field that lacks room there slides over the button, up to its full height, and stays put while someone types. The second press of a double press on what opens a layer does nothing in that layer.
- A searchable list that has to load, or searches on the server, takes its sheet's or popover's full height at once, with grey rows, and keeps it.
- A form in a layer with an X has one button, over its full width: the X closes it, also while it saves, unless its answer must be seen first. It has no Cancel; a light action such as Reset may stand beside the button. A question without an X has Cancel in the quiet fill beside its answer, both one size.
- Closing is always visible; Escape, pressing outside and swiping down close too. A secret shown once closes only by its button, Close or Escape.

## Controls

- A view has one filled button: the action that finishes the task. Its label names the result ("Show 6 transactions"). At a layer's foot it has the same room below as beside it.
- Light actions (Clear) are coloured text, whose letters line up with the text around them: the press area reaches past them. One that can't be used now keeps its place and focus, greyed out. Icon buttons have a soft fill and a spoken name.
- A control has one place on a screen; its choice may show as a chip that opens it.
- Hover is one neutral tint for rows, options and list items. An open row is tinted; a chosen option gets an action-coloured check. Where something is chosen, its value stays on its label's line and ends in "…", down to the room of a short word, then the label does; the details may wrap it. Keyboard focus is one uncovered outline.
- The mouse pointer is a hand on everything a click acts on, a text cursor in text fields, an arrow on anything off or busy.
- Pressing, hovering, focusing or loading moves and resizes nothing; the dock changes only inside its place.
- Editable values in details are Mulberry with a faint underline, and the whole row is the button. Tags and a note have none. Facts are plain ink.

## Marks

A round mark starts a row and only decorates. One shared part draws each kind.

- **A payment or a merchant** (`PaymentMark`, `MerchantMark`), wherever a row can show a logo: the logo always wins, in its own colours, with a thin ring so a white one has an edge. Without one, the circle is solid in the category's colour, light in the dark theme, so it weighs as much as a logo beside it. A payment has its category's icon on it, a merchant the first letter or digit of its name. The colour is that of the merchant's main category. Without a category the circle is grey: a payment has a question mark, a merchant keeps its letter, also in Categorize. Payments not in Wisp yet have none, and their text starts at the edge.
- **A category by itself** (`CategoryMark`), as in a column, a list of categories or a picker: its icon in its own colour on a pale circle.
- **A tag** is a small neutral label, its name after a dot in its colour, the same everywhere (`TagLabel`). Without room for a name, a tag icon in the first tag's colour stands for it, with their number from two on.
- **An account** has its bank's logo, or the bank's initials.

## Transactions

A transaction looks the same everywhere: round mark, name, one quiet second line, amount on the right. It omits only what the page fixes for every row, like a category page's category.

- A payment in another currency shows a small grey second amount: in the main currency, or the bank's original one. The row keeps its height, except in a narrow list sorted by amount, at large text or below 320 px: there it has its own line; only that row grows.
- A row's signs never add a line or push the category away (`RowSigns`). A clock right after the name means pending and always stays. With columns, note, first tag by name, "+2" and recurring sign stand by the name; elsewhere after the category, tags as icon and count.
- Without room the recurring sign goes first, then the tag's name (ellipsis, then icon and count), then the account. No sign is cut.
- A sign can't be pressed. It says what it is under the pointer, on keyboard focus and in the row's name; on a phone the details do.
- Own transfers and currency exchanges have one row in their details, Type, and In totals only when left out or on a hidden account.
- A long list shows 50 rows, then 50 more near its end, without a button or closing line. Only a preview ends in a link. Back returns to the same place.
- Days group the list in date order, also when filtered, with a total from two payments on. Sorted by amount, each row starts with its date, with the year unless the chosen dates lie within this one.
- On phones the note on uncounted payments ends the list, also in Trends.
- Dates are a filter like the others. Sorting and exporting are in the three-dots menu. Each active filter, and any order but newest first, is an editable, removable chip. On phones they share one sideways-scrolling line that fades where more follows, with Clear all beside it; only names are cut. Under 600 px high, wrapped ones scroll away.
- Picking starts in the three-dots menu, on a row's mark or by a long press. Then a press picks, not opens.
- Details start with merchant, amount and date, then what can change, then the rest.
- A category change shows its effect before saving. Similar transactions are a separate choice.

## Charts

- A solid line is what happened, a dashed line is the comparison named beside it, hatching is missing data. These never swap meaning. A balance carried past its last day with data is fainter.
- Pointing, dragging, arrow keys, Home and End read a chart. A press keeps the day. Leaving returns the pressed or latest day. The reading's figures, headline amounts included, follow the mouse; sections with own headings await a press. The page scrolls under the finger.
- Every chart has a table with the same figures and links.
- The link under a chart names its day and amount ("On 27 Dec: €12.40"); a day without any says so and is no link. The link beside a bar names what it opens ("Open December") and keeps the accounts and comparison.
- Bars start at zero, in their category's colour. Beside money received spending keeps its own, as green would look like money received. The chosen one is stronger, labelled. A running one is outlined and paler; a line ends hollow.
- A balance's axis holds zero only when near it.
- Lines and markers never stretch.
- A chart that needs a sentence to explain it is wrong.
- A payment calendar shows the next 30 days' bills and income, the closed tab's kind quieter. Rows are equally high, a first or last week without payments low, all visit. Amounts share one notation, or all go. A pressed day narrows only the list.

## States

Every component and screen handles loading, refreshing, empty, no matches, failed, offline and long content.

- **Loading** has the shape, places and sizes of what comes, in one grey. A count or total that comes later has its room from the start, and the action beside it one place in every state. That room depends on width and text size, never on loaded figures. A Home section opens at this device's last height or its grey rows', never shrinking while loading, failing or changing period. Only a first visit's Try again and more categories may move what follows. Headings and controls come at once, but grey below anything of unknown height: only grey shapes may move. With nothing saved, for 2 seconds at most, Home's and Trends' lower sections stay grey while notes on missing data may come, as do words beside the total and Trends' tabs. A first visit's page waits for the main currency's answer. Pages without data stay grey until file import is known, 1.8 seconds at most. A refresh keeps old figures and notes until it ends; a switched list for 200 ms.
- **A page before its data** is the page without answers under one message. Real headings and dates stay; no amount is made up. _Nothing yet_, or no main currency: thin, still lines, open circles. _On its way_: grey shapes with one slow sweep; after a bank's silent day, a clock and still lines. _Recalculating_: only waiting amounts are grey. Only the message is read aloud and in the Tab order; dead choosers are dimmed. When data comes the message folds away. A failed bank is named.
- **Empty** says what will be here and offers the one next step. No matches names the search or filters and how to clear them.
- **Failed** says what failed and what to do, where it happened, and keeps what was typed. A retry appears on the control that failed, in the same place and size. A line in a row of fixed height only names what failed.
- **The answer to a press** appears where the press was. A button that sends again keeps its size: "Sending…", what was sent, the wait, ready.
- **Failed in a page's form:** a field's problem takes its label's place, and one about the whole form stands in the gap above the button. One line moves nothing, a longer one what is below, once: its room stays until the next page. Nothing else moves the page. What doesn't fit beside a label goes below the field.
- **Failed in an open sheet**, panel, popover or confirmation: the failure replaces text already there, so nothing moves. For a row or switch that saves at once that is its label, and a switch goes back. While saving, its line says "Saving…", it keeps the focus, and no switch there can be pressed. For a field it is the line under it, else its label. Beside an action or another field, keep an empty line under the field or the pair. For a button it is the explaining line above it, and the button becomes "Try again". The longer text's room is always kept. It has the negative colour and an icon, and gives way on the next try, a change to what failed, or when the sheet reopens. If the sheet closed first, it is a message.
- **Unclear** (the connection dropped during a change): a screen that can find out whether the change arrived does so first; otherwise the line says to check, and the button may say "Try again".
- **Offline** shows saved data with its date and switches off changes, saying why.
- **The state line** says that figures are older: offline, or after a failed refresh. Its place stays free: above a phone's title, or in the top bar against the profile button.
- **A whole page or window without content** (missing, broken, can't open) has a title, a sentence or two and what to do, in the middle. Alone, it starts with the symbol; inside the app with an icon.

## Motion, vibration and sound

Motion explains where something came from or that a press was felt. It is short and uses the named timings. With reduced motion nothing moves, and a press only dims. Figures don't count up. Vibration is off until the person turns it on, then marks only a saved change. There is no sound.

## Words

A sentence stays only if it helps someone choose, understand a consequence or recover. None repeats the chart or heading above it. Tone and wording: `docs/wording.md` at the repository root.

## Logo and icons

- The logo files copy the approved masters. Never redraw, recolour or decorate them, and keep a quarter of the mark's height clear around it. The full name and the symbol never stand together.
- Interface icons are Lucide at one stroke width, heavier for the open page and smallest marks. Icons that mean something have a text equivalent. Beside serif letters they stand level.

## Enforcement

- Lint (`eslint-rules/design.js`) refuses raw colours, one-off sizes (`isOneOff`), custom focus rings, components restyled in use and the older colours, type styles and corners. Only `src/components/ui` may use older values; `eslint-suppressions.json` lists others and only shrinks. An exception is a disable comment with its reason; for restyling, an entry in `eslint.config.js`.
- The catalogue: `npm run dev`, then `/catalogue.html` (`?theme=dark`, `?logged-out` without the dock, `?section=buttons,tabs`). Measurements: `npx playwright test --project=catalogue`. Elements marked `data-force` draw hover, focus or press without the pointer.
