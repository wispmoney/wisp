// Lighthouse CI: runs this before collecting each URL, in the browser Lighthouse then measures with. Lighthouse's
// storage reset between runs clears the HTTP cache but keeps cookies.
const SIGNED_OUT_PATHS = new Set(['/login', '/signup']);
const SEED = require('node:fs').readFileSync(
  require('node:path').join(__dirname, '../../api/scripts/seed-data/seed.constants.ts'),
  'utf8',
);
const seeded = (name) => {
  const value = (key) => SEED.match(new RegExp(`${name}_ACCOUNT_${key} = '([^']+)'`))?.[1];
  const account = {email: value('EMAIL'), password: value('PASSWORD')};
  if (!account.email || !account.password) throw new Error(`No ${name} account in the API seed`);
  return account;
};
const HOME = seeded('HOME');
const RECURRING = seeded('RECURRING');
const HOME_ACCOUNTS = seeded('HOME_ACCOUNTS');
// docs/ci-and-images.md, "What each job covers": the seeded data is dated October 2026, so each page's URL and
// text show data whatever today's date is.
const SIGNED_IN_PAGES = {
  '/': {account: HOME, text: 'Example Bookshop'},
  '/transactions': {account: HOME_ACCOUNTS, text: 'Example Kiosk'},
  '/trends': {account: HOME, text: 'Housing and utilities'},
  '/upcoming': {account: RECURRING, text: ' · Next 30 days'},
  '/accounts': {account: HOME, text: 'Example Bank'},
  '/settings': {account: HOME, text: 'Profile'},
};

module.exports = async (browser, {url}) => {
  const page = await browser.newPage();
  try {
    const session = await page.createCDPSession();
    await session.send('Network.clearBrowserCookies');
    const {origin, pathname} = new URL(url);
    if (SIGNED_OUT_PATHS.has(pathname)) return;
    const target = SIGNED_IN_PAGES[pathname];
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
