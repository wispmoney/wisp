# Design

How Wisp looks and behaves: rules, not numbers.

- **Values** (colour, type, spacing, corners, shadow, timing) are named in `src/design-values.css`.
- **Components** live in `src/components/core`, each in every state on the catalogue page.
- **Expected measurements** (`test/catalogue`) compare both with the browser's drawing.

## The idea

Wisp is calm, warm and exact. On nearly empty paper the person's figures stand out. Character comes from proportion, type and one sparing colour, never effects. The one ornament is a ribbon, above login, sign-up and the start of adding data.

The phone comes first: one hand, often ten seconds.

## Colour

- **Neutrals** are a slightly warm near-white and near-black; both themes are finished designs.
- **Mulberry** means "you can act on this" or "you are here". It never decorates.
- **Colour never speaks alone.** Direction, status and selection also have a word, sign or icon; incoming money a plus. Problems never use the spending colour.
- **Attention colour:** works, but late, old, incomplete or ending soon, and can be acted on. **Negative colour:** refused, failed or expired, destructive actions, amounts gone the wrong way.
- **Categories** keep one colour and icon everywhere. A logo never replaces the category's name.

The themes differ in colour only. Components use the named roles; add a missing role for both themes, contrast checked.

## Type

- **Newsreader** is for titles, section headings and the few large totals.
- **Geist** is for the rest, Inter for Greek. Controls and rows are heavier, to read as pressable.
- Amounts in lists use equal-width figures, lined up right; screen readers get them in full.
- A title's last two words stay together where possible. A short one shrinks up to 15% for one line, else breaks evenly.
- Named values adapt to the window, never a component. `Figure` fits an amount to its room; amounts never break. Fields on phones are at least 16 px, or iOS zooms in.

## Space and shape

- Space separates before lines, and lines before boxes. A box is one thing to act on, never inside another box.
- A pinned part covers all that passes under it, also past its sides (`pinned-paper`). The bar above a scroll area covers its first hairline once scrolled; a sheet's area starts under it (`under-lid`).
- What scrolls fades where more follows, clear of pinned parts. From 1000 px the page doesn't, nor on phones at the window's edge.
- A phone title's controls share its line or drop together.
- Shadow belongs to what floats: dock, sheets, menus, notices.
- A chart, its axis and the heading under it stay in place when a tab, account or period changes, except for own dates across two years. Every other state takes its room.
- Every page's content starts at the same height. The page frame (`src/components/core/page-columns.tsx`) owns that room, below 1000 px with the state line's place. Back stands 12 px before its title.
- Layout changes once, at 1000 px. Only rows change more: in a list under 17.5 rem (`phone`), which larger text reaches sooner, date and detail go below, as do a too long amount and a whole detail without room beside the amount; from 1211 px (`roomy`) a transaction's account gets a column. Beside a date (`dated-columns`) amount and category stay whole, the account joins from 1000 px if it fits, the name takes the rest. Two controls side by side may wrap or stack.
- A column beside the page stays exactly where it starts. Too tall for the window, a title scrolls along, a list by itself, search lines and day headings first.
- From 320 px up, also at 150% text, everything looks right. From 250 px at usual text, everything works and reads; small flaws are fine.
- In a window under 300 px high (400% zoom), only notices float: dock, selection bar, search line and day headings scroll with the page, a sheet's header, search and buttons with its content. Popovers and sheets with buttons scroll whole when header, buttons and two rows lack room above any keyboard. Currency and time zone pickers keep their title.
- A name about to go wraps whole.
- On touch screens every control but a calendar day (38 px at 320 px) takes presses across 44 px, and its focus ring traces that area, or its label in a sentence. A press area never covers a neighbouring link's words or text button. Only option rows, places, changeable property rows and fields grow.

## Finding your way

- **Phones:** a floating dock with Home, Transactions, Trends and Upcoming. The balance on Home opens Accounts. The dock steps aside for picked rows and the keyboard.
- **The page passes behind the dock**; its last row and anything focused stay clear of the full size. It shrinks to icons and counts on scrolling down, until scrolling up, a new page or keyboard focus.
- **Desktop:** the same names and Accounts along the top, in equal gaps, a count raised inside one.
- **Back undoes one step**, and lands on the same day, accounts, filters and scroll position. Focus returns to what opened the view, else the next row.

