# Auth and sessions

Rules for `src/app/modules/auth/`, `src/app/core/session/` and `src/app/core/personal-access-token/` that the code relies on but does not state in one place.

## Bearer tokens and sessions

- `isTokenRequest` (`src/app/core/personal-access-token/token-request.ts`, cases in its spec) is the one test for a token request: the session middleware skips those, and `AuthGuard` checks it first, before any session check: a token request to an `@McpTokenOnly()` route gets the MCP token rules, any other token request the reader rules, and a request to an `@McpTokenOnly()` route without a token is refused. A new token auth path goes there.
- Password change and password reset revoke personal access tokens (`revokeAllCredentials`), because a token outliving a compromised password would keep the attacker's access; logout and revoking sessions keep them. `test/e2e/auth/personal-access-tokens.e2e.spec.ts` and `test/e2e/auth/sessions.e2e.spec.ts` pin both sides.
- Sign-in reads the session generation (`readGeneration`) before the credential check: read after it, it could already include the change that should end the session. An unknown address reads one too, so timing matches, and a check whose address moved to another account between its reads is refused, since the generation read was the other account's. Confirming a sign-up logs in with the generation its own ending of the earlier sessions set. `endAllSessions` spares only the caller's session and later logins.
- The generation key sits outside the `SESSION_REDIS_KEY:` namespace that session scans match. It lives twice the session lifetime, since a session from before an ending is refused at its first request, and an ending moves the generation to at least the current time in milliseconds, so it lands above every stored value even after the key expired.
- Emailed secrets (signup codes, reset and email-change tokens) are stored only as SHA-256 hashes under the per-account keys in `src/app/modules/account/auth-secret-keys.ts`: one live secret of each kind per account, consumed atomically. A reset link's record holds a mark of the email address and password hash it was made for, so it stops working in the same write that changes either. Password change, password reset and a confirmed email change also delete it; they try every step that ends old access and the email to the owner, whatever fails, and report a failure afterwards (`settleAll`); account deletion removes the keys `src/app/modules/account/account-redis-keys.ts` lists (its queued jobs: "Account deletion and queued jobs" below). Changing the email requires the current password. Cancelling shares confirming's lock; confirming checks the address on that lock's connection. Extend those flow tests when changing either side.

## Sign-up

What sign-up, its confirmation and the address checks rely on: `docs/sign-up.md`.

## Two-factor authentication and the re-ask

- Two-factor authentication (`src/app/modules/account/two-factor.service.ts`) is off until the owner turns it on, which asks for the password first. Its secret is encrypted with `TWO_FACTOR_ENCRYPTION_KEY_B64`: under another key only backup codes sign in.
- A code works once: an app code moves `twoFactorLastStep` forward in one conditional `UPDATE`, a backup code leaves its list in one `array_remove`, so racing requests can't both pass. A test needing a second app code takes the next step (`test/utils/two-factor-utils.ts`), then backup codes.
- `confirmIdentity` is the re-ask: the password, plus the code when two-factor authentication is on, in the same request. Every risky action calls it before its first write and gets a row in the re-ask table of `test/e2e/auth/two-factor.e2e.spec.ts`.
- Security notices (`SecurityEmailService`) are always sent. Each is queued after its change is committed, and a queue failure is logged without failing the change.

## Exporting all data

An export (`src/app/modules/data-export/`) holds an owner's whole history, so asking for one is a risky action with the re-ask. It is built in the background, and an email says when it is ready. Only its signed-in owner can download it, for `DATA_EXPORT_VALID_HOURS`; then it is deleted. The CSV imports again (`docs/file-import-tables.md`). The JSON holds what `src/app/modules/data-export/data-export-contents.ts` lists, not everything stored: access tokens, sessions, pairs of accounts kept apart, open questions about imported rows, the first setup, closed tasks, AI usage and balance history (the days a bank covered, its earlier balances and those a removed bank left) are not in it.

## Origin checks

- Every session-authenticated request other than GET, HEAD and OPTIONS must carry the exact origin of `WEB_BASE_URL`; `AuthGuard` refuses it with 403 otherwise. `SameSite=Strict` alone does not stop sibling hosts of the same site: every host under one registrable domain shares a site (`app.example.com` and `other.example.com`, or every device on one tailnet under `ts.net`, which is on the Public Suffix List).
- `@Public()` routes other than GET, HEAD and OPTIONS (login, signup and its verification, password reset) need the same Origin, or another site could sign a victim in to an account it controls (login CSRF), and a JSON body: anything else gets 415. The API parses only JSON bodies (`bodyParser: false` plus `useBodyParser('json')` in `src/main.ts` and `test/setup/e2e.setup.ts`), so no route reads an HTML form post.
- `@MailProviderPost()` lifts both rules from a public route that a mail provider calls for a mail app's unsubscribe button: its request has no Origin and a form body, which the API leaves unread. Use it only where the code in the address is the whole permission and the reply sets no session, so there is no login to forge.
- `isWebOriginRequest` (`src/app/modules/auth/guards/web-origin.ts`) accepts only a value that is already its own normalized origin and equals the web origin. Tests of an Origin check cover the canonical origin and a missing, `null`, malformed and mismatched one, one with a trailing slash and one with an explicit default port. After refusing a request that carries a one-time secret, retry it with the trusted origin to prove the refusal did not consume the secret.
- `loginAgent` in API E2E sends the web Origin by default; `.unset('Origin')` drops it for a request. Calls to public routes outside `loginAgent` set `.set('Origin', webOrigin())`; web E2E fixtures send the app's Origin on their API calls.

## Account deletion and queued jobs

- Every deletion (`AccountDeletionService.remove`) deletes the account's row first and ends its logins after the commit, so a deletion the database refuses leaves the person logged in. Access tokens go with the row. A login that couldn't be ended stays in Redis until it expires, but every request reads the account: once it is gone the request counts as logged out, so public routes (logging in again) work and the others answer `session_expired`. A database that fails at that read answers 500 and logs nobody out.
- After the commit, deletion removes the jobs whose data names the account by `accountId` from the queues `src/app/modules/account/account-jobs.service.ts` lists. A queue whose jobs carry an `accountId` goes on that list.
- A job added to one of them outlives the account if it is added after that removal. A producer whose job waits or is kept once done (a reminder, a merchant site check) therefore adds it through `addAccountJob` (`src/app/core/queue/add-account-job.ts`), which locks the account's row: deletion waits for the job and then removes it, or the account is gone and no job is added. Bank alerts are queued while their connection's row is locked, which deletion waits for too.
- A job a worker is running can't be removed. It keeps its queue's normal retention.
- The farewell email is queued last, so removing the account's jobs leaves it in place.
- Ending the logins, removing the Redis keys, removing the jobs and queueing the farewell each have a time limit: the deletion is done, so Redis not answering must not hold its reply.
