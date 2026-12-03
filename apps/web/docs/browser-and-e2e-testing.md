# Browser and E2E testing

Recipes and traps for the Playwright suite under `test/`. Environment setup is in `docs/env-boundaries.md`; the shared helpers and the rules for reusing fixtures are in `docs/e2e-helpers.md`.

## Which specs need the stack

There are two kinds of spec:

- **Seeded specs** log in as seeded users through the `setup` project (`test/auth.setup.ts`) or create accounts through the real API (`freshAccount`). They need the E2E stack.
- **Fully mocked specs** answer every API call with `page.route` and declare `test.use({storageState: {cookies: [], origins: []}})`. List them with `git grep -l "storageState: {cookies: \[\], origins: \[\]}" test`. They run without Docker:

```bash
npm run test:e2e:specs -- <spec> --project=chromium --no-deps
```

`test:e2e:specs` runs against the stack already up; it neither resets nor seeds it.

Without `--no-deps` the `setup` project needs the seeded API. A seeded spec run with `--no-deps` fails at once with ENOENT on `playwright/.auth/*.json`.

A mocked spec is a UI integration test, not full-stack coverage: report it separately from seeded runs, and prove backend behaviour in the seeded suite or in `apps/api`.

## Choosing what to run locally

- Home specs build on `mockSyntheticHome` (`test/data/home-history.data.ts`). `test/e2e/home/layout.spec.ts` checks every width for overflow and cut amounts; `test/e2e/home/loading.spec.ts` fails a section that shifts the page as it fills in. When Home gains a query, add its mock there, its delay to that spec's `STAGGER` and its empty answer to `mockEmptyHome` in `test/utils/api-mocks.ts`; when a row layout changes, grep `test/e2e` for `boxOf(` on the surface you changed and run those specs too.
- Run the full suite locally only for cross-cutting changes (`src/utils/api.ts`, `src/query-client.ts`, routing, auth, providers, shared layout or `src/components/ui`) or to reproduce a CI failure the logs do not explain.

## Local runs and shared servers

- A pass that needed a retry is a flake; say so.
- Parallel Playwright runs in one checkout overwrite `test-results/` and `playwright-report/`. Give each run its own `--output` directory and `PLAYWRIGHT_HTML_OUTPUT_DIR`.
- Stop a background preview by PID or port. `pkill -f "<command line>"` also matches the shell running it.

## Flaky tests

CI retries a failed test twice, so a test that fails and then passes leaves the run green. The `Web E2E tests` job lists every such test, with its first error, in its run summary. A flake is fixed at its cause, in the test or in the product, found from the first attempt's error; the trace (`on-first-retry`) records the retry, not the failure. Each attempt's merged report is its own artifact (`playwright-report-attempt-<n>`), so a rerun keeps the failed try's error and its page snapshot (`error-context`). Raising a timeout, adding retries or sleeps, skipping or loosening a tolerance without a measured reason is not a fix.

- The router changes the address first and keeps the previous page on screen while the next page's code loads. An early `page.goto` can abort the import in WebKit. Wisp suppresses chunk recovery for that departure. Wait for something only the new page renders before navigating away, as `HomePage.expectToBeOnPage` and `LoginPage.expectToBeOnPage` do.
- To read a failed try's page snapshot: `gh run download <run> -n playwright-report-attempt-<n>`, then open the report. A shard's blob report (`playwright-blob-<shard>`) holds it too for one day, until that shard reruns.
- CPU throttling rarely reproduces a race between a user action and React's next render. Send the action from a `MutationObserver` in the same task the element appears in, then once with `setTimeout(…, 0)`: a race goes red on the first only. `test/e2e/banking/file-import.spec.ts` ("lists the supported files") presses Escape this way.

## Contracts to assert exactly

- Paged lists: seed more rows than one page, then assert the page length, the full `total`, the next page and that ids do not repeat. A 200 proves nothing.
- Server-side sort or filter: assert the request sent and the order of the rendered rows. A query that keeps previous data shows the old order while the new request is pending, so a sort that was never sent can look applied.
- When splitting or moving specs, compare `npx playwright test --list --reporter=json` before and after: it counts cases (each table row, in each browser project that runs it), not files.

## Fixtures and RED runs

- A fixture field the client type lacks (`satisfies <Type>`) fails the RED run on the build instead of on behaviour. Add the type field first.
- `test/` is compiled with `tsconfig.app.json` (`lib: ES2020`). Test code must fit that `lib`, not just the installed Node.
- Prove RED in a separate worktree checked out at origin/main, with only the new or changed spec copied in; a spec that passes there is not testing the change. Order assertions so the one specific to the change fails first.
- A RED run of a seeded spec leaves state behind (extra sessions, changed data). Reset the stack before the GREEN run.