## Sheets, panels and menus

- A sheet follows the finger and stays clear of keyboard and phone edges. Room below its content equals the sides'.
- A form says what it does under its title, read out with it, and a choice's effect beside it.
- Adding data is a page without navigation, with its own address. From 1000 px the title stands beside the content, at one height after the first step, lower under its ribbon; there banks or an import's transactions fill the height left and scroll alone, unless under five fit.
- **A step's buttons** stay in view right under the content; in a full-height phone sheet at its foot, spare room above them. Focused controls stay clear. Under 480 px high they scroll along.
- Login, sign-up, their follow-up pages and adding data share one frame with a fixed start and equal gaps, so nothing moves.
- From 1000 px a button without a field above starts level with the title.
- Titles, centred text and buttons are balanced, the rest `text-pretty`. A link's words stay together.
- **Details** (transaction, recurring payment, merchant, account) open over the page, from 1000 px beside their own page's list. Further ones are steps; the X returns where the first opened.
- Other tasks' steps change their sheet's content. A new step opens at its top, a seen one where it was left. A double press does nothing in what its first opened. A sheet never opens another.
- **A searchable list** marks the row Enter would take only once the keyboard is used. Escape first clears any search field with text. Quick search (from 1000 px) starts with its field.
- **A menu item or tag that leads on** has an arrow and shows its step inside the same layer, with Back to that item. In every layer with steps, Escape and a press outside go one step back, closing it on the first.
- Settings saved by choosing open at their row, others in the sheet.
- **To do**'s dot means only bank access or a failing sync, in its tasks' strongest colour.
- **A switch under a page title** (`PageSwitch`) has one place on every page below 1000 px.
- A task through many things (Categorize) fills the phone; from 1000 px it is a dialog of one height. Buttons, amount and the line under it keep their place; longer names grow upwards.
- A short message is one bar in the ink colour, as wide as its text, above the dock, a page's own buttons or an open sheet (without room, its buttons), from 1000 px at the bottom right. One at a time; a waiting button needs none. Failures, warnings and waits have an icon.
- A popover keeps its side of the button; a second press closes it. One from a field has its exact width. Without room a searchable list slides over the button and stays put while typing.
- **Height.** If a phone sheet's step has a searchable list or can fill the screen, every step has the full height (`fillsPhone`). Others follow their content and slide between steps ("change"). From 1000 px only a searchable list keeps one height.
- A layer's form with an X has one full-width button and at most a light one (Reset). The X also closes it while saving, unless its answer must be seen. A question (dialog) is for a decision that comes first and has a quiet Cancel beside its answer, both one size, without an X.
- Closing is always visible; Escape, a press outside and swiping down close too. A secret shown once closes only by its button, Close or Escape.

## Controls

- A view has one filled button: the action that finishes the task. Its label names the result ("Show 6 transactions"). Once done, the next step's button leads, in place. At a layer's foot, equal room below and beside.
- Light actions (Clear, Reconnect) are coloured text in line with the text around. What can't be used now (offline, busy) keeps place and focus, greyed; a choice that can never apply isn't shown. Icon buttons have a soft fill and spoken name.
- A control has one place. A choice that narrows a page's figures or list is a filter chip under its controls, which opens it.
- Rows and options share one neutral hover tint. An open row is tinted; a chosen option gets an action-coloured check. Where something is chosen, its value stays on its label's line and ends in "…", down to the room of a short word, then the label does; the details may wrap it. Keyboard focus is one uncovered outline.
- Pressing, hovering, focusing or loading moves nothing; the dock changes only inside its place.
- Editable values in details are Mulberry with a faint underline (not tags or a note), the whole row the button. Facts are plain ink, one per row (`PropertyRow`), on one line if it fits; a history row has its change under the amount. A section title's action is coloured text.

## Marks

A round mark only decorates. One part draws each kind.

