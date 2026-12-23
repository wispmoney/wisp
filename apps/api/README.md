# Wisp API

The backend of [Wisp](../../README.md), built with [NestJS](https://nestjs.com) on PostgreSQL and Redis. It imports statement files, syncs banks through [Enable Banking](https://enablebanking.com), and serves accounts, balances and transactions to the [web app](../web/README.md) and, read-only, to AI tools over [MCP](docs/mcp.md).

## Setup

You need [Node.js](https://nodejs.org/) 26 and [Docker Engine](https://docs.docker.com/engine/) 28 or later.

```bash
npm ci
npm run start:dev
```

`start:dev` starts PostgreSQL, Redis and Mailpit in Docker, then the API on port 3000, and restarts it when a file changes. Mailpit shows every email the API sends at http://localhost:8025.

## Settings

Development settings are in `.env.development`. To change one on your machine, or to add a key, put it in `.env.development.local`, which Git ignores and which wins over the first file. `src/app/core/config/config.schema.ts` lists every setting with its default.

These features are off by default:

| Feature                                 | Needs                                                              | Doc                                                |
| --------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------- |
| AI categorization                       | `ANTHROPIC_API_KEY`                                                | [`docs/categorization.md`](docs/categorization.md) |
| Merchant search, for categorization     | `BRAVE_SEARCH_API_KEY`                                             | [`docs/categorization.md`](docs/categorization.md) |
| Merchant logos                          | `ANTHROPIC_API_KEY`, unless `MERCHANT_LOGOS_CACHED_ONLY` is `true` | [`docs/merchant-logos.md`](docs/merchant-logos.md) |
| Statement file import                   | nothing; `.env.development` turns it on                            | [`docs/file-import.md`](docs/file-import.md)       |
| Column mapper, for unknown file layouts | `ANTHROPIC_API_KEY`                                                | [`docs/file-import.md`](docs/file-import.md)       |

The sender, the sender logo and operator alerts are described with production's settings in [`ops/README.md`](../../ops/README.md) (Email, Operator alerts).

## Commands

| Command             | What it does                                                                            |
| ------------------- | --------------------------------------------------------------------------------------- |
| `npm run test`      | Unit tests                                                                              |
| `npm run test:e2e`  | E2E tests against their own PostgreSQL, Redis and Mailpit in Docker, removed afterwards |
| `npm run typecheck` | Type-checks the API and its tests                                                       |
| `npm run lint`      | Lints, and rewrites files. `npm run lint:check` only reports                            |
| `npm run format`    | Formats, and rewrites files. `npm run format:check` only reports                        |
| `npm run db:seed`   | Deletes everything in the development database, then fills it with made-up data         |

Testing in detail: [`docs/e2e-and-seeding.md`](docs/e2e-and-seeding.md).
