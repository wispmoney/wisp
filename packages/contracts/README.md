# @wisp/contracts

The API's request and response shapes, the zod schemas that check its requests, and their fixed value lists (categories, cadences, directions). Both apps import them, so a renamed or dropped field fails type-checking in both. The API's MCP tools use them too.

## Rules

- Describe the JSON on the wire: dates and amounts are `string`, absent values are `null`, no `Date`, entities or class instances. Except query filters: `queryDecoded` (`src/query.ts`) reads a single list value as a list and `'true'` as true.
- One dependency is allowed: zod, at the version both apps use. `.github/scripts/check-repo.mjs` refuses any other.
- Request schemas live in contracts as zod schemas. So does each user-facing error's code and wording. Other UI copy stays in the web app.
- No Nest or browser APIs; the code must compile under both apps' compiler settings.
- One file per API area, holding both its shapes and its value lists, re-exported from `src/index.ts`. Add a value list to the area that owns it.
- A contract change tests, releases and deploys both apps in one pass, so it can be breaking in a single PR. When a response shape changes in a way old data can't satisfy, bump the offline cache `buster` in `apps/web/src/utils/offline-storage.ts`, or the web app may read old-shaped saved responses after the update. Already-open tabs keep the old web code until they reload.
- `src/ecb-currencies.ts` is generated from the ECB by `.github/scripts/ecb-currencies.mjs` (see `docs/ci-and-images.md`); run the script instead of editing it. The currency lists derive from it: `REPORTING_CURRENCIES` holds the ones still published, `BANK_IMPORT_CURRENCIES` every one with rates.
- API-internal types (entities, detection state) stay in the API.
- The bank list (`src/banks.ts`) is the exception: the web app and the public site show its export steps, so they live here, with each entry's sources in `docs/bank-sources.md`. It names the API's built-in layouts by id; an API unit test keeps those ids and the layouts in agreement.

## How each consumer loads it

- zod: a peer dependency. Node resolves it from this folder, so each app points that lookup at its own copy, below.
- API: a `file:../../packages/contracts` dependency. `npm ci` links this package's `node_modules` to the API's (`apps/api/scripts/link-contracts-peers.mjs`). `npm --prefix apps/api run contracts:build` compiles `dist/` to CommonJS (`apps/api/scripts/mark-contracts-commonjs.mjs`) so the API loads one zod; `src/` stays ESM for the web; the API's build, start, lint, typecheck and E2E hooks run it first. Jest and ts-jest (`apps/api/tsconfig.jest.json`) map the import to `src/`, so unit tests need no build.
- Web: an alias to `src/` in `apps/web/vite.config.ts` and `apps/web/tsconfig.app.json`; nothing to build. Both point `zod` at the web's copy, and `apps/web/playwright.config.ts` runs tests under that tsconfig.
- Docker: both images build from the repository root, with this package two levels above the app, as in the checkout. The API image keeps the link; its smoke check loads zod through it.

Formatting follows `.prettierrc`; `eslint.config.js` holds the copy check, the API's type-aware rules and nested-ternary ban. The API's `format` and `lint` run both.
