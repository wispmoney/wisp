# Demo accounts

An account a visitor gets without signing up (glossary "Demo account"). It is a row in `accounts` like any other, filled with the example account (`packages/contracts/docs/example-account.md`), so every screen and every ownership check works on it as on a real one. `demoLastUsedAt` marks it: a demo always has one, a real account never does.

## What a demo may do

Everything a real account may, unless it calls the AI, reaches a bank, imports a file, changes how the account is logged in to, or sends an email. What a demo may change, and the refusal's code and wording, are in `packages/contracts/src/demo.ts`; the web app reads the same list to say so before anything is filled in. `src/app/core/demo/demo-locks.ts` enforces all of it, at three points nothing can go around:

- **A change** (any session request other than GET, HEAD and OPTIONS): `AuthGuard` refuses a demo every route that `DEMO_CHANGES` doesn't list, so a new route is refused until someone decides. `test/e2e/demo/demo-locks.e2e.spec.ts` fails for a route that is in neither its list of refusals nor `DEMO_CHANGES`.
- **An AI call**: `ClaudeCalls` (`src/app/core/anthropic/claude-calls.service.ts`) holds the only Anthropic client and checks the account each call is billed to. Background jobs read the refusal as "AI unavailable".
- **An email**: `EmailDeliveryService` holds the only mailer and stays inside the email module. It checks the account of each email, also of a queued one. An email that names no account goes to the operator's own address, whatever its job says.

Lint refuses a second Anthropic client and a second use of the mailer (the `demo-gates` rule). `PATCH /accounts/me` is open except for turning AI on (`demoMaySave`).

A demo has no email address and no password, and `chk_accounts_demo` keeps every real account's. Code that needs one reads it through `emailOf` or `passwordOf`, which refuse a demo. Deleting itself is the one risky action a demo takes without a password.

Two refusals are less plain. Exporting all data asks for a password and ends in an email; exporting one list does neither and stays open. Asking for a bank ends up in the operator's email about banks to add, so a visitor could write to it.

## Start

- `POST /demo` answers every outcome (`DemoStart` in `packages/contracts/src/demo.ts`) as a success, because none of them is an error to the visitor. Like every public change it needs the web app's origin and a JSON body, so no link and no other site can start one.
- The site's button is a link to the web app's `/demo`, and opening an address never starts a demo. The page starts one by itself only when the browser says the visitor came from the public site, which no other site can claim; anyone else presses the button there, and someone logged in to a real account is asked first (`apps/web/src/features/auth/components/demo-page.tsx`).
- The switch comes first: while the operator's "Demo open" is off, every start is `closed`. It is off on a new installation. It is read again under the settings row's lock, so a start that waited there while the operator closed the demo is refused too.
- Someone logged in, also in a demo, gets `logged_in` and nothing changes until the request says they agreed (`leavesAccount`). A demo they leave stays until the cleanup finds it unused; so does one left through the strip's "Leave demo", which logs out.
- A start whose answer is lost may have put the demo's login in the browser. The web app then leaves the old account in every tab before it asks who is logged in, and loads it again if it still is (`apps/web/src/features/auth/api/use-start-demo.ts`). It keeps the source tag before it sends the start, so a reload still has it.
- Two starts can't take the last place: the count and the new row happen under the lock of the settings row. A start that fails afterwards gives its place back.
- The data ends on the visitor's own day, from the time zone the browser sends.
- The session cookie has no expiry, so it goes when the browser closes; one that restores its windows keeps it. The stored session has a fixed end (`BROWSER_SESSION_TTL_SECONDS`), which use doesn't move.

## Limits

- One address starts only so many demos (`src/app/modules/demo/demo-start-limit.service.ts`). Only a start that made a demo counts; any other outcome gives its place back. The requests themselves have the limit of their own that every public change needs (`docs/request-limits.md`, "A route's own limit"). Over either the answer is `busy`.
- The operator sets how many demos exist at once. At the limit the answer is `busy`, and the operator gets one alert per episode. An episode begins with the first start refused there (`demoFullSince`) and ends once a place frees, which the next start that gets one records, or when the operator sets the limit. Every refusal asks for the alert under the episode's own job id, so it is sent once, and one that failed is tried again.
- The operator's settings show how many exist now.

## End

A repeating job deletes the unused demos (`src/app/modules/account/unused-demo-cleanup.service.ts` has its times), through the same deletion as any account, and checks again under the row's lock. Any request of its session is use. Use is not saved on every request (`src/app/modules/account/demo-account.ts`), so the job waits that much longer and no demo goes early. `test/e2e/demo/demo-end.e2e.spec.ts` compares every table of the schema before a demo and after it, so a new table that keeps its rows fails there.

## Counts

A demo is `notCounted`, which the database enforces, so it is in no account count, bank list or tally, and is never an inactive account. Starting one is not a sign-up and takes no place in the day's limit.