## Route mocks

- Mock only the API request, never the document navigation to the same path. `routeBankConnectionsApi` in `test/utils/api-mocks.ts` shows the pattern. A JSON body replacing the SPA is a harness error.
- The query client retries non-final errors (`src/query-client.ts`), so a mocked 500 can keep a query retrying past the 10 s test timeout. Mock 429 for a generic error state (401 is also final but signs out), unless the hook sets `retry: false`. A 429 on a write, or on a read an action waits on, shows the shared rate-limit toast, though, so a test of a mutation's own failure toast mocks a 500 (mutations never retry).
- Later `page.route` handlers run first. To hold a request on top of a stateful mock, register a second route for the same URL that awaits a release promise, then calls `route.fallback()`. Release in `finally` so a failed assertion does not leave the request hanging. For several held writes, queue the resolvers and poll the queue length before each release; a single `let release` races.
- `route.fetch()` goes straight to the network; other `page.route` handlers do not intercept it.
- Chromium loads a `route.fulfill` image even when the real response would be blocked by `Cross-Origin-Resource-Policy`. For cross-origin image behaviour (bank logos load with `crossOrigin = 'anonymous'`), serve the image from a test-owned loopback HTTP server with the API's headers instead.

## Sessions, polling and offline

- A rendered row does not prove every authenticated request has finished: a late rolling-session `Set-Cookie` can restore cookies removed by `context.clearCookies()`. To test that race, hold a real response from `route.fetch()` across the cookie removal before `route.fulfill({response})`, and assert the protected request returns 401. Delaying `route.continue()` sends an unauthenticated request and cannot test it.
- Test reconnect session rejection on a protected route without its own data queries, such as `/settings/appearance`: other pages' requests produce their own 401 redirect and mask a broken `/accounts/me` handler. `onlineManager.setOnline(false)` can render the app before the query reports its network error.
- In polling tests, a request count does not prove the response or derived queries have settled. Keep the installed clock running with `page.clock.resume()` while awaiting polls, and assert the refreshed UI too.
- Offline specs need the service worker, which only a production build registers (see `docs/env-boundaries.md`).

## Dates

- Specs that depend on the local calendar set `timezoneId`; do not assume UTC midnight.
- `src/hooks/use-local-date.ts` is the reactive local-date owner, updating at local midnight and on focus. A parent calling `localDate()` during render keeps yesterday's value even when the child query refetches; pass one `useLocalDate()` value to every date-sensitive section.
- Rollover test: install `page.clock` just before midnight in the spec's zone and advance through it without navigating, with answers that differ by day. Test tab wake separately with `page.clock.setSystemTime()` plus a focus or visibility event.
- Do not pin an exact relative-time string computed at module load; suite delays cross minute boundaries.

## Dialogs, drawers and phone layouts

- Dialog open state that should close on Back lives in a search param on the host route. `src/routes/__root.tsx` sends such links on other pages to their host route. Close by stepping back to the entry the dialog opened from, as `useBankTransactionInspector` (`src/hooks/use-bank-transaction-inspector.ts`) does, replacing it only for a deep link. Test: open, Escape, then `page.goBack()` must leave the page.
- Constrain a dialog's inner `ScrollArea` with a definite content height or the `min-h-0` grid in `docs/frontend-conventions.md`; an unconstrained viewport grows off screen. Test real mouse-wheel scrolling and Chromium touch swipes (`Input.dispatchTouchEvent`, moves a frame apart); `scrollIntoViewIfNeeded()` is programmatic and passes on a broken dialog.
- `test/e2e/settings/dialog-focus.spec.ts` dismisses every settings drawer with Escape and Cancel; extend that loop for drawer regressions.
- On phone viewports, the fixed tab bar and stacked toasts cover controls near the bottom: press Enter on the focused control or scroll it to the centre first. `locator.click()`, `fill()` and `toBeInViewport()` pass even when another layer would take a real tap; to prove a tap lands, tap the box centre with `page.touchscreen.tap` or `page.mouse.click`.
- Phone screenshots are viewport shots, not `fullPage`: a full-page capture paints the fixed tab bar in the middle of the list.
- Wait out open animations with `animationsSettled` (`test/utils/layout.ts`) before screenshots or measuring; a mid-fade dialog looks transparent. Check the computed `backgroundColor`/`opacity` at rest before changing styles.
- Theme: the storage key is `vite-ui-theme`. Set it with `page.addInitScript` and assert the rendered theme; a different key leaves both captures in the default theme.
- The Transactions "+ Add filter" control scrolls only inside its Radix scroll-area viewport (`[data-radix-scroll-area-viewport]`, `FilterPaneScroll` in `src/features/banking/components/bank-transaction-filter-pane.tsx`); the options have no scroll box of their own. `openTransactionFilter` in `test/utils/transaction-filters.ts` opens one filter on either layout.

