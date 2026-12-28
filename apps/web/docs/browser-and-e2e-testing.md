# Browser and E2E testing

Recipes and traps for the web tests. Rendering tests are Playwright specs in `test/e2e`; pure-module specs in `test/unit` run in Vitest (`npm run test:unit`), with no browser or stack. Environment setup: `docs/env-boundaries.md`. Shared helpers and fixture reuse: `docs/e2e-helpers.md`.

## Which specs need the stack

Tests create their accounts and data through the real API (`freshAccount`, `bankData`) and need the E2E stack. Only states the API can't produce on demand are mocked (`docs/e2e-helpers.md`); a describe that mocks every call, such as the worst-case data of a layout spec, declares `test.use({storageState: {cookies: [], origins: []}})`. Those tests run without Docker:

```bash
npm run test:e2e:specs -- <spec> --project=chromium
```

`test:e2e:specs` neither resets nor seeds the running stack.

A mocked spec is a UI integration test, not full-stack coverage: report it separately from stack runs, and prove backend behaviour in the stack suite or in `apps/api`.

`test/catalogue` (project `catalogue`) and `test/emails` (`emails`, after `npm ci` in `apps/api`) need no stack.

## Parallel workers

Tests sign up their own accounts and can run in parallel. CI runs one worker per shard, as two slowed tests without saving time. Tests share Mailpit, which `EmailUtils` reads by recipient and never empties. A test must not change stack-wide state (operator settings, the sign-up limit); mock it instead.

Playwright deals tests to the shards by count, in path order, and cuts a file only between tests in parallel mode. Many slow tests in one folder therefore fill one shard: when a shard nears its limit, compare the shards' times and move a slow group to the folder of a quicker one.

## Choosing what to run locally

- When Home gains a query, add its mock to the worst-case `mockSyntheticHome` (`test/data/home-history.data.ts`), its delay to `STAGGER` in `test/e2e/home/loading.spec.ts` and its empty answer to `mockEmptyHome` (`test/utils/api-mocks.ts`). After a row layout change, run the specs that grep finds for `boxOf(` on it.
- After a change to the catalogue or a core part, run `npx playwright test test/catalogue/measurements.spec.ts --project=catalogue -g "320px"`, which checks both themes.
- Test mode never queues currency conversion: after a reporting-currency change, "recalculating" holds until the next `bankData` call converts.
- The stack has no push keys: Notifications tests use `withPushKey`. A spec mocking reads on a real-data page sets `serviceWorkers: 'block'`, or the offline shell answers some reads before `page.route`.
- Run the full suite locally only for cross-cutting changes (`src/utils/api.ts`, `src/query-client.ts`, routing, auth, providers, shared layout or `src/components/ui`) or to reproduce a CI failure the logs do not explain.

## Local runs and shared servers

- A pass that needed a retry is a flake; say so.
- Parallel Playwright runs in one checkout overwrite `test-results/` and `playwright-report/`. Give each run its own `--output` directory and `PLAYWRIGHT_HTML_OUTPUT_DIR`.
- Stop a background preview by PID or port. `pkill -f "<command line>"` also matches the shell running it.

## Flaky tests

CI retries a failed test twice, so a test that fails and then passes leaves the run green. The `Web E2E tests` job lists every such test, with its first error, in its run summary and log. A flake is fixed at its cause, in the test or in the product, found from the first attempt's error; the trace (`on-first-retry`) records the retry, not the failure. Raising a timeout, adding retries or sleeps, skipping or loosening a tolerance without a measured reason is not a fix.

- The router changes the address first and keeps the previous page on screen while the next page's code loads. An early `page.goto` can abort the import in WebKit. Wisp suppresses chunk recovery for that departure. Wait for something only the new page renders before navigating away, as `home(page).arrived()` (`test/parts/home.ts`) does.
- Each attempt's report is its own artifact, so a rerun keeps the failed try's error and page snapshot (`error-context`): `gh run download <run> -n playwright-report-attempt-<n>`, then open the report. A shard's blob report (`playwright-blob-<shard>`) holds it too for one day, until that shard reruns.
- CPU throttling rarely reproduces a race between a user action and React's next render. Send the action from a `MutationObserver` in the same task the element appears in, then once with `setTimeout(…, 0)`: a race goes red on the first only.

## Contracts to assert exactly

- Paged lists: seed more rows than one page, then assert the page length, the full `total`, the next page and that ids do not repeat. A 200 proves nothing.
- Server-side sort or filter: assert the request sent and the order of the rendered rows. A query that keeps previous data shows the old order while the new request is pending, so a sort that was never sent can look applied.
- When splitting or moving specs, compare `npx playwright test --list --reporter=json` before and after: it counts cases (each table row, in each browser project that runs it), not files.

## Fixtures and RED runs

- Neither runner typechecks: a fixture field the client type lacks (`satisfies <Type>`) fails only `npm run typecheck`. Add the type field first.
- `test/` is compiled with `tsconfig.app.json` (`lib: ES2020`). Test code must fit that `lib`, not just the installed Node.
- Prove RED in a separate worktree checked out at origin/main, with only the new or changed spec copied in; a spec that passes there is not testing the change. Order assertions so the one specific to the change fails first.