- **A payment or a merchant** (`PaymentMark`, `MerchantMark`), in any row: a logo wins, in its colours, with a thin ring. Without one, the circle is solid in the category's colour, light in the dark theme. A payment has its category's icon and colour, a merchant its name's first letter or digit in its main category's colour. Without a category it is grey: a payment has a question mark, a merchant its letter. Payments outside Wisp have none.
- **A category by itself** (`CategoryMark`): its icon in its own colour on a pale circle.
- **A tag** is a small neutral label, its name after a dot in its colour (`TagLabel`). In tooltips, dot and name; a whole one opens none. Without room, an icon in the first tag's colour stands for them, with their number from two on.
- **An account** (`BankMark`) has its bank's logo or initials; its type is in words.

## Transactions

A transaction looks the same everywhere: round mark, name, one quiet second line, amount right, less only what the page fixes for every row.

- A payment in another currency shows a small grey second amount: in the main currency, or the bank's original one. In a narrow list sorted by amount, at large text or below 320 px it has its own line; only that row grows.
- A row's signs never add a line or push the category away (`RowSigns`). A clock right after the name means pending and always stays. With columns, note, first tag by name, "+2" and recurring sign stand by the name; elsewhere after the category, tags as icon and count.
- Without room the recurring sign goes first, then the tag's name (ellipsis, then icon and count), then the account. No sign is cut.
- A sign can't be pressed. Hover, keyboard focus and the row's name say what it is; on a phone the details.
- Own transfers and currency exchanges have one row in their details, Type, and In totals only when left out or on a hidden account.
- A long list shows 50 rows at a time, without a button or closing line. Only a preview ends in a link.
- Days group a date-ordered list, also when filtered, with a total from two payments on. Sorted by amount, each row starts with its date, with the year unless the chosen dates lie within this one.
- On phones the note on uncounted payments ends the list, also in Trends.
- The three-dots menu sorts and exports. Each active filter, dates too, and any order but newest first, is an editable, removable chip. On phones they share one sideways-scrolling line, with Clear all beside it; only names are cut. Under 600 px high, wrapped ones scroll away.
- Picking starts in the three-dots menu, on a row's mark or by a long press; then a press picks.
- Details start with merchant, amount and date, then what can change, the rest. A category change shows its effect before saving; similar transactions are a separate choice.

## Charts

- A solid line is what happened, a dashed one the comparison named beside it, hatching, from the last known day to the next, is missing data. These never swap meaning. A balance carried past its last day with data is fainter.
- A running period's line chart covers the whole period. The solid line ends at the last day counted, on the first day as one dot. On Spending the dashed one runs to the period's last day, and what the whole period usually comes to ("€1,993 by 30 Nov") stands right above or below it at its end, or further left where the end is taken, with no grid line between them. It is clear of every line and date, gives way to a day read there, and is left out where no such place is clear. Days to come are only room: they can't be read.
- Pointing, dragging, arrow keys, Home and End read a chart. A press keeps the day. Leaving returns the pressed or latest day. The reading's figures, headline amounts included, follow the mouse; sections with own headings await a press. The page scrolls under the finger.
- Every chart has a table with the same figures and links, opened on its heading's line, else below.
- The link under a chart reads "On 27 Dec: €12.40"; an empty day says so, without a link. A bar's link names what it opens ("Open December"), with accounts and comparison.
- Bars start at zero, in the spending colour, on a category's page in its own, an account's in ink. Green means money received. The chosen one is stronger, labelled. A running one is outlined and paler; a line ends hollow.
- A balance's axis holds zero only when near it.
- Lines and markers never stretch. A chart that needs explaining is wrong.
- A payment calendar shows the next 30 days' bills and income, the closed tab's kind quieter. Amounts share one notation, or all go. A pressed day narrows only the list.

## States

Every component and screen handles these, and long content.

