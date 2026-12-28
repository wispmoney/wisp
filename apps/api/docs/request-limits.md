# Request limits

How the API limits how often a request may be sent. The windows are in `src/app/core/rate-limit/rate-limit.module.ts`; `src/app/core/rate-limit/request-limit.guard.ts` applies them to every route.

## Which limiter

- A request limit is a named `@Throttle` window of Nest's throttler. The window is declared once in the throttler list, with a limit from config where an operator tunes it, and a route names it in `@Throttle` to use it. A named window counts only on the routes that name it; `default` counts on every route, and a route may set its own number for it.
- Going over a window starts a block as long as the window, counted from the first refused request, not from the window's start. Someone refused in the last hour of the daily sign-up window waits another 24 hours. `retryAfterSeconds` is what is left of the block.
- The windows in `SLIDING_WINDOWS` start no block: each request frees its place once it is as old as the window. They count what goes to one recipient, where a block would let a stranger's requests keep the owner out for longer than the limit says.
- `src/app/core/rate-limit/sliding-window-limiter.ts` is used directly only for what a window can't do. The email telling an address's owner that someone tried to sign up with it is limited in silence, since a refusal would tell the caller something. Login tries are given back or cleared by what the login finds (`src/app/modules/auth/services/log-in-tries.service.ts`). Lint refuses it outside the files `eslint.config.js` lists for its request-limits rule.

## Who is counted

- With a session, a request counts for its account, from whatever address, so people behind one address don't use up each other's requests. The account comes only from the session the server checked; a missing, ended or forged one counts by address.
- A route that needs no session counts by address also for someone logged in: otherwise every account would bring its own count to it. So does a request with an access token.
- What goes to an email address counts for that recipient (`bodyEmail`), as login reads the address, before anything is looked up, so addresses with and without an account answer alike.
- `ADDRESS_TOTAL_WINDOW` counts everything one address sends to all routes. It refuses nothing: it logs a warning that names the address by the start of its key, to learn from real use what a limit should be.

## A route's own limit

- An upload, and a change that needs no session, needs a limit of its own. `test/e2e/security/route-limits.e2e.spec.ts` fails for one without.
- A route that sends an email, checks a password or a code, or calls a paid service needs its own limit for each account or recipient. No test can see that a route does this.
- No route skips its limits; lint refuses `@SkipThrottle`.

## Login tries

Failed logins count for the email address, whoever sends them, because guesses spread over many addresses pass every limit by address. A wrong two-factor code is a failed login; a right password that still needs its code is not. A login that succeeds and a password reset clear the count.

This lets a stranger who knows an owner's email address do two things to them:

- Use up the login tries. The owner can't log in on a new device until the oldest of the tries is 15 minutes old, or 24 hours once the day's tries are used up, and a stranger who goes on trying takes each place that frees.
- Use up the day's password reset emails. The owner can't ask for another one until the first is 24 hours old. The emails already went to the owner, and a refused request leaves the link in the last one working until it expires.

What goes on working: every device that is logged in, everything that asks for the password there (each has its own limit for the account and takes no login try), and a reset link the owner has, which ends the pause. Only an owner without a logged-in device, whose last link has expired too, is shut out: at worst for a day, and again if the stranger keeps it up.

## The 429 body

Every 429 is the one error body: the code `too_many_requests`, the wording from `tooManyRequestsMessage` in `packages/contracts/src/errors.ts`, and `retryAfterSeconds`, which the exception filter also sends as `Retry-After`. A limit outside the throttler, such as the daily bank requests or bank sync's cooldown after the bank's own limit, throws `WispError.tooManyRequests`; the cooldown adds `rateLimitSource`. The web reads every 429 as the general rate limit and shows the wait from `retryAfterSeconds`, so a refusal that isn't about request rates answers another status: the file mapper's daily limit answers 422 (`docs/file-import.md`, "Refusals").

## Keys

A count is stored in Redis under an HMAC of what it counts and for which route and window, keyed with `SESSION_SECRET`, never a plain hash. A plain hash of an IPv4 address is reversed by trying all 2^32 of them, and a plain hash of an email address by trying a list of addresses.

## Tests

A test API (`NODE_ENV=test`) counts no request in a window, so the API and web E2E suites can sign up and sign in from one address as often as they need. An API E2E test that checks a limit runs inside `withRequestLimitsE2e` (`test/setup/e2e.setup.ts`), which turns on production's windows, Redis storage and keys for that test, and passes a window's end with `endRequestWindowsE2e`. Login tries count in every test; a correct login clears them.
