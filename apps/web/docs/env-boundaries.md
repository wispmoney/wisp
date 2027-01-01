# Environment boundaries

How the build, the E2E stack and the API image fit together, and the traps at each boundary.

## Vite values

`vite-env.d.ts` declares the values the app and tests read:

| Variable            | Read by                                                           | Notes                                                                                                                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_API_URL`      | `src/utils/api.ts`                                                | `Dockerfile.production` builds with `/api`; Nginx proxies `/api/` to the API.                                                                                                                                                                   |
| `VITE_APP_URL`      | `playwright.config.ts` (`webServer.url`, `baseURL`), `index.html` | The app's own origin. `index.html` builds the link-preview image's absolute address from it; `Dockerfile.production` defaults it to `https://app.wispmoney.com`. Empty means `page.goto('/login')` fails with "Cannot navigate to invalid URL". |
| `VITE_EMAIL_UI_URL` | `test/utils/email-utils.ts`                                       | Mailpit UI.                                                                                                                                                                                                                                     |
| `VITE_SITE_URL`     | `src/utils/site-url.ts`                                           | The public site's origin, without a slash at the end; empty means `https://wispmoney.com`. The app starts a demo by itself only for a visitor who comes from there, and sends people to its busy page. Playwright runs set an invented one.     |
| `VITE_RELEASE`      | `src/utils/error-tracking.ts`                                     | The commit error events name; `Dockerfile.production` sets it from `IMAGE_REVISION`. Empty sends events without a release.                                                                                                                      |
| `VITE_BASE_PATH`    | `vite.config.ts`                                                  | Optional, default `/`. Sets Vite `base`, the generated manifest and the offline shell. See `docs/pwa.md`.                                                                                                                                       |

`npm run dev` and `npm run build` read these from `.env.*` files or the process environment; `.env.*` is ignored by Git, so a fresh clone or worktree has none. For Playwright runs, `playwright.config.ts` sets the three URLs on the process from the E2E stack's configuration as Compose resolves it ("E2E stack" below), unless the process already has a value, so the specs never see a development env file's `VITE_*` values, which may name a development API or inbox the specs would write to. A checkout without its own stack file or `WISP_E2E_*` settings gets the default stack's addresses without Docker.

