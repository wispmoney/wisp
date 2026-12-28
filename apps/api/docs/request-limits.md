# Request limits

How the API limits how often a request may be sent. The windows are in `src/app/core/rate-limit/rate-limit.module.ts`; `src/app/core/rate-limit/request-limit.guard.ts` applies them to every route.

## Which limiter

- A request limit is a named `@Throttle` window of Nest's throttler. The window is declared once in the throttler list, with a limit from config where an operator tunes it, and a route names it in `@Throttle` to use it. A named window counts only on the routes that name it; `default` counts on every route, and a route may lower it.
- A window counts by the client address unless the route gives it a tracker. Code resends count by the normalized address in the body (`bodyEmail`), so every address gets its own count and all of them answer alike. The link for a computer counts by account (`signedInAccount`), since only an owner can ask for it.
- `src/app/core/rate-limit/sliding-window-limiter.ts` is only for a limit that must stay silent inside a flow, where a refusal would tell the caller something. It limits the email telling an address's owner that someone tried to sign up with it. Lint refuses it outside the files `eslint.config.js` lists for its request-limits rule.
- Going over a limit starts a block as long as the window, counted from the first refused request, not from the window's start. Someone refused in the last hour of the daily sign-up window waits another 24 hours. `retryAfterSeconds` is what is left of the block.

## The 429 body

Every 429 is the one error body: the code `too_many_requests`, the wording from `tooManyRequestsMessage` in `packages/contracts/src/errors.ts`, and `retryAfterSeconds`, which the exception filter also sends as `Retry-After`. A limit outside the throttler, such as the daily bank requests or bank sync's cooldown after the bank's own limit, throws `WispError.tooManyRequests`; the cooldown adds `rateLimitSource`. The web reads every 429 as the general rate limit and shows the wait from `retryAfterSeconds`, so a refusal that isn't about request rates answers another status: the file mapper's daily limit answers 422 (`docs/file-import.md`, "Refusals").

## Keys

A count is stored in Redis under an HMAC of the route, the window and the tracker, keyed with `SESSION_SECRET`, never a plain hash. A plain hash of an IPv4 address is reversed by trying all 2^32 of them, and a plain hash of an email address by trying a list of addresses.

## Tests

A test API (`NODE_ENV=test`) counts no request, so the API and web E2E suites can sign up and sign in from one address as often as they need. An API E2E test that checks a limit runs inside `withRequestLimitsE2e` (`test/setup/e2e.setup.ts`), which turns on production's windows, Redis storage and keys for that test, and passes a window's end with `endRequestWindowsE2e`.
