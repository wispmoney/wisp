# Wisp Web Agent Instructions

Paths are relative to `apps/web` unless they start at the repository root.

## Read before touching

- `docs/browser-and-e2e-testing.md`: before writing or running Playwright specs, mocking routes, testing dialogs, drawers, dates or search limits. Shared test helpers: `docs/e2e-helpers.md`.
- `docs/env-boundaries.md`: before changing `VITE_*` values, `NODE_ENV`, `docker-compose.e2e.yml`, the API image, Nginx or `Dockerfile.production`, or when local E2E setup fails.
- `docs/frontend-conventions.md`: before changing feedback/toasts, merchant logo tiles, phone layouts, scrolling, copy, query caches or `src/components/ui`. Settings screens: `docs/settings-screens.md`.
- `docs/product-ui-rules.md`: before deciding what a screen, card, chart, list or filter shows.
- `docs/pwa.md`: the manifest, icons, base path or offline shell. `docs/file-import.md`: the statement file import's screens in the Add data sheet.
- `DESIGN.md`: read before any UI change (colours, type, sizes, components, patterns); it is the design system's single document. `PRODUCT.md`: product scope and product rules.

## Commands and traps

- Fresh worktree: `npm ci`, `npx playwright install chromium firefox webkit`, then `npm run generate-routes`. `src/routeTree.gen.ts` is generated and ignored by Git; when it is missing or stale (rerun after adding, renaming or deleting a route), `lint:check` shows dozens of `no-unsafe-*` or implicit-`any` errors in untouched files.
- There is no unit-test runner; all tests are Playwright specs under `test/` (`test/unit` holds pure-module specs). Find the e2e specs for a change by grepping `test/e2e` for the route, component or label; most e2e specs do not import `src`, so `--only-changed` misses them.
- `npm run test:e2e:local` resets the Docker services (`down -v`), seeds and runs the whole suite on this checkout's stack. Locally, run only the specs for your change; on the default stack, which other worktrees may share, start a run only when `pgrep -af 'playwright test'` shows no other.
- `.env.*` is ignored, so a fresh worktree has no `VITE_*` values and Playwright uses the default stack's. A checkout running its own stack names its ports in `.env.development.local` (`docs/env-boundaries.md`); pass any other values inline for the process.
- Leave `NODE_ENV` unset for builds and Playwright: a value other than `production` makes `import.meta.env.DEV` true in a `vite build`, turning on StrictMode and the router devtools and stopping the offline shell (`docs/env-boundaries.md`).
- Playwright reuses any server on `VITE_APP_URL` (`reuseExistingServer`), else starts a preview on its port. Another worktree's preview on 5173 means the wrong build: check the listener, or run this checkout's own stack on free ports (`docs/env-boundaries.md`, "E2E stack").
- A web change that needs an API change is tested against it only in the same PR, or locally with `WISP_API_E2E_IMAGE` pointing at an image built from `apps/api`. Never weaken assertions to match an older API.
- `scripts/wisp-web-security-headers-test.sh` builds the production image and probes the SPA and the API proxy (needs Docker). Update it with any change to `nginx/`.

## Code conventions not enforced by tooling

- Tests that change account data use `freshAccount`, not a seeded account, unless the flow needs stored bank data the API cannot create; then it signs in as an owner seeded for it alone and puts back what it changes.
- Filenames are kebab-case; hooks export `useX` from `use-x.ts`. DTO files in feature `types` directories define a Zod schema and infer the exported type from it.
- API request and response types and the fixed value lists they use come from `@wisp/contracts` (root `packages/contracts`); pass them to `api.get<T>()` and check request bodies with `satisfies`. Labels and other UI copy for those values stay in the feature's `types` or `utils`.
- JSON API hooks use the `api` wrapper in `src/utils/api.ts` with TanStack Query; it owns the shared auth/network toasts and redirects. Mutations never retry or queue for replay (`src/query-client.ts`).
- Prettier covers `src/**/*.{js,jsx,ts,tsx}` only; edit `src/index.css` and Markdown by hand. `npx prettier --write src` touches CSS too, so run it on changed paths and check `git status` for collateral files. `prettier-plugin-tailwindcss` stays last in `plugins`.
- A new or changed data-driven card, row or list extends its layout spec's worst-case data (`docs/browser-and-e2e-testing.md`): long and unbreakable names, huge amounts, and labels that wrap at 150% text, at 320px and 1440px.
