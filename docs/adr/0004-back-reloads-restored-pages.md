# Back reloads a page the browser restores

Browsers can keep a page frozen when someone leaves it and restore that copy on Back, without loading it again (the back-forward cache). A restored Wisp page would show the account and data it had when it was left. Since then the browser may have signed out elsewhere or signed in as another account, and that page's writes would go to whatever account the cookie belongs to now. So Wisp reloads any page the browser restores, before it can be used (`apps/web/src/main.tsx`). Back then works like opening Wisp: the session check runs, an ended session goes to login, data saved for another account is dropped before anything shows, and other open tabs are left alone. Unsaved input on that page is lost.

Keeping a restored page while Wisp checks its session is not enough: the page stays usable while the check is pending, so a write could still reach another account. Switching accounts on restore would also clear the saved offline data that all tabs share, and that signs out other tabs that are already on the right account.

Firefox never restores Wisp. The router's history listens for `beforeunload` so a future leave prompt (`useBlocker`) can ask the browser to warn, and Firefox keeps pages with that listener out of its back-forward cache. Wisp registers no leave prompt, and hiding the listener would gain nothing while restored pages reload anyway, so it stays. Back in Firefox loads Wisp again.

Playwright cannot show a Firefox restore (its Firefox build turns the cache off), so the Firefox E2E project checks what Back shows, and the restore itself is tested in full Chromium with the cache turned on (`apps/web/test/e2e/navigation/back-forward-cache.spec.ts`).
