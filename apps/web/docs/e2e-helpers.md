# E2E test helpers

The shared helpers of the Playwright suite under `test/`, and the rules for reusing them. Running specs, mocks and traps are in `docs/browser-and-e2e-testing.md`.

## Helpers

Look in these before writing a local helper:

- `test/fixtures.ts`: the page objects as fixtures, `freshAccount` (a new verified account with no bank data, logged in) and `createVerifiedAccount(request)` (the same without logging in, for tests that log in through the UI). Fully mocked specs get `mockEmptyHome`, no bank connections, file import off and no push from here by default.
- `test/data/`: complete typed HTTP response fixtures (`createAccount`, `createBankTransaction`, recurring series with demo and worst-case months, imports). Override the fields the scenario depends on; keep its actions and assertions in the spec.
- `test/utils/`: route mocks (`test/utils/api-mocks.ts`, and one module per surface: accounts, bank connections, recurring, file import, bank picker, transaction filters), layout measurement (`test/utils/layout.ts`), Mailpit codes (`test/utils/email-utils.ts`), the hook harness and toast counting.
- Home, Insights and the month page show placeholders of the loaded size while sections load, so measure only after `expectLoaded` (`test/utils/layout.ts`) or a loaded value.
- `countAfterToasts(page, locator)` (`test/utils/toasts.ts`) counts matches once, after the toasts already raised have rendered. Use it to assert a message appears exactly once; a retrying `toHaveCount` would wait an extra toast out.

## Reusing fixtures

- Tests that change account data or depend on an account having no bank data use `freshAccount` rather than a seeded account, so they do not depend on test order and stay safe to retry. Do not change seeded data another test reads. The exception is a flow that needs stored bank data the API cannot create: it signs in as an owner seeded for it alone and puts back what it changes, also at the start of a retry (`test/e2e/recurring/recurring-month.spec.ts`).
- Password changes and session revocation must not invalidate an identity another test or browser project reuses. Request `freshAccount` in the setup hook before navigating.
- Keep meaningful dates, amounts, category states, conversion evidence and linked identities explicit in the spec, not in fixture defaults. Use local helpers for repetition within one spec and shared helpers only for a contract multiple specs need.
- Do not cast incomplete responses to a contract type or share a mutable fixture between tests. Do not use API entity factories or full database seeds to construct HTTP mocks: they represent different boundaries.
- Write repeated validation cases as a `for` loop over a table of cases.

## Hook harness

`createHookHarness` is for cache behaviour the UI cannot set up. A named import missing from a stub is `undefined` in the harness, so the failure-path test throws `TypeError` instead of the expected error. Add every named import a hook uses from a stubbed module to the stubs; for `@/utils/api` or `sonner` add it to every stub of that module (for example `isAuthError: () => false`, `toast.error: () => undefined`). Current users: `grep -rl createHookHarness test`.
