# Wording

How Wisp speaks, in every text a person reads: the app, API messages, emails, notifications and the descriptions AI tools get. Names of things are in `GLOSSARY.md`.

## Tone: calm and direct

Wisp says the fact, then what you can do. It is friendly because it is clear, not because it chats. People read it about their own money, often in a hurry, so it never judges, cheers or alarms.

| Moment          | Write                                                             | Not                                                |
| --------------- | ----------------------------------------------------------------- | -------------------------------------------------- |
| A figure        | €40 more than usual by the 17th                                   | Careful, you're overspending!                      |
| Nothing yet     | No transactions yet. Add a statement to see them here.            | It's quiet in here. Let's get you started!         |
| A failed save   | Couldn't save the category. Try again.                            | Oops, something went wrong.                        |
| A finished edit | 12 transactions changed to Groceries                              | Done! Your transactions were successfully updated. |
| A big decision  | Delete this account? Its 240 transactions are deleted too.        | Are you sure?                                      |
| Not available   | Bank sync isn't available yet. You can add statements until then. | Upgrade to unlock bank sync!                       |

- No praise, blame, jokes, apologies, exclamation marks or emoji.
- The person is "you". Wisp is "Wisp", never "we" or "I". Two exceptions: a fault on Wisp's side ("Something went wrong on our side."), and the lines the maker signs on the public site's About page.
- Spending is never good or bad. Say more, less or the same.
- Serious things (deleting, losing access, security) use the same voice with more facts, not more warning words.
- Free and paid users see the same app. A paid feature says what it does and what it costs where someone reaches for it, and nowhere else.

## Writing it

- Keep a sentence only if it helps someone choose, understand a consequence or recover. Don't repeat a heading, a figure or the control beside it.
- A small choice gets a small sentence: more words make it look bigger than it is.
- One idea per sentence. Split a sentence someone has to read twice.
- Use the plain word: "use", not "utilize". No words that only sound good, such as seamless, powerful, enhance, effortless or smart.
- Say what happens, not how it feels. Give the number or the date when there is one.
- Active voice. Name who does it when that matters.
- No "not just X, but Y", no lists of three for rhythm, no closing line that adds nothing.
- No metaphors. Say the literal thing.
- Hedge only with a reason: "about" for an estimate ("about €63"), "may" once for an outcome Wisp can't know. Leave out "simply", "easily" and "manually".
- No dashes or parentheses as punctuation, and no colon joining two sentences. Parentheses hold one thing: the translation of a button in a bank's own language, "Exportieren" (export).
- A last day is "to" on a label ("So far, to 26 Dec") and "up to and including 26 December" in a sentence. Never "through" before a date: outside American English it doesn't say whether that day counts.
- Sentence case everywhere. Straight quotes. "…" is one character.
- No technical words in text a person reads: no status numbers, error codes, field or key names, ids, and no words such as invalid, error or server.

By kind of text:

- **Buttons** name the result: "Show 6 transactions", "Delete account". Not "OK", "Submit" or "Yes".
- **A button that leaves for another site** names where the person ends up: "Continue to {bank}". The text above it names the provider's page that opens in between, so nobody is surprised by it.
- **A field left empty** says "Enter your password.", without "Please".
- **Labels, buttons and table headings** are words, not sentences, and have no full stop.
- **Titles** of empty and failed states say what is missing or failed, without a full stop. The line under it gives the cause and the next step.
- **Emails** start with what happened, and name the bank or account when it is about one. One link, one thing to do.
- **Push notifications** say what happened without naming a bank, account or amount (`apps/api/docs/bank-sync-and-alerts.md`).
- **AI tool descriptions** say what the tool returns and its limits, in whole sentences.

## Names

- One name per thing, the same in the app, API messages, emails and AI tool text. `GLOSSARY.md` lists domain terms and the words they avoid.
- Log in and log out (never sign in), Try again (never Retry), Too many requests, Choose (never Pick, and Select only for marking rows or text), Confirm an email address (never Verify).
- Delete when data is lost, Remove when it is kept. "Delete account" is one bank account, "Delete Wisp account" the whole one.
- "Add a statement" starts it, "Add a newer statement" for the next one, "Add statement" where the button stands beside a line on Accounts. "Import" is what Wisp then does with it: "Import 48 transactions", "Import history".
- "Transaction" is any row, "payment" only money going out. "Email" on a label, "email address" in a sentence.
- Name a feature by its use and an item by convention (tab `Connected apps`, item `Access tokens`). Explain the use once on the page; keep dialogs about the item.
- Leave Wisp's name out when the sentence is clear without it. Failures start with "Couldn't" or "Can't": "Couldn't find this tag.", "Can't read this file". Name Wisp only as the app or account itself ("Log in to Wisp", "Your Wisp password was changed"), to tell it apart from a bank or another company ("Wisp never asks for your bank password"), or in the terms and privacy pages.
- Where Wisp says that data is stored in the EU, "partly in the United States" stands beside it for the AI service. Without it, people think everything stays in the EU.
- Never name Wisp's bank-data, AI or logo providers, except the registered provider in `apps/web/src/components/shared/bank-connection-line.tsx`, the privacy notice, and where someone is about to be sent to its page or asks how connecting works (the Connect step, Help), because they will see that name. The person's own banks, export formats and AI tools may be named.

## Failures and waiting

- Failures read "Couldn't …", not "Unable to" or "could not be …".
- Say what the person can do, not which internal process is busy ("Wisp is busy right now", not "Other files are being imported").
- After a person's own action fails, say "Try again." Say "Try again in a moment." only where a short wait helps, such as when Wisp can't be reached, never "later". Name a duration only when the server gives a real one (`formatRetryAfter`).
- A save without an answer: "Can't reach Wisp, so the change may not be saved. Check it before you try again." Where there is nothing to check and sending twice does no harm: "Couldn't confirm it. You can send it again."
- Over a request limit there is one sentence, for loading and saving alike: "Too many requests. Try again in 30 seconds."
- No setup snippets that need a local checkout path.

## API errors: two audiences

- An error about the person's situation, such as a wrong password, a limit or a refused file, has one plain wording plus a code. People and AI agents read the same wording, and clients branch on the code. Both live in `packages/contracts`.
- A text a screen shows in two parts has a title and a description (`ErrorCopy` in `packages/contracts/src/errors.ts`). `message` is the two joined. Word both so they fit a screen, an API client and an AI tool. The web app chooses the text by code and words only lost connections and general fallbacks itself.
- An error about a malformed call, such as a missing field, a wrong type or a broken rule, is for whoever wrote the call. It names the field and the rule exactly and may use technical words.

## Checking

Both apps' lint and CI's email check run `.github/scripts/copy-lint.mjs`, which checks part of this guide. A newly settled name goes into its `TERMS` and into this file or `GLOSSARY.md`. The lint covers `apps/web/src`, `apps/api/src` and `packages/contracts/src`. CI also runs it on the public site's built pages (`Site image`). It skips tests, which quote the text they look for, and strings that are code: log lines, developer errors, patterns and SQL. It refuses Wisp as the one that failed ("Wisp couldn't"), except in the terms and privacy pages; those may also say "server", which it refuses elsewhere except in "MCP server" and in the label "Server URL", the name of that field in the other app; any other needless mention of the name is for review. The web app's lint also refuses an API error's text written in `apps/web/src` (`apps/web/eslint-rules/api-error-text.js`). The rest is checked in review, so read new text against this file before opening a PR.
