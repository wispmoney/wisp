# Wisp

Wisp shows people their spending and income across the bank accounts they connect or import.

## Language

**Account-history writer**:
The one way a write to an owner's transaction history (a **sync**, an import, a doubtful or never-sent row, a removed import, a correction or its **undo**) starts: it takes the write's locks in one fixed order before any row is touched. Inside it, recording a bank fetch for an account, or adding file rows to an account, runs that account's steps in one fixed order too.
_Avoid_: import transaction, sync transaction, lock helper

**Account name**:
What Wisp calls an account wherever it appears: the owner's own name for it, else the bank's description of it, else the holder's name, else its type. Accounts of one owner that share a name are told apart by as little as needed, in a fixed order: the bank before the name, then the currency, the type and the last digits after it. A bank never stands in for the name of its account.
_Avoid_: bank account label, bank name (for an account)

**Activated account**:
An account that has completed a file import. Its activation day is the day of that first import, stored on the account and kept when the import or the account is removed. The account counts measure returning from it.
_Avoid_: active user, onboarded

**AI categorization**:
The owner's switch in Settings › Categories, on by default. Off, new transactions are never sent to the AI to be categorized and stay **uncategorized**; the **own-transfer** and exchange rules still run, and categories already given stay. Reading a new file's columns and finding merchant logos still use the AI.
_Avoid_: AI switch, smart categories

**AI allowance**:
How many of an account's transactions the AI may categorize: it holds a maximum and refills a little each day, larger for subscribers (accounts with **bank sync**, until paid plans exist). Each transaction whose AI category lands uses one; a failed call, a category the owner sets and an **operator** re-run over history use none. Transactions past it **wait**.
_Avoid_: quota, credits, AI limit

**AI usage record**:
What one billed model call cost: its account, its kind (categorizing, categorizing again after a merchant lookup, identifying merchants, checking merchant websites, mapping a file's columns), the model, its token counts, the searches it read and its cost at list price. It holds no transaction, merchant or file content. A deleted account's records stay without the account, because the money was spent.
_Avoid_: AI log, call log, spend row

**Anonymous tally**:
The row a deleted account leaves for the account counts: its **source tag**, sign-up week, activation week, and whether it was returning. It holds nothing that leads back to the account.
_Avoid_: deleted-account log, archive

**Bank identity**:
The bank an account is held at, as Wisp records it: the institution name of its connection, of the bank a statement format belongs to or of the bank an owner named for a layout, or a BIC a statement states. A name never equals a BIC. A currency exchange happens inside one bank, so exchanges among imported files pair only within one bank identity. It never names an account: a statement giving an id that is no IBAN another bank than its account records is refused. An account made from files takes its bank from the first drop giving one (the strongest evidence of that drop) and keeps it while it has rows, unless the owner sets its bank; it goes only with the account. The owner can set the bank of an **imported account**, never of a synced one, and their choice counts as the bank identity everywhere. Wherever Wisp names an account's bank (Accounts, its transactions, the choices when it asks which account a statement belongs to), a name identity shows in the spelling it came with; an account with only a BIC, or none, shows the bank named by the files it was made from, else Unknown bank. Files reach an imported account by its current bank only.
_Avoid_: institution key, bank code

**Bank sync**:
An account's permission to connect banks and have them **synced**. Accounts made before file-first sign-up keep it; new accounts get the server's default (off) and import statement files. Taking it away ends every bank access the account gave and keeps all its data.
_Avoid_: live sync tier, banking enabled, integration

**Common covered day**:
The earliest of the last covered days of the accounts a report counts: every shown account, or those its **report scope** chooses. Every report stops there, on the web, in AI tools and through access tokens, so a late bank's missing days never look like days without spending. An **out-of-date account** takes no part, unless all of them are out of date: then it is the newest of their covered days. A period after it has unknown totals, not zero, and so does one with neither a covered day nor a transaction of any kind.
_Avoid_: cut-off date, sync date

**Data coverage**:
The days an owner's data has come in for, per shown account (a hidden one covers nothing): from its first transaction (or the earlier day its **sync** recorded covering) through its own last covered day, the newest day its sync fetched transactions for or its newest imported statement runs to. Only gaps something recorded are left out: missing entries between two imported statements (until the bank's sync covers those days), and the days before a **reconnect's** sync took over. A gap nothing records counts as covered. The newest covered day across accounts is the **last covered day**; a day after it is not in yet, which is not the same as a day with no spending. Reports count only through the **common covered day**, which a late account can hold before it.
_Avoid_: freshness, sync range, data gap

