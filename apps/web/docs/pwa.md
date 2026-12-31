# PWA and offline shell

## Where the manifest comes from

The build emits `manifest.webmanifest` from `pwaManifestPlugin` in `vite.config.ts`, using `VITE_BASE_PATH` for `id`, `start_url`, `scope` and every icon `src`. It overwrites `public/manifest.webmanifest`, which is a root-path copy for `vite dev`. Icon lists come from `config/app-icons.ts` (`PWA_ICONS` for the manifest, `PAGE_ICONS` for `index.html`). When changing names, colours or icons, change the plugin and `config/app-icons.ts`, and keep `public/manifest.webmanifest` in step.

The icons are the logo masters' web set, copied unchanged (DESIGN.md, Logo and icons). `icon-192.png` is also the push notification icon. `mark-light.svg` and `mark-dark.svg` serve only `public/browser-check.js`, which can't use the app's build. An installed app shows new icons only once the browser updates it, which can take days, or after it is installed again.

The manifest has no `theme_color`. Chrome on Android colours an installed app's navigation bar (the strip under the gesture bar) with it, and a manifest colour has no dark variant, so the bar would stay light in dark mode; without one it follows the phone's light or dark setting. The status bar takes the page's `theme-color` tags in `index.html`, one per colour scheme and both in the page's paper colour; once the app runs, both take the paper of the theme chosen in Wisp (`src/providers/theme.provider.tsx`). Chrome keeps an installed app's manifest colours until it updates the app, which can take days. Reinstalling picks up a change only once the new offline shell serves the manifest: the old worker keeps serving its cached copy until every Wisp page it controls has closed.

`index.html` links icons and the manifest with `%BASE_URL%`, so they follow `base`. `id` is set explicitly: without it the browser derives the app identity from `start_url`, and two apps on one origin would share an identity.

## Page titles and link previews

Routes set their tab title with `pageHead` (`src/utils/page-title.ts`); one without `head` keeps the root's "Wisp".

`index.html` also carries the link-preview tags. Link-preview crawlers need an absolute `og:image` address, so it is built from `VITE_APP_URL` (`docs/env-boundaries.md`); `public/social-preview.png` is rendered from the logo masters' lockup.

## Offline state

A request that gets no answer takes the app offline only if the health check fails too (`src/utils/api.ts`), so one blocked address costs only its own part of the screen. A check that fails after the connection has come back is asked again. The session check and an unfinished logout, which every request needs, do so at once. An answer to a request sent before going offline doesn't bring the app back: each return reloads everything, so the failing request would loop.

## When a page can't be shown

- "Can't reach Wisp" takes the place of a page only while there is none to show. A login, sign-up or reset page that is open stays, with what was typed, while the session is checked again (`src/app.tsx`).
- A page that breaks shows its screen inside the app (`src/components/shared/layout/broken-page.tsx`); an error outside every page shows it alone. The error tracker gets the error either way (`onCaughtError` in `src/main.tsx`).
- The line for old figures (`src/components/shell/app-state-line.tsx`) looks at the bank data the open page shows: offline at what is saved, and after a failed refresh at every read under the roots of `isBankData` (`src/features/banking/api/invalidate-bank-derived-data.ts`). A screen adds nothing for it if it keeps its figures when a refresh fails.
- A list counts as refreshed only when read again whole, not when its next page loads or one of its rows changes; offline and saved data go by that time too, which is set together with the data (`src/utils/last-refresh.ts`). A save's answer that is a whole read goes through `storeAnswer` and counts as a refresh.

## Offline shell

`config/offline-shell.ts` emits `sw.js` at build time only and names what it caches. A new file in `public/` fails the build until it is cached (`config/app-icons.ts`, or `PAGE_SCRIPTS` in `config/offline-shell.ts`) or listed in that file's `NOT_OFFLINE`. The bank picker's country flags stay out: the browser fetches only the flags shown, and connecting a bank needs the network.

`src/utils/register-offline-shell.ts` registers it only when `import.meta.env.PROD`, in a secure context, and only once the page's requests have been quiet for a moment: installing downloads the whole app, which would slow the first view. On activation the worker claims every open page. A page requested before activation but opened after that claim is missed, so once a worker is active, a page it does not control sends it `claim`. A build with `NODE_ENV=test` does not register it, and the offline specs wait for `navigator.serviceWorker.controller` (`docs/env-boundaries.md`).