## Route mocks

- Mock only the API request, never the document navigation to the same path. `routeBankConnectionsApi` in `test/utils/api-mocks.ts` shows the pattern. A JSON body replacing the SPA is a harness error.
- The query client retries non-final errors (`src/query-client.ts`), so a mocked 500 can keep a query retrying past the 10 s test timeout. Mock 429 for a generic error state (404 is final too, but some screens show "not found"; 401 signs out), unless the hook sets `retry: false`. A 429 on a write, or on a read an action waits on, shows the shared rate-limit notice, though, so a test of a mutation's own failure notice mocks a 500 (mutations never retry). A write with `failsInPlace` is the exception: its form says the 429 itself, without a notice.
- Later routes run first. To hold a request on top of a stateful mock, call `holdRequests` after the mock; release in `finally` so a failed assertion does not leave the request hanging. For several held writes, queue the resolvers and poll the queue length before each release; a single `let release` races.
- `route.fetch()` goes straight to the network; other `page.route` handlers do not intercept it.
- Chromium loads a `route.fulfill` image even when the real response would be blocked by `Cross-Origin-Resource-Policy`. For cross-origin image behaviour (bank logos load with `crossOrigin = 'anonymous'`), serve the image from a test-owned loopback HTTP server with the API's headers instead.

## Sessions, polling and offline

- A rendered row does not prove every authenticated request has finished: a late rolling-session `Set-Cookie` can restore cookies removed by `context.clearCookies()`. To test that race, hold a real response from `route.fetch()` across the cookie removal before `route.fulfill({response})`, and assert the protected request returns 401. Delaying `route.continue()` sends an unauthenticated request and cannot test it.
- Test reconnect session rejection on `/help`, which has no data queries: other pages' requests (Home's, for one) redirect on their own 401 and mask a broken `/accounts/me` handler. `onlineManager.setOnline(false)` can render the app before the query reports its network error.
- In polling tests, a request count does not prove the response or derived queries have settled. Keep the installed clock running with `page.clock.resume()` while awaiting polls, and assert the refreshed UI too.
- Offline specs need the service worker, which only a production build registers (see `docs/env-boundaries.md`).
- Chromium too sends a worker-controlled page's requests past `page.route`: specs mocking after load block service workers.

## Dates

- Specs that depend on the local calendar set `timezoneId`; do not assume UTC midnight.
- `src/hooks/use-local-date.ts` is the reactive local-date owner, updating at local midnight and on focus. A parent calling `localDate()` during render keeps yesterday's value even when the child query refetches; pass one `useLocalDate()` value to every date-sensitive section.
- Rollover test: install `page.clock` just before midnight in the spec's zone and advance through it without navigating, with answers that differ by day. Test tab wake separately with `page.clock.setSystemTime()` plus a focus or visibility event.
- Do not pin an exact relative-time string computed at module load; suite delays cross minute boundaries.

## Dialogs, drawers and phone layouts

- Dialog open state that should close on Back lives in a search param on the host route. Close by stepping back to the entry the dialog opened from, as `useBankTransactionInspector` (`src/hooks/use-bank-transaction-inspector.ts`) does, replacing it only for a deep link. Test: open, Escape, then `page.goBack()` must leave the page.
- Back ends state that has no address, such as selecting rows, through `src/hooks/use-back-steps.ts`: one history entry per open step, taken out again however the step ends.
- Constrain a dialog's inner `ScrollArea` with a definite content height or the `min-h-0` grid in `docs/frontend-conventions.md`; an unconstrained viewport grows off screen. Test real mouse-wheel scrolling and Chromium touch swipes (`Input.dispatchTouchEvent`, moves a frame apart); `scrollIntoViewIfNeeded()` is programmatic and passes on a broken dialog.
- `test/e2e/settings/dialog-focus.spec.ts` dismisses every confirmation in Settings with Escape and with Close or Cancel; extend that loop for a new one.
- A closing sheet keeps its content until it has moved away. Test what a Settings form must forget (a password, a secret) with Back and Forward during that movement, and a save that fails during it, as `test/e2e/settings/forms.spec.ts` does.
- Notices cover controls near the bottom of the window, above the dock below 1000px: press Enter or centre the control first. `locator.click()`, `fill()` and `toBeInViewport()` pass even when another layer would take a real tap; prove a tap lands with `page.touchscreen.tap` or `page.mouse.click` on the box centre.
- Check stays-in-place at phone width when the measured part, or anything beside or above it, sizes per phone (`max-sm:`, `pointer-coarse:`).
- Phone screenshots are viewport shots: `fullPage` paints the dock mid-list.
- Wait out open animations with `animationsSettled` (`test/utils/layout.ts`) before screenshots or measuring; a mid-fade dialog looks transparent. Check the computed `backgroundColor`/`opacity` at rest before changing styles.
- Theme: set it with `storeTheme` and assert the rendered theme with `expectTheme` (`test/utils/layout.ts`); ESLint rejects an emulated scheme, a hand-written `vite-ui-theme` write or an edit of the page's theme class outside the theme's own specs. Change an open page's theme in Settings.
- The Transactions filters are drafts until **Show N transactions** applies them; Escape leaves without applying. `filterPanel(page).open(...)` and `.close()` in `test/parts/filter-panel.ts` open a filter and apply the drafts on either layout.