**Derived-data refresh**:
Bringing the values Wisp computes from an owner's transaction history (reporting currency, currency exchanges, **own transfers**, categories, merchant logos) up to date after a write to that history.
_Avoid_: post-sync hook, follow-up steps, after-write steps

**Export all data**:
A zip the owner asks for in Settings › Your data, with the password asked again: the transactions as Wisp's own CSV, which imports again, and a JSON of everything the account holds. It is built in the background, emailed about, and downloadable by the owner for 24 hours, then deleted. **Export this view** is the Transactions list's filter as the same CSV, downloaded at once.
_Avoid_: backup, takeout

**Free pool**:
The part of the monthly AI credit free accounts share, counted in the money their model calls cost. Each account's newest transactions go first; older history stops a little before the pool is used up, and past it free accounts' transactions **wait** for the next month. Subscribers are outside it.
_Avoid_: shared quota, free budget

**Hidden account**:
An account the owner hid: it leaves the account lists and the balance total, its transactions count in no total (as if each were **left out of totals**), and Accounts lists it only after Show hidden. The Hide from lists and totals switch in its panel shows it again. Its transactions stay in the list, marked, and its balance stays on the account. Removing an account deletes it instead, and only an **imported account** can be removed on its own.
_Avoid_: archived, closed, inactive

**Imported account**:
An account whose data comes from statement files the owner imports, labelled Imported on Accounts ("Imported · up to 9 Dec"), beside **synced accounts** under its bank. It sits on **Imported files**.
_Avoid_: manual account, offline account, unlinked account

**Imported files**:
The connection that holds an owner's **imported accounts**, beside their live bank connections. Its accounts change when the owner imports or removes files, when removing a bank keeps that bank's accounts here, when **reconnecting** that bank takes them back, and when a **join** moves one into a **synced account**. Code and the API use the name; Accounts groups these accounts by their bank instead.
_Avoid_: file connection; naming this connection "statement files" (the files themselves are statement files)

**Import reminder**:
An owner's monthly email for one of their imported-files accounts, off until they turn it on in Settings › Notifications. Their reminders share a day of the month, which they choose from 1 to 28. A reminder day within 14 days after an import into that account sends nothing and counts for nothing. It stops after two in a row with no import into that account, and that account's next import starts it again; the link in each email turns it off without logging in. Only accounts made after import reminders existed are asked on Home to set one. Separately, Home lists an imported-files account whose newest import is more than 35 days old as a statement to import.
_Avoid_: statement reminder, nudge, digest

**Inactive account**:
An account unused for 24 months: no visit and no request with an access token. An import needs a visit, so import records count only as a backup for a visit that failed to save. A login seen after the stored last use is another: it keeps the account and stops its warnings. Token use is not a visit, so it changes no account counts. Wisp emails its owner at 23 months and again 15 days before the deletion day, then deletes it the normal way, leaving its **anonymous tally**. The deletion day is always at least a month after the first email and 14 days after the second, and any use voids both emails. The **operator** and **not-counted** accounts are never deleted this way. Accounts made before the rule count their unused time from the day it began, since no visit was stored before.
_Avoid_: dormant, abandoned, expired

**Internal movement**:
An **own transfer** or a currency exchange: money that moves between an owner's own accounts or currencies, which counts in no spending or income total.
_Avoid_: own transfer (for the pair), money movement

**Join**:
Moving an **imported account** into the **synced account** it is the same as, after the owner connects that bank. Wisp asks once, when it finds a pair with the same IBAN and currency (offered ticked) or the same bank and currency with no IBAN (offered unticked). Joining keeps the imported history; on days both have, the bank's transactions stay, with the owner's category, **note** and **tags** from the imported ones they replace. A join can be undone for one hour, if no sync, import or edit changed the joined account's transactions since: both accounts come back as they were, and the pair is kept apart. A pair the owner leaves unticked is kept apart and not offered again.
_Avoid_: link, merge, combine