`src/utils/offline-storage.ts` saves query data for offline use. Home shows saved figures only once it knows the reporting currency, so that root is `kept`. A save throttled before a logout is skipped without clearing storage: another tab may still be signed in. Other tabs sign out on logout, a refused saved session or another person's login (`announceAccountChange`). Raise `buster` whenever saved responses lack a field the app reads without a fallback, so older builds' data is dropped. An online reload refetches restored queries on first use. Saved data's age and owner: `docs/frontend-conventions.md`, "Query caches".

## Installing

`src/utils/installed-app.ts` keeps Chrome's `beforeinstallprompt` event from start-up, so the browser shows no banner and Wisp's Install buttons open its dialog; the event is spent once opened. Without that event the buttons show steps for the phone and browser in use. `src/features/install/utils/install-guide.ts` holds every step, note and exception as rows; a name in braces is drawn as the control people see. Nothing shows while Wisp runs installed (`display-mode: standalone` or `navigator.standalone`).

- Safari reports iOS 18.6 or 18.7 from iOS 26 on, so only the version of Safari itself tells the releases apart. Other browsers there may do the same: their steps then hold for every release.
- A page can't read how Safari's toolbar is laid out, nor whether it runs in Safari's panel inside another app. The steps name Share first and the button that hides it second.
- Samsung Internet makes the offer, but Android may block what it installs, so Wisp points to Chrome there instead.
- Firefox and DuckDuckGo on Android may add only a shortcut, and Samsung Internet's install may be blocked, so Settings › Notifications points to Chrome there, also after the browser reports an install. Opened from the home screen as an app, Firefox keeps the switch: push arrives there (Mozilla bug 1880000). Wisp promises an app without the address bar only where the browser is known to make one.
- To do offers the install on phones, as its last row. Closing it hides it for good on every device.
- Settings › Preferences offers it as its App row. Settings › Notifications offers it in place of the Bank connections switch where notifications need the installed app.

## Push alerts and the app badge

`sw.js` also handles `push` and `notificationclick` (`config/offline-shell.ts`). A click opens only URLs on this origin under the base path; anything else opens the start page.

- Settings › Notifications asks for permission only from its Bank connections switch; browsers refuse a prompt that no click started. `src/utils/push-device.ts` decides what the device supports: iPhone and iPad need a Home Screen app on iOS 16.4 or later, and Android asks for the installed app. An account without bank sync gets no switch, because bank connections are the only topic; on iPhone and iPad it then has no way to allow the badge either.
- While Wisp is open, the badge is the review-counts `uncategorized` (the Transactions tab's count) and clears at sign-out. The Badging API exists in installed desktop Chrome and Edge and in iOS Home Screen apps with notification permission; Android Chrome has none.
- Logging out unsubscribes the browser; the API also removes that session's subscriptions. A browser that is still subscribed registers itself with the session again when Wisp opens, so a session that expired does not end its alerts.
- A browser that lost its subscription while notifications stay allowed (clearing site data on Android does that) subscribes again without a prompt once a signed-in Wisp has loaded the alert settings. One switch covers the permission, this browser's subscription and the account's choice: turning it on also turns the account's choice back on, and turning it off ends only this device's alerts. Off stores a flag in `localStorage` that stops this until the switch is turned on again; logging out does not, so signing back in resumes alerts. A failed attempt stays silent and leaves the device off (iPhone and iPad may refuse outside a click), and an attempt that logout interrupts registers nothing.
- `test/e2e/settings/notification-alerts.spec.ts` drives the worker through Chromium DevTools in full Chromium (the headless shell denies notifications); WebKit skips it.

## Verifying a served build

Check the served URLs, not the source:

1. The document's `link[rel=manifest]` points at the manifest under the served base path.
2. The manifest parses and its `id`, `start_url` and `scope` match the served base path.
3. Every icon URL returns an image with the declared size. A wrong path returns the SPA's `index.html` with 200 (`try_files` in `nginx/wisp.conf`), which Chrome reports as `no-acceptable-icon`.
4. In Chromium, CDP `Page.getAppId` shows the resolved identity and `Page.getInstallabilityErrors` lists manifest and icon problems.

An installed shortcut keeps the old manifest's identity; remove it and install again after changing `id` or `start_url`.

## iOS home-screen apps

On a web change every spec also runs in WebKit, except the saved-app specs that need the service worker (`testIgnore` in `playwright.config.ts`), and none runs as an installed iOS Home Screen app. Gaps:

- Push and the app badge need the Home Screen app, notification permission and iOS 16.4 or later; check them on a device.
- Installed web apps on iOS do not capture links. A bank login that hands off to another app usually returns to Safari, which has its own cookie jar. The API's bank callback is public and state-based, so the connection is saved, but Safari then shows the login page; reopen the home-screen app.
