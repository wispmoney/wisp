# Wisp

Wisp shows people their spending and income across the bank accounts they connect or import.

## Language

**Account-history writer**:
The one way a write to an owner's transaction history (a **sync**, an import, a correction or its **undo**) starts, so that every write takes its locks in one fixed order.
_Avoid_: import transaction, sync transaction, lock helper

**Account name**:
What Wisp calls an account wherever it appears: the owner's own name for it, else the best one its bank's data gives. A bank never stands in for the name of its account. An email shortens a name that is an IBAN to its last digits.
_Avoid_: bank account label, bank name (for an account)

**Activated account**:
An account that has completed a file import. The day of its first one is its activation day.
_Avoid_: active user, onboarded

**AI allowance**:
How many of an account's transactions the AI may categorize: it holds a maximum and refills a little each day. Transactions past it **wait**.
_Avoid_: quota, credits, AI limit

**AI categorization**:
The owner's switch in Preferences for sending new transactions to the AI to be categorized. With it off, they stay **uncategorized**.
_Avoid_: AI switch, smart categories

**AI service**:
The outside company whose AI sorts transactions, finds merchants and reads unknown files. Only the privacy notice names it.
_Avoid_: AI provider

**AI usage record**:
What one billed model call cost: its account, kind, model, token counts and price, with no transaction, merchant or file content.
_Avoid_: AI log, call log, spend row

**Anonymous tally**:
The row a deleted account leaves for the account counts, with nothing that leads back to the account.
_Avoid_: deleted-account log, archive

**Bank identity**:
The bank an account is held at, as Wisp records it: a bank's name, or the BIC a statement states.
_Avoid_: institution key, bank code

**Bank sync**:
An account's permission to connect banks and have them **synced**. An account without it imports statement files.
_Avoid_: live sync tier, banking enabled, integration

**Bill**:
A **recurring payment**, in the lists and totals of what is still to pay. Recurring income is never a bill.
_Avoid_: subscription, expense

**Cancelled bill**:
A bill the owner said they cancelled, with "I cancelled this".
_Avoid_: cancelled subscription, terminated bill, stopped, unsubscribed, deleted

**Common covered day**:
The earliest of the last covered days of the accounts a report counts, where every report stops. An **out-of-date account** doesn't hold it back.
_Avoid_: cut-off date, sync date

**Connected apps**:
The Settings page where an owner lets an AI tool read their Wisp account, with an access token.
_Avoid_: Integrations

**Data coverage**:
The days an owner's data has come in for, per account. The newest one is the account's **last covered day**; a day after it is not in yet, which is not the same as a day with no spending.
_Avoid_: freshness, sync range, data gap

**Demo account**:
An account a visitor gets without signing up, filled with the **example account** and deleted after an hour without use. It does everything a real account does except call the AI, reach a bank, import a file, change its login or send email.
_Avoid_: guest account, trial account, sandbox

**Derived-data refresh**:
Bringing the values Wisp computes from an owner's transaction history (reporting currency, currency exchanges, **own transfers**, categories, merchant logos) up to date after a write to that history.
_Avoid_: post-sync hook, follow-up steps, after-write steps

**Drop**:
The files an owner imports at once.
_Avoid_: batch, upload (for the files)

**Example account**:
One invented person's accounts and year of money, always ending today, for showing Wisp without anyone's real data.
_Avoid_: household, example household, sample data, demo data

**Export all data**:
A zip of an owner's transactions and settings that they ask for in Settings and download later. **Export this view** is a CSV of the transactions a list's filter matches, downloaded at once.
_Avoid_: backup, takeout

**First setup**:
The pages for adding data as a new owner sees them right after confirming their email. It ends once they skip it or have their first data.
_Avoid_: onboarding, wizard, getting started

**Free pool**:
The part of the monthly AI credit that free accounts share, counted in the money their model calls cost. Past it, their transactions **wait**.
_Avoid_: shared quota, free budget

**Hidden account**:
A bank account the owner took out of their account lists and every total, without deleting it or its transactions.
_Avoid_: archived, closed, inactive

**Import reminder**:
A monthly email an owner can turn on, which asks them to add a newer statement for an **imported account**.
_Avoid_: statement reminder, nudge, digest