**Leave out of totals**:
An owner's choice that one of their transactions counts in no total (spending, income, **merchants**, **recurring payments**, the AI assistant's reads), as **own transfers** and currency exchanges never do; the transaction stays in their list, marked as left out, and in their balances, because the money did move. Putting it back counts it again.
_Avoid_: exclude, hide, ignore

**Left over**:
What came in during a period minus what went out, below zero when more went out. It counts what the spending and income totals count, so **internal movements** and what is **left out of totals** are not in it. **Trends** headlines it for periods that have ended: while one runs, income that comes late in it would make it look like a shortfall, so only the chart's reading names it, marked "so far". The usual left over is the average of the newest six complete months before, shown once three exist.
_Avoid_: kept, saved, net, surplus

**Main currency**:
The one currency an owner's totals are shown in; amounts in other currencies are converted into it.
_Avoid_: reporting currency (in the UI), base currency, currency for totals

**Merchant**:
Anyone an owner pays or is paid by, income included. The names it goes by on statements make one merchant. Its panel shows what went to and came from it and lists every payment; **Trends** opens it, and so does the Merchant row in a transaction's details. Code and the API call it a merchant group.
_Avoid_: payment history, payee, counterparty

**Missing days**:
In a report, the days inside its period that an account's **data coverage** leaves out, between the account's first and last covered days. Spending on both sides of them counts, the period is compared with nothing, and no later period is compared with it. Days before an account's first covered day or after an **out-of-date account's** last are not missing days, even when no account covers them.
_Avoid_: gap, hole

**Month start day**:
The day of the month an owner's months start on, 1 to 31, and 1 until they change it, so a month can run from payday to payday. A month starts on it, or on the last day of a month too short for it, and ends the day before the next one starts, so no day is skipped or counted twice; it is named after the calendar month it starts in. Quarters and years are made of these months, a year starting with January's. Reports with a **report scope** count these months; reports without one count calendar months.
_Avoid_: billing cycle, financial month, pay period

**New account**:
In a report, an account whose first covered day is inside the report's period, or after the start of the oldest period it is compared with. It counts from that day, and the **usual pace** stays.
_Avoid_: recent account

**Not counted**:
An account the account counts leave out, such as the owner's own and test accounts. Deleting it leaves no **anonymous tally**.
_Avoid_: excluded, internal account

**Note**:
An owner's own free text on one of their transactions. It goes with the transaction and changes nothing Wisp computes.
_Avoid_: comment, memo, description

**One-off purchase**:
A payment in the biggest 5% of the owner's own purchases over the 12 months up to the end of the period shown, that belongs to no **recurring payment**. Money sent to a person or another account is not a purchase. **Trends** lists one without a category too; Home's **Stands out** names it once it has one. An owner with fewer than 60 purchases in that time has no such bar: their biggest ones outside recurring payments count.
_Avoid_: large purchase, big expense, outlier

**Operator**:
The account that runs Wisp, set by ops and never through the app. It opens the stats page only from a session that passed **two-factor authentication**.
_Avoid_: admin, superuser

**Out-of-date account**:
In a report, an account whose last covered day is too long before the report's date (`MAX_DAYS_BEHIND`), or that has no data. Its transactions count, but it doesn't hold the **common covered day** back, and the days after its last covered day are not **missing days**.
_Avoid_: stale account, inactive account, late account

**Own transfer**:
A transaction that moves money between two of an owner's own accounts. Wisp recognizes it or the owner marks or unmarks it; a choice that gives the answer Wisp already gives is not kept, so Wisp's pairing applies. It counts in no spending or income total.
_Avoid_: money movement, transfer between accounts

**Pending provider delete**:
A reference at a bank data provider (a session, a connection or a whole user) that Wisp has dropped and the provider has not yet confirmed deleted. Wisp keeps it, encrypted, and retries until the provider confirms it or reports it already gone. After the last retry it is given up but kept, so the **operator** can revoke it by hand.
_Avoid_: disconnect retry, pending close, revocation job

