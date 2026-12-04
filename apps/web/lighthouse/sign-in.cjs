// Lighthouse CI runs this before collecting each URL, in the browser Lighthouse then measures with. Lighthouse's
// storage reset between runs clears the HTTP cache but keeps cookies, so the session set here holds for every run
// of the URL while each run still loads the app cold.
const SIGNED_OUT_PATHS = new Set(['/login', '/signup']);
// The seeded account with bank data (apps/api/scripts/seed-data/seed.constants.ts).
const ACCOUNT = {email: 'home@test.com', password: 'home-owner'};
// A seeded transaction that both Home and Transactions list.
const SEEDED_TEXT = 'Example Bookshop';

module.exports = async (browser, {url}) => {
  const page = await browser.newPage();
  try {
    const session = await page.createCDPSession();
    await session.send('Network.clearBrowserCookies');
    const {origin, pathname} = new URL(url);
    if (SIGNED_OUT_PATHS.has(pathname)) return;

    await page.goto(`${origin}/login`);
    const status = await page.evaluate(async (account) => {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(account),
      });
      return response.status;
    }, ACCOUNT);
    if (status !== 200) throw new Error(`Signing in the seeded account returned ${status}`);

    await page.goto(url);
    await page.waitForFunction(
      (text) => document.body.innerText.includes(text),
      {timeout: 30_000},
      SEEDED_TEXT,
    );
  } finally {
    await page.close();
  }
};