## Merchant logo rendering

Run `test/e2e/banking/merchant-logos.spec.ts` locally with localhost for both the web and API URLs, or its image server's cookie and same-site origin do not match.

## Main flows: axe and Firefox

`mainFlowSpecs` (`playwright.config.ts`) run in `firefox` and under axe (`test/utils/accessibility.ts`). The specs of the phone dock and a step's buttons run in `firefox` too, which scrolls to focus by its own rules. axe fails an `aria-label` lacking its visible text, even aria-hidden (`src/components/shell/app-nav.tsx`).

## Back-forward cache

Run `test/e2e/navigation/back-forward-cache.spec.ts` with `--project=chrome --project=firefox --project=webkit`.

- Playwright launches Chromium with the back-forward cache turned off, and the headless shell never restores a page. The `chrome` project runs full Chromium without Playwright's `--disable-back-forward-cache` flag.
- Playwright's Firefox build turns the cache off and can't turn it back on; stock Firefox driven over WebDriver BiDi (`channel: 'moz-firefox'`) loses track of the page after Back. The `firefox` project checks the outcome only.
- A restored page fires no `load`, so `page.goBack()` waits forever. Pass `waitUntil: 'commit'` and assert on the page.

## WebKit project

Every iPhone browser is WebKit, so `playwright.config.ts` runs the specs a second time in the `webkit` project, except those its `testIgnore` lists. It uses the desktop default viewport, so a spec reaches iPhone layouts by setting a phone width itself. Run one spec with `--project=webkit`.

- The project blocks service workers, which WebKit lets send requests past `page.route` to the real API, and ignores the saved-app specs that need one (`testIgnore` in `playwright.config.ts`); a new spec that needs the worker goes on that list.
- CDP touch gestures and hover-tooltip checks skip outside Chromium. Real iPhone touch, native drag-and-drop and the Android on-screen keyboard are not covered; check them by hand on a device.
- With Playwright's clock installed (`mockSyntheticHome` does), WebKit can report a stale mid-transition position for hundreds of milliseconds after a CSS transition ends, so an element that stands still may not have arrived. Read positions after `animationsSettled`, which polls because awaiting `animation.finished` fails in WebKit when an animation is cancelled.
- WebKit cannot fulfill a mocked 3xx; use `fulfillRedirect` (`test/utils/api-mocks.ts`). Only Chromium lets a test read the clipboard back.
- Put worst-case data (long names, large amounts, flags) in layout specs: kind seed data fits any screen in any engine.

## Visual checks that pass when they should not

- `toBeVisible()` passes for `sr-only` content. Assert geometry and a real Tab/Enter path for anything revealed on focus.
- Tailwind `outline-hidden` sets `--tw-outline-style: none`. Overriding only outline width or colour (for example on the Recharts surface in `src/components/ui/chart.tsx`) shows nothing; add `outline-solid` locally and check the computed style.
- Select Recharts 3 axis labels by `.recharts-cartesian-axis-tick-value`; tick-group selectors match nothing.
- A plain block `Card` ignores `gap-*` unless its caller makes it a grid or flex container.
- For colour contracts, compare the element's computed colour with `themeColour` (`test/utils/panel-chart.ts`), never hard-coded RGB.

## URL-backed search limits

The API refuses an address with more values than it reads. `qs` alone would drop the ones past its limit, and the list would answer as if those filters weren't there. Keep that maximum out of `bankTransactionFilterSchema`: the web drops an address filter that breaks it.

To change the transaction search cap (`BANK_TRANSACTION_SEARCH_MAX_LENGTH`, see `docs/frontend-conventions.md`):

1. The input and the contract's `bankTransactionFilterSchema`, which the API checks requests and the web reads the address with, enforce the cap from that one constant.
2. One character takes up to 21 percent-encoded bytes: an emoji of two UTF-16 units with a variation selector (🏳️) counts once. An id in a list filter takes about 70. `nginx/wisp.conf` sizes `large_client_header_buffers`, and the API its headers, for the longest search and income source beside the most values the API reads (`apps/api/src/app/core/validation/long-addresses.ts`); `scripts/wisp-web-security-headers-test.sh` sends them through the SPA route and the API proxy. Update all of them with either cap.
3. In the existing search journey, type exactly the maximum, check it survives request, URL and reload, and that one more character is refused.

## Cash flow filters

`INTERNAL` is a parent of the internal-movement kinds (`BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS`). When narrowing to a child, replace the parent rather than appending; the API treats the list as OR. Test drill links into Transactions separately from direct `INTERNAL` and subtype URLs.

## Animation glitches

Sample `getBoundingClientRect()`, the body background and overlay opacity on every `requestAnimationFrame` inside one `page.evaluate`, and print only changes. A value pinned for exactly a library's transition length names the culprit. Then turn it into assertions in the spec for that flow.