**Possible duplicates**:
Rows of an imported file that may already be in Wisp, which the owner answers one by one: the same transaction as one already there, or a new one. A saved answer is final. In code and the API they are doubtful rows.
_Avoid_: to check, need a look, rows to check

**Reconnect**:
Giving Wisp a bank's access again after it ends or before it runs out, so that the bank connection can **sync** again.
_Avoid_: re-authorize, renew consent

**Recurring change**:
A bill whose price went up or down in a month, or a new **recurring payment** first made in it, shown on **Trends** at that month's price. Wisp calls one new only when the account's data goes back far enough to show that no earlier payment is missing.
_Avoid_: price alert, subscription change

**Recurring payment**:
A series of payments to or from one **merchant** that Wisp finds repeating on a rhythm, such as monthly or yearly, listed on **Upcoming** with when the next one is due. The owner can hide one with "Hide from recurring bills and totals", which folds it away on Upcoming and takes it out of Upcoming's totals only; its transactions still count everywhere else. One that stopped is ended. Code and the API call it a recurring series.
_Avoid_: subscription, standing order

**Report scope**:
What a request limits a report to: the owner's shown accounts it counts, the owner's **month start day**, and the report's period. Without one, a report counts every shown account in calendar months; either way it counts through the **common covered day** and names the days and accounts it counted. Counting transactions by category without a scope is not a report: like the transaction list, it counts every account, hidden ones too, through the day asked for. A scoped report's period is a week (from Monday), a month, a quarter, a year or a custom range; a custom range is compared only with the range as long just before it. When the scope carries the period, every report given that scope counts those days, so a total, its chart, breakdown and transactions can't disagree; a chart's first and last periods are cut to them. The reports over spending, income, balances and **recurring payments** take one, as do a **merchant's** history and the transaction list; a merchant's details, the changes in recurring bills and the list's totals don't. Recurring payments keep calendar months, since bills fall due by calendar date, and leave the period aside. A recurring payment belongs to the account its latest payment came from, with its whole history. Merchant and **tag** comparisons also name the ones with spending in a compared period and none in this one.
_Avoid_: view, account filter

**Returning account**:
An **activated account** that, at least 21 days after its activation day, added rows with an import it kept, or opened the app within the last 30 days.
_Avoid_: retained, active user

**Sign-up pause**:
Sign-up refusing new accounts for the rest of the day (Amsterdam time) once the day's sign-ups reach the **operator's** daily limit; the operator is emailed when it starts. A limit of 0 closes sign-up until it is raised.
_Avoid_: sign-up cap, freeze, closed beta

**Source tag**:
Where an account's owner came from, saved at sign-up: the `ref` the visitor's link carried and the host of the site that sent them. An account with neither is "direct".
_Avoid_: campaign, UTM, attribution

**Stands out**:
What is unusual for the owner this month, or in a scoped report's period, shown on Home as at most four lines: a category well above or below what they spent by the same day in earlier periods of the same kind, a **recurring payment** that went up, a new recurring payment, or a **one-off purchase**. It is always measured against the owner's own spending, never a fixed amount. Recurring payments are left out of the category comparison.
_Avoid_: anomaly, alert, insight

**Statement placement**:
Which account each statement in an import goes to: the one the owner chose, a **synced account** it fits, or an **imported account**, made when there is none yet. When Wisp cannot tell, it asks the owner before anything is saved. The preview and the import place a statement by the same rules.
_Avoid_: target, routing, account matching

**Support banner**:
One line of text the **operator** sets for every owner and visitor when something is broken or the operator is away. It shows on Help and at the top of Settings; empty means none. Owners whose data is affected are also emailed.
_Avoid_: announcement, status message, incident notice

**Sync**:
Wisp fetching a live bank connection's new transactions and balances from the bank.
_Avoid_: synchronization, refresh, update

**Synced account**:
An account on a live bank connection, labelled Synced on Accounts ("Synced 2h ago"). Its bank is its connection's; the owner cannot change it.
_Avoid_: linked account, connected account

