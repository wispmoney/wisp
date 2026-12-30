# E2E test helpers

Writing a spec under `test/e2e`, and its shared helpers. Running specs, mocks and traps: `docs/browser-and-e2e-testing.md`.

## Writing a spec

`test/e2e/banking/income-filter.spec.ts` shows the pattern.

- Import `test`, `expect` and the part helpers from `test/fixtures.ts`.
- Each test creates its own data through the real API. `freshAccount` signs up a new account, names it unless `test.use({named: false})`, ends its first setup unless `test.use({inSetup: true})`, and signs the page in; `unverifiedAccount` does the same with an unconfirmed email; `bankData` adds a bank connection with its accounts and transactions. Signed out, call `createVerifiedAccount` or `createUnverifiedAccount`. Other addresses: `EmailUtils.uniqueAddress()`.
- A part helper (`test/parts/`) takes a page or locator and returns locators and actions for one part of a screen, such as `transactionRow`. It never asserts. A helper one spec uses stays there.
- Find elements by role, label or text. A test id is allowed only for a reason `TEST_ID_REASONS` in `eslint.config.js` lists, such as a chart mark or a hidden file input.
- Mock only what a test can't make on its own account, through the helper in `test/utils/api-mocks.ts` named for that state: `errorReply`, `rateLimited`, `holdRequests`, `slowReplies`, `loseConnection`, `loseReplies`, `failChunkLoad`, `pageCodeThrows`, `bankProvider`, `bankSync`, `removedByLaterSync`, `aiReply`, `worstCaseReply`, `stackSetting`, `outsideService`. A body goes through `mockApi<Type>(page, url, body)` or, in a handler, `fulfillJson<Type>(route, body)`, typed from `@wisp/contracts` (errors: `ErrorResponse<Code>`, or `fulfillError(route, status)`); `fulfillJson<Type>(route, body, response)` keeps a fetched reply's headers. Watch requests with `page.on('request')`, `recordQueries` (`test/utils/requests.ts`) or, for an upload's form, `watchImportPosts`: Chromium hides unrouted upload bodies.
- Find the notice on screen with `toasts(page)` (`test/utils/toasts.ts`), its buttons with `notice(page)` (`test/parts/bulk-editing.ts`). One shows at a time: the newest shows at once and hides the earlier one until it leaves.
- Split a spec over 800 lines along its flows.

ESLint checks these rules, with Playwright's recommended set. Its `mock-helper` rule refuses a route in a spec; its `seeded-account` rule and the seed-import ban refuse an account the API seeds, which belongs to the API tests and Lighthouse.

## Test length

A test's time limit (`timeout` in `playwright.config.ts`, unless it sets its own) includes signing up its `freshAccount` and creating its `bankData`, so a test that walks through several flows times out on a slow CI runner. ESLint's `max-checks` rule refuses a test that writes more `expect` checks, in its own body and its steps, than its cap in `eslint.config.js`.

- Split a test that reaches the cap, or takes more than 60% of its time limit on CI, into one test per flow (AGENTS.md, "Writing tests"). Cut between flows, never at an arbitrary check, and keep every check.
- Each later flow starts from its own state, not by replaying earlier steps: the address (the date range tests in `test/e2e/banking/transaction-filters.spec.ts` open with `?date=`) or its own `bankData`.
- Many checks of one state, such as one per row, become one list or count assertion that still checks every value.

## Helpers

Look in `test/fixtures.ts`, `test/parts/`, `test/data/` (typed responses, one module per contract) and `test/utils/` before writing a helper. Fully mocked specs already get the fixture defaults; mock only what the scenario changes.

- Before measuring, wait for a loaded value, then `expectLoaded` (`test/utils/layout.ts`), which passes before rendering.
- While loading, transaction details show the listed row.
- Compare positions with `layoutShifts` (`test/utils/layout.ts`): WebKit and drawer transforms shift boxes by fractions of a pixel.
- Jump the clock 15 seconds or more with `runClock` or `skipClock` (`test/utils/clock.ts`): a bare jump times out open requests.
- To assert a message appears once, use `countAfterToasts` (`test/utils/toasts.ts`), not a retrying `toHaveCount`.
- Categorize ignores a press in the first quarter second of a step, so a double press counts once: step with `pressUntil` (`test/utils/transaction-category.ts`). Every other part ignores only the second press of a double click or tap that opened it, on the same spot: a test that taps on at once taps another spot, or steps past the double press with `runClock`.

## Reusing fixtures

- Tests that change account data or depend on an account having no bank data use `freshAccount`, so they stay safe to retry in any order. A flow that needs stored bank data creates it for its `freshAccount` with `bankData`, which calls the API's test-mode data route (`test/e2e/banking/own-transfers.spec.ts`).
- Password changes and session revocation must not invalidate an identity another test or browser project reuses. Request `freshAccount` in the setup hook before navigating.
- Keep meaningful dates, amounts, category states, conversion evidence and linked identities explicit in the spec, not in fixture defaults.
- Do not cast incomplete responses to a contract type or share a mutable fixture between tests. Do not build HTTP mocks from API entity factories or database seeds: they represent different boundaries.

## Hook harness

`createHookHarness` is for cache behaviour the UI cannot set up. A named import missing from a stub is `undefined` in the harness, so the failure-path test throws `TypeError` instead of the expected error. Add every named import a hook uses from a stubbed module to the stubs; for `@/utils/api` add it to every stub of that module (for example `isAuthError: () => false`).
