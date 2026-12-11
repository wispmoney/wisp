# E2E test helpers

The shared helpers of the Playwright suite under `test/`, and the rules for reusing them. Running specs, mocks and traps are in `docs/browser-and-e2e-testing.md`.

## Helpers

Look in `test/fixtures.ts`, `test/data/` (typed HTTP response fixtures, one module per contract) and `test/utils/` before writing a local helper. Fully mocked specs already get the defaults `test/fixtures.ts` registers; mock only what the scenario changes.

- Home, Insights and the month page show placeholders of the loaded size while sections load, so measure only after `expectLoaded` (`test/utils/layout.ts`) or a loaded value.
- Compare before-and-after positions with `layoutShifts` (`test/utils/layout.ts`), which allows 0.05px: WebKit and drawer transforms shift boxes by fractions of a pixel.
- To assert a message appears exactly once, use `countAfterToasts` (`test/utils/toasts.ts`), not a retrying `toHaveCount`.

## Reusing fixtures

- Tests that change account data or depend on an account having no bank data use `freshAccount`, so they do not depend on test order and stay safe to retry. Do not change seeded data another test reads. A flow that needs stored bank data the API cannot create signs in as an owner seeded for it alone and puts back what it changes, also at the start of a retry (`test/e2e/recurring/recurring-month.spec.ts`).
- Password changes and session revocation must not invalidate an identity another test or browser project reuses. Request `freshAccount` in the setup hook before navigating.
- Keep meaningful dates, amounts, category states, conversion evidence and linked identities explicit in the spec, not in fixture defaults.
- Do not cast incomplete responses to a contract type or share a mutable fixture between tests. Do not build HTTP mocks from API entity factories or database seeds: they represent different boundaries.

## Hook harness

`createHookHarness` is for cache behaviour the UI cannot set up. A named import missing from a stub is `undefined` in the harness, so the failure-path test throws `TypeError` instead of the expected error. Add every named import a hook uses from a stubbed module to the stubs; for `@/utils/api` or `sonner` add it to every stub of that module (for example `isAuthError: () => false`).
