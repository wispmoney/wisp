# Demo accounts

An account a visitor gets without signing up (glossary "Demo account"). It is a row in `accounts` like any other, filled with the example account (`packages/contracts/docs/example-account.md`), so every screen and every ownership check works on it as on a real one. `demoLastUsedAt` marks it: a demo always has one, a real account never does.

## What a demo may do

Everything a real account may, unless it calls the AI, reaches a bank, imports a file, changes how the account is logged in to, or sends an email. The refusal's code and wording are in `packages/contracts/src/demo.ts`. `src/app/core/demo/demo-locks.ts` decides all of it, at three points nothing can go around:

- **A change** (any session request other than GET, HEAD and OPTIONS): `AuthGuard` refuses a demo every route that `DEMO_CHANGES` doesn't list, so a new route is refused until someone decides. `test/e2e/demo/demo-locks.e2e.spec.ts` fails for a route that is in neither its list of refusals nor `DEMO_CHANGES`.
- **An AI call**: `ClaudeCalls` (`src/app/core/anthropic/claude-calls.service.ts`) holds the only Anthropic client and checks the account each call is billed to. Background jobs read the refusal as "AI unavailable".
- **An email**: `EmailDeliveryService` holds the only mailer and stays inside the email module. It checks the account of each email, also of a queued one. An email that names no account goes to the operator's own address, whatever its job says.

Lint refuses a second Anthropic client and a second use of the mailer (the `demo-gates` rule). `PATCH /accounts/me` is open except for turning AI on (`ensureDemoMaySave`).

A demo has no email address and no password, and `chk_accounts_demo` keeps every real account's. Code that needs one reads it through `emailOf` or `passwordOf`, which refuse a demo. Deleting itself is the one risky action a demo takes without a password.

Two refusals are less plain. Exporting all data asks for a password and ends in an email; exporting one list does neither and stays open. Asking for a bank ends up in the operator's email about banks to add, so a visitor could write to it.

## Start

- `POST /demo` answers every outcome (`DemoStart` in `packages/contracts/src/demo.ts`) as a success, because none of them is an error to the visitor. Like every public change it needs the web app's origin and a JSON body, so no link and no other site can start one.
- The switch comes first: while the operator's "Demo open" is off, every start is `closed`. It is off on a new installation. It is read again under the settings row's lock, so a start that waited there while the operator closed the demo is refused too.
- Someone logged in, also in a demo, gets `logged_in` and nothing changes until the request says they agreed (`leavesAccount`). A demo they leave stays until the cleanup finds it unused.
- Two starts can't take the last place: the count and the new row happen under the lock of the settings row. A start that fails afterwards gives its place back.
- The data ends on the visitor's own day, from the time zone the browser sends.
- The session cookie has no expiry, so it goes when the browser closes; one that restores its windows keeps it. The stored session has a fixed end (`BROWSER_SESSION_TTL_SECONDS`), which use doesn't move.

## The public site's answers

The homepage shows the app's own screens with the example account. It has no login, so its screens read one prepared file, `GET /example-answers` (`src/app/modules/example-answers/`).

- A repeating job prepares the answers once a day, and again after a release. It makes a demo account, asks the API's own routes for every read in `packages/contracts/src/example-reads.ts` with a short session of that demo, and deletes the demo. So the figures are the ones an account with the same data gets that day, and no other account's data can be in them.
- The address of a read is the key of its answer, so a read with its parameters in another order or encoding is not found. `npm --prefix apps/web run preview:reads` therefore writes the list: it opens the five screens, early and halfway a month because a screen can ask for the month before in its first days, and records what they ask for. CI runs it with `-- --check` and fails while the list, or `apps/web/preview/answers.json`, lacks something a screen asks for.
- The app and the public site are released separately, so the day's answers can come from a server whose list is older or newer than the preview's. The preview takes them only when they hold every read on its own list, and otherwise keeps the figures it was built with.
- A list's answer is its first page, and the preview ends the list after those rows: it gives their number as the total, so the app asks for no further page.
- Until the first preparation the answer is 503. A failed one keeps the last good answers and runs again at the next check.
- Logos are in the file as pictures, because `/merchant-logos` stays closed to visitors.
- The address needs no login, answers only reading, has its own request limit and is open to the site's origin (`SITE_BASE_URL`), without cookies.

## Limits

- One address starts only so many demos (`src/app/modules/demo/demo-start-limit.service.ts`). Only a start that made a demo counts; any other outcome gives its place back. The requests themselves have the limit of their own that every public change needs (`docs/request-limits.md`, "A route's own limit"). Over either the answer is `busy`.
- The operator sets how many demos exist at once. At the limit the answer is `busy`, and the operator gets one alert per episode. An episode begins with the first start refused there (`demoFullSince`) and ends once a place frees, which the next start that gets one records, or when the operator sets the limit. Every refusal asks for the alert under the episode's own job id, so it is sent once, and one that failed is tried again.
- The operator's settings show how many exist now.

## End

A repeating job deletes the unused demos (`src/app/modules/account/unused-demo-cleanup.service.ts` has its times), through the same deletion as any account, and checks again under the row's lock. Any request of its session is use. Use is not saved on every request (`src/app/modules/account/demo-account.ts`), so the job waits that much longer and no demo goes early. `test/e2e/demo/demo-end.e2e.spec.ts` compares every table of the schema before a demo and after it, so a new table that keeps its rows fails there.

## Counts

A demo is `notCounted`, which the database enforces, so it is in no account count, bank list or tally, and is never an inactive account. Starting one is not a sign-up and takes no place in the day's limit.