**Imported account**:
An account whose data comes from statement files the owner imports. It sits on **Imported files**.
_Avoid_: manual account, offline account, unlinked account

**Imported files**:
The connection that holds an owner's **imported accounts**, beside their live bank connections. Code and the API use the name; Accounts groups these accounts by their bank instead.
_Avoid_: file connection; naming this connection "statement files" (the files themselves are statement files)

**Inactive account**:
An account unused for 24 months, with no visit and no request with an access token. Wisp warns its owner by email, then deletes it.
_Avoid_: dormant, abandoned, expired

**Internal movement**:
An **own transfer** or a currency exchange: money that moves between an owner's own accounts or currencies, which counts in no spending or income total. The app calls the pair "Own transfers and exchanges".
_Avoid_: own transfer (for the pair), money movement; internal movement (in the UI)

**Join**:
Moving an **imported account** into the **synced account** it is the same as, after the owner connects that bank. For an hour the owner can undo it; the two are then **kept apart**.
_Avoid_: link, merge, combine

**Kept apart**:
Said of two things the owner told Wisp are not the same: an **imported account** and a **synced account** they chose not to **join**, or two **recurring payments** Wisp had linked.
_Avoid_: rejected, dismissed, unlinked (for accounts)

**Layout**:
How to read one bank's CSV or Excel table: which column holds the date, the amount and so on. Wisp has built-in layouts, and an owner's confirmed ones are saved layouts.
_Avoid_: template, format (that is CAMT, MT940, OFX or CSV)

**Leave out of totals**:
An owner's choice that one of their transactions counts in no total. It stays in their list and in their balances, because the money did move.
_Avoid_: exclude, hide, ignore

**Left over**:
What came in during a period minus what went out, as the income and spending totals count them. It is below zero when more went out. Home shows it beside Income, through the newest day counted, as "so far" while the month runs.
_Avoid_: kept, saved, net, surplus

**Main currency**:
The one currency an owner's totals are shown in; amounts in other currencies are converted into it.
_Avoid_: reporting currency (in the UI), base currency, currency for totals

**Merchant**:
Anyone an owner pays or is paid by, income included, under all the names it goes by on statements. Code and the API call it a merchant group.
_Avoid_: payment history, payee, counterparty

**Missing days**:
In a report, the days inside its period that an account's **data coverage** leaves out, between the account's first and last covered days.
_Avoid_: gap, hole

**Month start day**:
The day of the month an owner's months start on, so that a month can run from payday to payday.
_Avoid_: billing cycle, financial month, pay period

**Never-sent row**:
A row of an imported file on a day a **sync** is final for that the bank never sent. It is not in the owner's transactions unless they add it.
_Avoid_: missing row, rejected row

**New account**:
In a report, an account whose first covered day is inside the report's period, or after the start of the oldest period it is compared with.
_Avoid_: recent account

**Not counted**:
An account the account counts leave out, such as the owner's own and test accounts.
_Avoid_: excluded, internal account

**Note**:
An owner's own free text on one of their transactions.
_Avoid_: comment, memo, description

**One-off purchase**:
A payment among the biggest 5% of the owner's own purchases over the last 12 months that belongs to no **recurring payment**. Money sent to a person or another account is not a purchase.
_Avoid_: large purchase, big expense, outlier

**Operator**:
The account that runs Wisp, set by ops and never through the app.
_Avoid_: admin, superuser

**Original amount**:
What a payment was made for in another currency than its account's, as the bank sent it.
_Avoid_: instructed amount (in the UI)

**Out-of-date account**:
In a report, an account whose last covered day is too long before the report's date (`MAX_DAYS_BEHIND`), or that has no data.
_Avoid_: stale account, inactive account, late account

**Own transfer**:
A transaction that moves money between two of an owner's own accounts, recognized by Wisp or marked by the owner.
_Avoid_: money movement, transfer between accounts

**Pending provider delete**:
A reference at a bank data provider (a session, a connection or a whole user) that Wisp has dropped and the provider has not yet confirmed deleted.
_Avoid_: disconnect retry, pending close, revocation job

**Plan**:
What an account can use of Wisp, above all whether it has **bank sync**.
_Avoid_: billing, tier, subscription (a **recurring payment** can be one)