- **Loading** has the shape, places and sizes of what comes, in one grey. Room is held only for what can come in this view: a later count or total has it from the start, the action beside it one place. It depends on width and text size, never on figures to come. A Home section opens at this device's last height or its grey rows', never shrinking while loading, failing or changing period. Only a first visit's Try again and more categories move what follows. Headings and controls come at once, but grey below anything of unknown height: only grey shapes may move, except on a first visit, when a rare message pushes the controls below it down together. With nothing saved, what Trends' notes could push waits for its total, then 2 seconds at most for dates; words beside Home's total, Trends' tabs and Transactions' rows, 2 seconds. A first Home fills from the top, after Spending and Total balance. First visits wait for the main currency. Pages without data stay grey until file import is known, 1.8 seconds at most. A refresh keeps old figures and notes until it ends; a switched list for 200 ms.
- **A page before its data.** _Nothing yet_, no main currency, a failed or day-late first fetch, every account hidden: title, one message close under it, nothing else but Accounts' list (such a fetch: its bank's line). _On its way_: under the message real headings and dates, dimmed choosers and grey shapes, one slow sweep, unread, outside the Tab order, without made-up amounts. _Recalculating_: only waiting amounts grey. With data the message folds away.
- **Empty** says what will be here and offers one next step. No matches names the search or filters and how to clear them. A period without data says why, once per page; its step names one with data; known amounts show, missing days noted. Without the page's main figure: display type, the chart's place kept (unless never known), sections below give way. An empty section or side column: text size, no room, a step only where useful. Zero is not empty.
- **A message in a page** has an icon, title, what to do. One that can be pressed or closed has a thin frame, one distance inside on every side and its X in the top right corner; a failure or warning there a faint ground. Words in place of content and a form's failures have none (a drop area keeps its own). A failure or warning about someone's money, bank or action colours icon and title; a section that couldn't load stays quiet.
- **Failed** says what failed and what to do, where it happened; typed text stays. A full-page one isn't repeated beside it. A retry appears on the failed control, in the same place and size. A line in a row of fixed height only names what failed.
- **The answer to a press** appears where the press was. A button that sends again keeps its size: "Sending…", what was sent, the wait, ready.
- **Failed in a page's form:** a field's problem takes its label's place, and one about the form stands in the gap above the button. One line moves nothing, a longer one what is below, once: its room stays until the next page. What doesn't fit beside a label goes below the field.
- **Failed in an open sheet**, panel, popover or confirmation: the failure replaces text already there, so nothing moves. A row saving at once gives its label. A switch goes back and gives the line under its name; among others, long ones may add one. While saving, it says "Saving…", keeps focus, and no switch there works. A field gives the line under it, else its label. Beside an action or another field, keep an empty line under both. For a button it is the line above, in the buttons' own space (8 px both sides), and the button becomes "Try again". One known on opening takes the introduction's place. Else the longer text's room is kept. It has the negative colour and an icon, until the next try, a change to what failed, or reopening. Once the sheet is closed, it is a message.
- **Unclear** (connection lost during a change): the screen checks whether it arrived; if it can't, the line says to check, and the button may say "Try again".
- **Offline** shows saved data with its date and switches off changes, saying why.
- **The state line** says figures are older: offline, or after a failed refresh. Its place stays free: above a phone's title, or beside the Settings button.
- **A whole page or window without content** (missing, broken) has a title, a sentence or two and what to do, centred.

## Motion, vibration and sound

Motion says where something came from or that a press was felt. The next step, or a screen over another, fades in from the right; any way back from the left. Places don't slide. With reduced motion nothing moves; a press dims. Figures don't count up. Vibration is off until turned on, then marks saved changes. No sound.

## Words

Tone and which sentences stay: `docs/wording.md` at the repository root.

## Logo and icons

- Never alter the logo files; keep a quarter of the mark's height clear around. Full name and symbol never stand together.
- Icons are Lucide at one stroke width, heavier for the open page and smallest marks. Meaningful icons have text; a wallet means accounts, `Landmark` a bank. A crossed eye means not shown (on a password: hide it), a crossed circle shown but not counted. Beside words they stand level with capitals.

## Enforcement

- Lint (`eslint-rules/design.js`) refuses raw colours, one-off sizes (`isOneOff`), custom focus rings, `dark:` classes, own scrolling boxes, components restyled in use and the older typeface and corners. Exceptions: a disable comment with its reason; for restyling, an entry in `eslint.config.js`.
- The catalogue: `npm run dev`, then `/catalogue.html` (`?theme=dark`, `?logged-out`, `?section=buttons,tabs`, `?headings` alone).