When the `webServer` build (route generation and `vite build` without the typecheck, then a preview on `VITE_APP_URL`'s port) or catalogue server fails, Playwright reports only "Process from config.webServer was not able to start". Run `npm run build` directly with the same environment to see the real error.

## Supported browsers

The `browserslist` list in `package.json` names a fixed minimum version per browser, and `config/browser-targets.ts` turns it into Vite's build target. A browser below it gets a message instead of the app from `public/browser-check.js`. When the list changes, change the features that script tests, the versions its message names, and `SUPPORTED_BROWSERS` in `src/features/support/constants.ts`, which Help and Terms show.

## The first frame

`public/first-theme.js` gives the page its theme (chosen in Wisp, else the device's) before the first paint, so a slow start isn't white in dark theme. It blocks the paint, so keep it tiny. It needs to run in supported browsers only: an older one gets its message, in the device's theme, from `public/browser-check.js`. It is a file because the content security policy allows no inline script, and it reads the storage key that `src/providers/theme.provider.tsx` writes.

`config/opening.ts` then draws the page's frame before the app's code has run: the bar or dock, the title's place and still grey shapes. The build renders it from the components and class lists the real pages use (`src/components/shell/opening`). When the top of a page changes, change its frame too; `test/e2e/navigation/opening.spec.ts` compares the two.

- It holds no figure, name, date or other account data, only remembered sizes and counts: it shows before the session is checked. The address and whether a saved account is on the device choose it; without one, an address in the app gets the login page's frame. The person may still be logged in, so that frame loads neither the login page's code nor its title font. An address with a search, or below a main page, gets only the bar or dock. Add data has its own, plus one for first setup, remembered until log-out. Later steps, links from emails and public pages share plain frames.
- It is hidden from assistive technology, can't be focused, and goes once `#root` has a `main`, or when a script or its own layout breaks.
- A page's first loading state shows the controls its frame shows: `only-bones` (`src/index.css`) hides all but grey shapes and parts marked `data-stands`.
- Its script, kept small, asks for the page's code but sends nothing to the API.
- The frame stands still in a box of its own (`contain-strict`). Moving shapes, or a frame in the page's flow, hold up the figures on a slow phone.
- No CSS rule starts at `body:has(…)` or `:root:has(…)`. Chrome then works out the whole page's styles again when the frame goes. Mark the root instead (`src/components/core/page-marks.ts`).
- Without counts from an earlier visit, Home's frame drops `data-sized` parts, as Home does.

## `NODE_ENV` changes the build

The build reads the ambient `NODE_ENV`. With `NODE_ENV=test` (or anything other than unset/`production`) during `vite build`:

- `import.meta.env.PROD` is false, so `src/utils/register-offline-shell.ts` does not register the service worker. Specs that wait for `navigator.serviceWorker.controller` (offline and network-resilience specs) time out.
- `import.meta.env.DEV` is true, so `src/main.tsx` wraps the app in `StrictMode` and `src/routes/__root.tsx` renders the router devtools in the preview build.
- The bundle uses the development JSX runtime.

`import.meta.env.MODE` stays `production` for `vite build` regardless of `NODE_ENV`.

Rules:

- If a shell exports `NODE_ENV=production`, `vite` dev can crash before any request with `_jsxDEV is not a function` (mixed JSX runtimes). Set `NODE_ENV=development` for `npm run dev`; that is a harness failure, not a test result.

## E2E stack

`docker-compose.e2e.yml` runs the stack with synthetic configuration. The API E2E stack takes Docker-assigned ports and runs alongside it. Check `docker compose ls --all` and `docker ps` before `docker:test:up`/`down`; `docker:test:down` runs `down -v --remove-orphans` and deletes the database volume.

A second checkout runs its own stack beside the first by naming another project and free ports in its `.env.development.local`; check them first (`ss -ltn`, or `lsof -iTCP -sTCP:LISTEN` on macOS), since Playwright reuses any server on the web or catalogue port (`playwright.config.ts`). `scripts/e2e-compose.sh`, which the npm scripts and `playwright.config.ts` run, passes that file to Compose, the only reader of it, and refuses a project that differs from the file's `WISP_E2E_PROJECT`:

```sh
WISP_E2E_PROJECT=wisp-web-2
WISP_E2E_WEB_PORT=5174
WISP_E2E_API_PORT=3001
WISP_E2E_MAIL_PORT=8026
```

- The API runs with `NODE_ENV=test`, which drops and recreates the schema on boot. Every browser test can sign up from one address (`apps/api/docs/request-limits.md`, "Tests"). Seed only after the API is healthy: `docker:test:up` waits (`--wait`), then `db:seed:e2e` seeds inside the `api` container. A seed run before the API started is wiped, so logins report a wrong email or password.
- The API accepts only the origin `WEB_BASE_URL` names in `docker-compose.e2e.yml`. Serve the app on exactly that origin for specs that reach the API: `127.0.0.1` or another port fails every sign-up.
- Banking provider calls point at `https://api.example.invalid` and AI categorization is off. Specs that need provider responses mock them with `bankProvider` or `bankSync` (`test/utils/api-mocks.ts`).
- New accounts get bank sync, so the banking specs can connect banks. File import is on with the mapper off: a file in no known layout is refused, not sent to a model. Merchant logos show only what test data stores.
- Web specs never sign in as a seeded account (the `seeded-account` rule and the seed-import ban in `eslint.config.js`); the seed is for the API's own tests and Lighthouse (`apps/api/docs/e2e-and-seeding.md`, "Seeded data"). A run needs the seed only for its lifted daily sign-up limit and its open demo, so a stack is reused across runs without reseeding.

## API image

E2E runs the API image named in `docker-compose.e2e.yml`: `${WISP_API_E2E_IMAGE:-ghcr.io/wispmoney/api:main}`. `docker:test:up` never downloads a newer one: run `scripts/e2e-compose.sh pull api` first, on a stack no other run is using, since the next `up` then replaces its API and empties its database. A local run proves nothing about an unmerged API change unless `WISP_API_E2E_IMAGE` points at an image that contains it: build one from this checkout (`docker build -t wisp-api:local -f apps/api/Dockerfile .` at the repository root) or use a PR's `ghcr.io/wispmoney/api:pr-<n>`.

## Seeded preview for manual review

1. Confirm the worktree, branch and `HEAD` you intend to show. `vite preview` and `vite` on 5173 may belong to another checkout; check the listener's working directory before reusing it.
2. Start and seed the stack (`npm run docker:test:up && npm run db:seed:e2e`), or reuse a running one after confirming its project label.
3. Start the app with process-scoped values: `VITE_API_URL=http://localhost:3000 npm run dev`. Verify one real browser request reaches that API origin; a 200 for the document does not prove API calls work.
4. Hand over `http://localhost:5173/<route>` and say which pages need a login. Do not print seeded credentials or storage state.

## Production image

`Dockerfile.production` builds with `VITE_API_URL=/api` and `VITE_BASE_PATH=/`, keeps the source maps out of the served files (CI uploads them), compresses the text files, then serves `dist` from Nginx on port 8080 with `nginx/wisp.conf`. `vite.config.ts` merges small shared files: many are slow on phones. Browsers keep `/assets/` for good (a changed file gets a new name), but not the page and worker. `nginx/wisp.conf` proxies `/api/` and `/bank-connections/callback` to `api:3000` and applies `nginx/security-headers.conf` to the SPA. Integrations derives the absolute MCP server URL from `VITE_API_URL` and the browser origin. Error reports keep no account, request, user or page-address data, only route templates (`src/utils/error-event-scrub.ts`), since an address can hold an account id or a search. They leave out the error's message too (`apps/api/docs/errors.md`, "Error reports").