**Possible duplicates**:
Rows of an imported file that may already be in Wisp, which the owner answers one by one: the same transaction, or a new one. In code and the API they are doubtful rows.
_Avoid_: to check, need a look, rows to check

**Reconnect**:
Giving Wisp a bank's access again after it ends or before it runs out, so that the bank connection can **sync** again.
_Avoid_: re-authorize, renew consent

**Recurring change**:
A bill whose price went up or down in a month, or a new **recurring payment** first made in it.
_Avoid_: price alert, subscription change

**Recurring payment**:
A series of payments to one **merchant** that Wisp finds repeating on a rhythm, such as monthly or yearly. One that brings money in is recurring income, and the word for both together is "Recurring". One that stopped is ended. Code and the API call each a recurring series.
_Avoid_: subscription, standing order

**Report scope**:
What a request limits a report to: the accounts it counts, the owner's **month start day**, and the report's period.
_Avoid_: view, account filter

**Returning account**:
An **activated account** that, at least 21 days after its activation day, added rows with an import it kept, or opened the app within the last 30 days.
_Avoid_: retained, active user

**Sign-up pause**:
Sign-up refusing new accounts for the rest of the day once the day's sign-ups reach the **operator's** daily limit.
_Avoid_: sign-up cap, freeze, closed beta

**Source tag**:
Where an account's owner came from, saved at sign-up: the `ref` the visitor's link carried and the host of the site that sent them. An account with neither is "direct".
_Avoid_: campaign, UTM, attribution

**Stands out**:
What is unusual in a period, measured against the owner's own spending: a category well above or below usual, a **recurring payment** that is new or went up, or a **one-off purchase**.
_Avoid_: anomaly, alert, insight

**Statement placement**:
Which account each statement in an import goes to: the one the owner chose, a **synced account** it fits, or an **imported account**.
_Avoid_: target, routing, account matching

**Support banner**:
One line of text the **operator** sets for every owner and visitor when something is broken or the operator is away.
_Avoid_: announcement, status message, incident notice

**Sync**:
Wisp fetching a live bank connection's new transactions and balances from the bank.
_Avoid_: synchronization, refresh, update

**Synced account**:
An account on a live bank connection.
_Avoid_: linked account, connected account

**Tag**:
A label an owner makes and puts on any of their transactions, across categories, to group them (a trip, a renovation). Not the same as a **source tag**.
_Avoid_: label, group, project

**Task**:
Something Wisp asks an owner to do, listed in To do, such as reconnecting a bank or importing a newer statement. They can close it, and it shows again only when it changes.
_Avoid_: notification, alert, to-do item, need

**Trends**:
The page that compares an owner's spending, income, **left over** or balance over a period with an earlier one, and shows what it is made of. Its address is `/trends`.
_Avoid_: Insights, analytics, reports

**Two-factor authentication**:
An owner's choice that login asks, after the password, for a code from an authenticator app or a backup code. Asking for the password and code again before a risky action is the re-ask.
_Avoid_: two-step login, MFA, and 2FA outside its one mention in Help.

**Uncategorized**:
An owner's transactions that wait for them to pick a category. **Waiting** transactions are not among them, except in a breakdown, whose Uncategorized line is every transaction without a usable category.
_Avoid_: to check, to review, needs review, needs attention, not categorized

**Undo**:
Taking back an owner's newest correction: a category with the transactions that followed it, or a **tag** or **leaving out of totals** put on several at once.
_Avoid_: revert, rollback, restore

**Upcoming**:
The page of expected bills and income: when each **recurring payment** is next due, and every recurring payment, hidden and ended ones included. Its address is `/upcoming`.
_Avoid_: Recurring (as a page name), bills, scheduled

**Usual pace**:
How much an owner usually has spent by each day of a period: the average of their newest complete periods of the same kind before it.
_Avoid_: baseline, typical spending, average month

**Verified bank**:
A bank whose real export one of Wisp's own readers reads correctly, row for row.
_Avoid_: supported bank, working bank

**Waiting**:
A transaction without a category that is past its owner's **AI allowance** or the **free pool**, until the date one of them reaches it.
_Avoid_: queued, throttled, rate-limited
