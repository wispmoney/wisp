<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/images/wisp-dark.svg" />
    <img src=".github/images/wisp-light.svg" alt="Wisp" width="280" />
  </picture>
</p>

<p align="center">
  <a href="https://github.com/wispmoney/wisp/actions" target="_blank">
    <img src="https://github.com/wispmoney/wisp/actions/workflows/ci.yml/badge.svg" alt="Build Status" />
  </a>
  <a href="https://nodejs.org/" target="_blank">
    <img src="https://img.shields.io/badge/node.js-26%2B-brightgreen" alt="Node.js Version" />
  </a>
</p>

## Wisp

Wisp is a personal-finance app. It synchronizes real bank data through [Enable Banking](https://enablebanking.com) and shows accounts, balances, transactions and recurring payments.

| Path                             | Contents                                                                                           |
| -------------------------------- | -------------------------------------------------------------------------------------------------- |
| [`apps/api`](apps/api/README.md) | NestJS backend, including the hosted MCP endpoint                                                  |
| [`apps/web`](apps/web/README.md) | React web app                                                                                      |
| [`ops`](ops/README.md)           | Deployment: deploy, install and backup scripts, host units, production and staging Compose files   |
| [`docs`](docs/ci-and-images.md)  | CI and images for both apps, decision records (`docs/adr/`), agent-skill settings (`docs/agents/`) |

Each app has its own `package.json`, lockfile and tooling; run npm commands inside its directory (`cd apps/api && npm ci`). The root `package.json` holds only Knip, the unused code report (`docs/ci-and-images.md`). Both apps need Node.js 26.x and Docker.
