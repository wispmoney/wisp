# Wisp web app

The web app of [Wisp](../../README.md). It shows a person's accounts, transactions, spending and recurring payments. It is built with React 19, TypeScript, Vite, Tailwind CSS and TanStack Router and Query, and gets all its data from the [API](../api/README.md).

## Setup

You need [Node.js](https://nodejs.org/) 26, and [Docker](https://www.docker.com/) for the E2E tests. Start the [API](../api/README.md) first, then:

```bash
npm ci
VITE_API_URL=http://localhost:3000 npm run dev
```

The app opens at http://localhost:5173. [`docs/env-boundaries.md`](docs/env-boundaries.md) describes the other settings, how to pass them, and which browsers the build supports.

## Commands

| Command                  | What it does                                                                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `npm run build`          | Type-checks and builds the production bundle                                                                                       |
| `npm run typecheck`      | Type-checks the app and its tests                                                                                                  |
| `npm run lint:check`     | Lints. `npm run lint` also rewrites files                                                                                          |
| `npm run format:check`   | Checks formatting. `npm run format` rewrites files                                                                                 |
| `npm run test:unit`      | Unit tests of modules without a screen, in Vitest. They need no browser and no Docker. For one file: `npm run test:unit -- <file>` |
| `npm run test:e2e:local` | Deletes and recreates the E2E stack and its database, seeds it, then runs every browser test                                       |

## E2E tests

The Playwright tests run against PostgreSQL, Redis, Mailpit and the API in Docker. Playwright builds and serves the app itself. More about running them: [`docs/browser-and-e2e-testing.md`](docs/browser-and-e2e-testing.md).

Locally the API is the image `ghcr.io/wispmoney/api:main`. Docker keeps using the copy it already has, so fetch the newest one before you start the stack. On a stack that is already running, read [API image](docs/env-boundaries.md#api-image) first:

```bash
scripts/e2e-compose.sh pull api
```

To test against an API change that isn't merged, set `WISP_API_E2E_IMAGE` to an image that has it, such as a pull request's `ghcr.io/wispmoney/api:pr-<n>`.

CI runs the tests on every pull request that changes an app, and on `main`:

- A change to the web app runs them in every browser `playwright.config.ts` names. If the API didn't change, they run against the API image already on `main`, or against a new build when that image is older than the last API change.
- A change to the API alone runs them in Chromium only, plus the email checks, against an API image built from that change.

[CI and images](../../docs/ci-and-images.md) has the details.
