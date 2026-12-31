# Request limits

How the API limits how often a request may be sent. The windows are in `src/app/core/rate-limit/rate-limit.module.ts`; `src/app/core/rate-limit/request-limit.guard.ts` applies them to every route.

## Which limiter

- A request limit is a named `@Throttle` window of Nest's throttler. The window is declared once in the throttler list, with a limit from config where an operator tunes it, and a route names it in `@Throttle` to use it. A named window counts only on the routes that name it; `default` counts on every route, and a route may set its own number for it.
- Going over a window starts a block as long as the window, counted from the first refused request, not from the window's start. Someone refused in the last hour of the daily sign-up window waits another 24 hours. `retryAfterSeconds` is what is left of the block.
- `src/app/core/rate-limit/sliding-window-limiter.ts` is used directly for what a window can't do: count only once a flow knows more than the request says, take several counts all or none, and start no block. Each request frees its place once it is as old as the window, and the wait told is the longest of all its counts. Lint refuses it outside the files `eslint.config.js` lists for its request-limits rule:
  - Emails (`src/app/modules/auth/services/email-limits.service.ts`), see "Emails" below.
  - Login tries (`src/app/modules/auth/services/log-in-tries.service.ts`), which a login gives back or clears by what it finds.
  - The email telling an address's owner that someone tried to sign up with it, limited in silence, since a refusal would tell the caller something.

## Who is counted

- With a session, a request counts for its account, from whatever address, so people behind one address don't use up each other's requests. The account comes only from the session the server checked; a missing, ended or forged one counts by address.
- A route that needs no session counts by address also for someone logged in: otherwise every account would bring its own count to it. So does a request with an access token.
- `ADDRESS_TOTAL_WINDOW` counts everything one address sends to all routes. It refuses nothing: it logs a warning that names the address by the start of its key, to learn from real use what a limit should be.

## A route's own limit

- An upload, and a change that needs no session, needs a limit of its own. `test/e2e/security/route-limits.e2e.spec.ts` fails for one without.
- A route that sends an email, checks a password or a code, or calls a paid service needs its own limit for each account or recipient. A code of 256 random bits, as in an import reminder's email, needs only the limit by address: it can't be guessed, and it names no account until it matches. No test can see that a route does this.
- The mail app's unsubscribe route has a higher limit than other public changes: a mail provider sends many people's requests from the same few addresses.
- No route skips its limits; lint refuses `@SkipThrottle`.

A route may name another route's window with its own numbers; each route still counts apart. Starting a demo uses sign-up's this way, and answers `busy` with a 200 in place of the 429 (`docs/demo-accounts.md`, "Limits").

## Emails

Password resets, new codes, sign-ups and email changes count for the address the email goes to, as login reads it. A place is taken only when an email is about to be sent: after the body is checked and, for an email change, the session and the current password. It is taken before the address is looked up, so addresses with and without an account get the same answer and count. What the reply may wait for is in `docs/sign-up.md`. A sign-up refused because the day is full gives its place back.

With valid requests a stranger can still use up an address's places, five a day for each of the four. Each of them sends its owner an email, or would if the address had no account yet. Until the places free, nobody can ask for that kind of email to that address: the owner can't sign up, get a new code or a reset link, or change another account to that address. An email change also counts for the account that asks, so it takes a logged-in account.

## Login tries

The email address and password come from the checked body only; a body that doesn't fit is refused before any password is checked and takes no try. Failed logins count for the email address, whoever sends them, because guesses spread over many addresses pass every limit by address. A wrong two-factor code is a failed login; a right password that still needs its code is not. A login that succeeds and a password reset clear the count.

This lets a stranger who knows an owner's email address do two things to them:

- Use up the login tries. The owner can't log in on a new device until the oldest of the tries is 15 minutes old, or 24 hours once the day's tries are used up, and a stranger who goes on trying takes each place that frees.
- Use up the day's password reset emails. The owner can't ask for another one until the first is 24 hours old. The emails already went to the owner, and a refused request leaves the link in the last one working until it expires.

What goes on working: every device that is logged in, everything that asks for the password there (each has its own limit for the account and takes no login try), and a reset link the owner has, which ends the pause. Only an owner without a logged-in device, whose last link has expired too, is shut out: at worst for a day, and again if the stranger keeps it up.

## The 429 body

Every 429 is the one error body: the code `too_many_requests`, the wording from `tooManyRequestsMessage` in `packages/contracts/src/errors.ts`, and `retryAfterSeconds`, which the exception filter also sends as `Retry-After`. A limit outside the throttler, such as the daily bank requests or bank sync's cooldown after the bank's own limit, throws `WispError.tooManyRequests`; the cooldown adds `rateLimitSource`. The web reads every 429 as the general rate limit and shows the wait from `retryAfterSeconds`, so a refusal that isn't about request rates answers another status: the file mapper's daily limit answers 422 (`docs/file-import.md`, "Refusals").

## Keys

A count is stored in Redis under an HMAC of what it counts and for which route and window, keyed with `SESSION_SECRET`, never a plain hash. A plain hash of an IPv4 address is reversed by trying all 2^32 of them, and a plain hash of an email address by trying a list of addresses.

## Tests

A test API (`NODE_ENV=test`) counts no request in a window, and no email (`LIMITS_ENABLED`), so the API and web E2E suites can sign up and sign in from one address as often as they need. An API E2E test that checks a limit runs inside `withRequestLimitsE2e` (`test/setup/e2e.setup.ts`), which turns on production's windows, Redis storage and keys for that test, and passes a window's end with `endRequestWindowsE2e`. Login tries count in every test; a correct login clears them.
