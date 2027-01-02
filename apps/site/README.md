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

They are read when the site is built. `Dockerfile.production` holds the values the published image gets.

| Setting           | Off                                                  | On                                                                     |
| ----------------- | ---------------------------------------------------- | ---------------------------------------------------------------------- |
| `SIGN_UP_OPEN`    | Sign-up buttons say Opening soon                     | They open the app's page                                               |
| `SYNC_LIST_SHOWN` | The bank pages say that not every bank has bank sync | They say it per bank, with its logo (the default)                      |
| `BANK_SYNC_LIVE`  | The Plus button says Coming soon                     | It says Get Plus once sign-up is open too, and Opening soon until then |

To see a page with sign-up and bank sync on: `SIGN_UP_OPEN=true BANK_SYNC_LIVE=true npm run dev`.

## Adding a page

Add it to `src/pages` with one of the layouts in `src/layouts`: `reading.astro` for text, `page.astro` for anything else. Add its link to `src/addresses.ts`, which also holds the links to pages the app still has, and put it in the footer, or in `HEADER_LINKS` for the header and the phone's menu; the tests fail on a page the footer leaves out. A new kind of page also goes in `ONE_OF_EACH_KIND` in `test/site.spec.ts`, whose pages get the slower checks. The sitemap and the tests find it by themselves. `/busy`, where the demo sends people when it is full, is in neither (`astro.config.ts`).

- A component from the web app also needs a `@source` line in `src/styles/site.css`, or its styles are missing.
- A part that runs React in the browser is started from a `<script>`, as `src/components/start-finder.tsx` does. Astro's `client:` directives write code into the page, which the security policy blocks.
- A link to the app takes `TO_APP` (`src/addresses.ts`). `src/source-tag.ts` then adds the source tag the visitor arrived with. It travels in the addresses and is never stored in the browser. `noreferrer` keeps the app from recording this site as the one that sent them.
- Prices and limits come from `src/prices.ts`.
- A change people notice gets an entry at the top of `src/changelog.ts`, once it is released: the day it reached production.
- `/security` is written for people who aren't technical: each claim is true of the code, the server and the privacy notice, and no claim links to code. The tests fail when a linked section of the app's pages is gone.
- Only Umami's hosts may be called besides the site itself (`nginx/security-headers.conf`), and the app's server from the preview (`nginx/preview-headers.conf`).

## Homepage

- The preview in the hero is the app itself: `apps/web/preview.config.ts` builds the app's root and five of its pages into the site, and `src/components/home/app-preview.astro` shows that in a frame. A changed screen changes the preview. What a preview has no use for (search, details, device alerts) is in `apps/web/src/preview/left-out.tsx`.
- Its figures are the [example account's](../api/docs/demo-accounts.md#the-public-sites-answers), which the app's server prepares each day. The build draws Home at three widths from `apps/web/preview/answers.json`; the visitor sees that first, and keeps it when the server can't be reached. CI replaces the file with that day's answers from the API of the same commit before it builds the image. The one in the repository is for builds on your machine: `scripts/take-example-answers.sh` renews it from a running E2E stack.
- The preview is view only: `apps/web/src/preview/view-only.ts` stops every control that doesn't open one of the five screens. The page keeps scrolling until the visitor presses the preview or moves into it by keyboard.
- The amounts in its graphics come from the example account (`src/home-figures.ts`), on one fixed day in the middle of a month, so that they never look thin. What is above usual follows the app's own rule (`apps/api/docs/totals-and-reports.md`).
- A graphic is a `moment.astro` with a text that says what it shows. It plays once when half of it is on screen. Its plain styles are its last frame, which is what people see without scripts or with reduced motion; the steps before it are in `src/styles/site.css`.
- Logos are the files in `src/logos/`, unaltered: a shop's stands small beside its own transaction, a bank's beside its name. A shop without a file shows its category. Use a bank's symbol, because its full name doesn't read at that size. `src/banks/removed-logos.json` takes a bank off this page too, under any name `src/logos/homepage-banks.ts` gives it.
- The plans come from `src/components/plans.astro`, which the pricing page shows too.

## Bank finder and guides

Every guide is made from `OFFERED_BANKS` in `packages/contracts/src/banks.ts`, the banks the app offers: a verified bank gets a page, the others don't. Correct a step there, never here. `exportSteps.unconfirmed` shows the general steps for any bank instead of the bank's own, with the line that the names in its menu may differ, and `memberNames` gives the banks of a group the group's guide.

Each bank can be added with bank sync, statement files or both, and its page shows each way it has. The site describes bank sync as it will work: `BANK_SYNC_LIVE` changes only the Plus button. A bank without a guide opens `/guides/bank-sync` when it has bank sync, and `/guides/any` when it doesn't.

Which banks have bank sync comes from `src/banks/sync-list.json`: bank names by country code, and the folder that holds their logos. **The list in the repository is invented** (`scripts/invent-sync-list.ts`), and the site must not go live on it. The real one is the list of the provider that bank sync will run on:

- `node --env-file=<file> scripts/refresh-sync-list.ts` saves it with its logos from an env file that holds `SYNCI_TOKEN`. It reads every page of Synci's list and keeps the European banks. It is written from Synci's documentation and has not run against the real service; an answer of another shape stops it before it changes anything. The new logos go in a folder of their own before the list that names it replaces the old list in one step, so a run stopped at any moment leaves a list with its own logos. Review the result in a PR. CI and the site never call the provider.
- If the provider objects to the list being shown, build with `SYNC_LIST_SHOWN=false`: the answer, the names only that list has and all bank logos are gone from the site, the homepage's own included.
- When a bank asks for its logo to be removed, add its name to `src/banks/removed-logos.json`, as `src/banks/sync-list.json` writes it. The logo is gone from the next build in every country, and a refresh doesn't bring it back: it stops when the provider has no bank of that name, or when the logo can't be read and its copies under other names can't be found. The bank then shows its initials.

## Tests

The preview's tests read the example account from a running API, so start the [web app's E2E stack](../web/docs/env-boundaries.md#e2e-stack) first. The tests walk every built page in the production image as published and with sign-up and bank sync on, and check the finder without the bank sync list too:

```bash
npm --prefix ../web run docker:test:up
scripts/take-example-answers.sh
npx playwright install chromium
npm run images:build
npm run images:start
npm run test:walk
npm run images:stop
```

The second command also changes `apps/web/preview/answers.json`; leave that out of a commit that isn't about the built figures.

`SITE_CLOSED_PORT`, `SITE_OPEN_PORT` and `SITE_UNLISTED_PORT` move the servers from ports 4321, 4322 and 4323, and `SITE_NAME` renames the images and containers, so that two checkouts can run side by side.
