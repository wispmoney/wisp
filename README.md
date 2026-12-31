<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/images/wisp-dark.svg" />
    <img src=".github/images/wisp-light.svg" alt="Wisp" width="280" />
  </picture>
</p>

<p align="center">
  <a href="https://github.com/wispmoney/wisp/actions/workflows/ci.yml?query=branch%3Amain" target="_blank">
    <img src="https://github.com/wispmoney/wisp/actions/workflows/ci.yml/badge.svg?branch=main" alt="Build Status" />
  </a>
</p>

# Wisp

Wisp shows what happens with your money, across your bank accounts, in one place. It takes your real transactions, sorts them into categories, compares each month with your usual spending and finds recurring payments. It is read-only: it can't move money.

It is for people at any bank, in any country that [Enable Banking](https://enablebanking.com) covers. A new account starts by importing statement files from the bank. Connecting a bank directly is a permission given per account.

**Status.** Wisp runs at [app.wispmoney.com](https://app.wispmoney.com), but sign-up isn't open yet.

**Licence.** The source is published for viewing only, all rights reserved ([LICENSE](LICENSE)).

**Contributions.** Wisp doesn't accept pull requests from outside.

**Security.** Report a vulnerability privately, as [SECURITY.md](SECURITY.md) describes.

## Run it locally

You need Node.js 26 and Docker with Compose. Ports 1025, 3000, 5173, 5432, 6379 and 8025 must be free. If one is taken, [use another](apps/api/README.md#ports).

Start the API. This also starts PostgreSQL, Redis and a local mailbox in Docker:

```bash
git clone https://github.com/wispmoney/wisp.git
cd wisp
npm --prefix apps/api ci
npm --prefix apps/api run start:dev
```

In a second terminal, in the same `wisp` folder, start the web app:

```bash
npm --prefix apps/web ci
VITE_API_URL=http://localhost:3000 npm --prefix apps/web run dev
```

Open http://localhost:5173 and sign up with a made-up address such as `user@example.com`. The code to confirm it arrives in the local mailbox at http://localhost:8025. The local setup contacts no bank and no AI model, so add data by importing a statement file.

Ctrl+C stops each app. PostgreSQL, Redis and the mailbox keep running until you stop them; your data stays:

```bash
npm --prefix apps/api run docker:dev:stop
```

## What is where

| Path                                                 | Contents                                                                           |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [`apps/api`](apps/api/README.md)                     | The API (NestJS, PostgreSQL, Redis), including the MCP endpoint for AI tools       |
| [`apps/web`](apps/web/README.md)                     | The web app (React, Vite)                                                          |
| [`apps/site`](apps/site/README.md)                   | The public site (Astro)                                                            |
| [`packages/contracts`](packages/contracts/README.md) | Request and response shapes both apps share                                        |
| [`ops`](ops/README.md)                               | Deploying, backups, and the production and staging servers                         |
| [`docs`](docs/ci-and-images.md)                      | CI and releases, the wording guide, and decision records in [`docs/adr`](docs/adr) |
| [`GLOSSARY.md`](GLOSSARY.md)                         | What Wisp's terms mean                                                             |

Each app has its own `package.json` and lockfile. Run npm commands inside its directory. The root `package.json` holds only Knip, the unused code report ([docs/ci-and-images.md](docs/ci-and-images.md)).
