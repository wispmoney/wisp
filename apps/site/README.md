# Wisp public site

The pages of wispmoney.com, built with [Astro](https://astro.build/) into plain files that Nginx serves. Its look comes from the [web app](../web/README.md): the site reads the app's design values and components from `apps/web/src`, so a change there changes both. `config/web-app.ts` holds what the app's files need to be drawn outside the app.

The site isn't live. Every page asks search engines to stay away (`src/layouts/page.astro`), and the bare domain forwards to the app (`ops/Caddyfile`).

## Setup

You need [Node.js](https://nodejs.org/) 26, and [Docker](https://www.docker.com/) for the tests. The site compiles the web app's files, so it needs both apps' packages:

```bash
npm --prefix ../web ci
npm ci
npm run dev
```

## Settings

Both are read when the site is built. `Dockerfile.production` holds the values the published image gets.

| Setting          | Off                              | On                                                                     |
| ---------------- | -------------------------------- | ---------------------------------------------------------------------- |
| `SIGN_UP_OPEN`   | Sign-up buttons say Opening soon | They open the app's page                                               |
| `BANK_SYNC_LIVE` | The Plus button says Coming soon | It says Get Plus once sign-up is open too, and Opening soon until then |

To see a page with both on: `SIGN_UP_OPEN=true BANK_SYNC_LIVE=true npm run dev`.

## Adding a page

Add it to `src/pages` with one of the layouts in `src/layouts`: `reading.astro` for text, `page.astro` for anything else. Link it from `src/addresses.ts` or the footer; the tests fail on a page the footer leaves out. The sitemap and the tests find it by themselves. `/busy`, where the demo sends people when it is full, is in neither (`astro.config.ts`).

- A component from the web app also needs a `@source` line in `src/styles/site.css`, or its styles are missing.
- A link to the app takes `TO_APP` (`src/addresses.ts`). `src/source-tag.ts` then adds the source tag the visitor arrived with. It travels in the addresses and is never stored in the browser. `noreferrer` keeps the app from recording this site as the one that sent them.
- Prices and limits come from `src/prices.ts`.
- A change people notice gets an entry at the top of `src/changelog.ts`, once it is released: the day it reached production.
- `/security` is written for people who aren't technical: each claim is true of the code, the server and the privacy notice, and no claim links to code. The tests fail when a linked section of the app's pages is gone.
- Only Umami's hosts may be called besides the site itself (`nginx/security-headers.conf`).

## Tests

The tests walk every built page in the production image, once with both settings off and once with both on:

```bash
npx playwright install chromium
npm run images:build
npm run images:start
npm run test:walk
npm run images:stop
```

`SITE_CLOSED_PORT` and `SITE_OPEN_PORT` move the two servers from ports 4321 and 4322.