## Merchant logo rendering

Run `test/e2e/banking/merchant-logos.spec.ts` locally with localhost for both the web and API URLs, or its image server's cookie and same-site origin do not match. It mocks the API, so verify logo authorization against the API itself.

## Main flows: axe and Firefox

`mainFlowSpecs` (`playwright.config.ts`) run `expectAccessible` (`test/utils/accessibility.ts`) per screen and run in `firefox`; fix findings in the app. axe fails an `aria-label` that omits visible text in its control, aria-hidden text included: name by content (`src/components/shared/layout/app-nav.tsx`).

## Back-forward cache

`test/e2e/navigation/back-forward-cache.spec.ts` runs in its own `chrome` project and in `firefox`; run it with `--project=chrome --project=firefox --project=webkit`.

- Playwright launches Chromium with the back-forward cache turned off, and the headless shell never restores a page. The `chrome` project runs full Chromium without Playwright's `--disable-back-forward-cache` flag.
- Playwright's Firefox build turns the cache off and can't turn it back on; stock Firefox driven over WebDriver BiDi (`channel: 'moz-firefox'`) loses track of the page after Back. The `firefox` project checks the outcome only.
- A restored page fires no `load`, so `page.goBack()` waits forever. Pass `waitUntil: 'commit'` and assert on the page.

## WebKit project

Every iPhone browser is WebKit, so `playwright.config.ts` runs every spec a second time in the `webkit` project, a new spec included without listing it. It uses the desktop default viewport, so a spec reaches iPhone layouts by setting a phone width itself. Run one spec with `--project=webkit`.

- WebKit sends requests from a controlling service worker past `page.route`, so mocks stop applying once the worker takes over and requests leak to the real API. The project blocks service workers and ignores the saved-app specs that need one (`testIgnore` in `playwright.config.ts`); a new spec that needs the worker goes on that list.
- CDP touch gestures and hover-tooltip checks skip outside Chromium. Real iPhone touch, native drag-and-drop and the Android on-screen keyboard are not covered; check them by hand on a device.
- With Playwright's clock installed (`mockSyntheticHome` does), WebKit can report a stale mid-transition position for hundreds of milliseconds after a CSS transition ends, so an element that stands still may not have arrived. Read positions after `animationsSettled`, which polls because awaiting `animation.finished` fails in WebKit when an animation is cancelled.
- WebKit cannot fulfill a mocked 3xx; use `fulfillRedirect` (`test/utils/api-mocks.ts`). Only Chromium lets a test read the clipboard back.
- Put worst-case data (long names, large amounts, flags) in layout specs: kind seed data fits any screen in any engine.

## Visual checks that pass when they should not

- `toBeVisible()` passes for `sr-only` content. Assert geometry and a real Tab/Enter path for anything revealed on focus.
- Tailwind `outline-hidden` sets `--tw-outline-style: none`. Overriding only outline width or colour (for example on the Recharts surface in `src/components/ui/chart.tsx`) shows nothing; add `outline-solid` locally and check the computed style.
- Select Recharts 3 axis labels by `.recharts-cartesian-axis-tick-value`; tick-group selectors match nothing.
- A plain block `Card` ignores `gap-*` unless its caller makes it a grid or flex container.
- For colour contracts, compare the element's computed colour with a temporary `<span class="text-<token>">` probe in the page instead of hard-coding RGB.

## URL-backed search limits

To change the transaction search cap (`BANK_TRANSACTION_SEARCH_MAX_LENGTH`, see `docs/frontend-conventions.md`):

1. The cap is enforced by the input, the route schema and the API DTO. Raising one alone leaves the router error or turns it into an API rejection; change the API validator in `apps/api` in the same PR.
2. Percent-encoded three-byte characters cost nine request-line bytes each. `nginx/wisp.conf` sizes `large_client_header_buffers` for the current cap, and `scripts/wisp-web-security-headers-test.sh` sends 1000 `€` through both the SPA route and the API proxy. Update both with the cap.
3. In the existing search journey, type exactly the maximum, check it survives request, URL and reload, and that one more character is refused.

## Cash flow filters

`INTERNAL` is a parent of the internal-movement kinds (`BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS`). When narrowing to a child, replace the parent rather than appending; the API treats the list as OR. Test drill links into Transactions separately from direct `INTERNAL` and subtype URLs.

## Animation glitches

Sample `getBoundingClientRect()`, the body background and overlay opacity on every `requestAnimationFrame` inside one `page.evaluate`, and print only changes. A value pinned for exactly a library's transition length names the culprit. Then turn it into assertions in the spec for that flow.