**Tag**:
A label an owner makes and puts on any of their transactions, across categories, to group them (a trip, a renovation). A transaction can carry several; filtering by a tag lists its transactions with their total. Each tag has one of eight tag colours, kept apart from the category colours; a new tag takes the colour the owner's tags use least, the earlier one in the palette on a tie. Merging a tag into another gives its transactions the kept tag (once, if they had both), including imported rows **sync** removed when they are added back, and deletes it. Deleting a tag takes it off every transaction and leaves the transactions. Not the same as a **source tag**.
_Avoid_: label, group, project

**Trends**:
The page that compares an owner's spending over a period with usual and shows what it went on, by category, **merchant** or **tag**. Its address is `/trends`.
_Avoid_: Insights, analytics, reports

**Undo**:
Taking back an owner's newest correction, within an hour: a category with the transactions that followed it, or a **tag** or **leaving out of totals** put on several at once. Each transaction returns to its earlier state, including where its category came from. One the owner edited since in any way (even back to the same value), or one deleted, is left alone and counted as skipped; for a category, so is one whose category or **own-transfer** recognition changed since by other means. A change from the bank, such as a new description, doesn't stop it.
_Avoid_: revert, rollback, restore

**Two-factor authentication**:
An owner's choice that login asks, after the password, for a code from an authenticator app or one of 10 backup codes, each code working once. The same code is asked again with the password before a risky action (the re-ask).
_Avoid_: two-step login, MFA, and 2FA outside its one mention in Help. "Two-factor" alone only as the Security row's label and in its form's title, where the full name doesn't fit.

**Uncategorized**:
An owner's transactions that wait for them to pick a category: those the AI could not place, those whose categorization failed, and those imported while the owner had **AI categorization** off. The count beside the Transactions title lists them, and Categorize walks through them one at a time. A transaction stops being uncategorized when the owner picks its category; the categories the AI suggests for a row it could not place are options to pick from, never a guess to confirm. **Waiting** transactions and those still being categorized are not counted. A breakdown's Uncategorized line is wider: every transaction of its period without a usable category, waiting ones included.
_Avoid_: to check, to review, needs review, needs attention, not categorized

**Upcoming**:
The page of expected bills and income: when each **recurring payment** is next due, and every recurring payment, hidden and ended ones included. Its address is `/upcoming`.
_Avoid_: Recurring (as a page name), bills, scheduled

**Usual pace**:
How much an owner usually has spent by each day of a month: the average, day by day, of their newest six complete months before this one, shown once two complete months exist. A month is complete when their data covers every day of it, from its first to its last: after the first covered day, only **missing days** inside one account's own data break a month, and a month with neither a covered day nor a transaction stays out. This month's spending is compared with it up to the **common covered day**. An earlier month is compared with the six complete months before it, a week with six weeks, a quarter with four quarters and a year with three years, each the newest complete ones before it and shown once two exist; a month and a quarter also with the same one a year earlier. The summary and spending pace compare a custom range with the range as long just before it, and a year with the same dates of earlier years. They also compare a period, day by day, with the one before it and a month or quarter with the same one a year earlier, each only when complete.
_Avoid_: baseline, typical spending, average month

**Verified bank**:
A bank whose real export a built-in reader (a built-in CSV or XLSX layout, or the CAMT, MT940 or OFX reader) reads correctly, row for row. A real export is an owner's own, a public anonymised one of any year, or a bank-published example where the bank's help shows private customers can download that format. Hand-made samples and the column mapper never make a bank verified. The tests keep proving it on a file rewritten with invented values from a public export, or made by hand to the layout of a private one. The bank list (`packages/contracts/src/banks.ts`) names each verified bank's readers.
_Avoid_: supported bank, working bank

**Waiting**:
A transaction past its owner's **AI allowance** or the **free pool**, **uncategorized** until the date the allowance or the pool's new month reaches it, newest first. The waiting note tells the owner they are over the AI limit, gives the date and links to the AI allowance in Settings; the owner lists these transactions from its Show button, and can set a category meanwhile, there or one at a time with Categorize, which ends the wait. Settings shows the owner's AI allowance and how many transactions wait. A categorized transaction whose re-check waits keeps its category and is not Waiting.
_Avoid_: queued, throttled, rate-limited
