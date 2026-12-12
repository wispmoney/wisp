// Lighthouse CI runs this before collecting each URL, in the browser Lighthouse then measures with. Lighthouse's
// storage reset between runs clears the HTTP cache but keeps cookies, so the session set here holds for every run
// of the URL while each run still loads the app cold.
const SIGNED_OUT_PATHS = new Set(['/login', '/signup']);
// Seeded accounts (apps/api/scripts/seed-data/seed.constants.ts). Their data is dated October 2026 while Lighthouse
// runs on the real date, so each page's URL and text must show data whatever today is.
const HOME = {email: 'home@test.com', password: 'home-owner'};
const RECURRING = {email: 'recurring@test.com', password: 'recurring'};
// Per signed-in path: the account to sign in and a seeded value that shows the page loaded its data.
const PAGES = {
  '/': {account: HOME, text: 'Example Bookshop'},
  '/transactions': {account: HOME, text: 'Example Bookshop'},
  '/insights': {account: HOME, text: 'Housing and utilities'},
  // Its series ended in October; ended series fold behind one "Show N ended" line.
  '/recurring': {account: RECURRING, text: ' ended'},
  '/accounts': {account: HOME, text: 'Example Bank'},
  // Lighthouse's phone screen shows the list of sections here, which reads no data.
  '/settings': {account: HOME, text: 'Profile'},
};

module.exports = async (browser, {url}) => {
  const page = await browser.newPage();
  try {
    const session = await page.createCDPSession();
    await session.send('Network.clearBrowserCookies');
    const {origin, pathname} = new URL(url);
    if (SIGNED_OUT_PATHS.has(pathname)) return;
    const target = PAGES[pathname];
    if (!target) throw new Error(`No seeded account or text for ${pathname}`);

    await page.goto(`${origin}/login`);
    const status = await page.evaluate(async (account) => {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(account),
      });
      return response.status;
    }, target.account);
    if (status !== 200) throw new Error(`Signing in ${target.account.email} returned ${status}`);

    await page.goto(url);
    await page.waitForFunction(
      (text) => document.body.innerText.includes(text),
      {timeout: 30_000},
      target.text,
    );
  } finally {
    await page.close();
  }
};
