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
// main figure show data whatever today's date is.
const SIGNED_IN_PAGES = {
  '/': {account: HOME, figure: 'main section[aria-label="Spending"] .figure'},
  '/transactions': {account: HOME_ACCOUNTS, figure: '[data-transaction-row]'},
  '/trends': {account: HOME, figure: 'main section li .figure'},
  '/upcoming': {account: RECURRING, figure: 'main section .figure'},
  '/accounts': {account: HOME, figure: '[data-testid="accounts-total"] [role="slider"]'},
  '/settings': {account: HOME, figure: 'a[href="/settings/preferences"]'},
};

module.exports = async (browser, {url}) => {
  const page = await browser.newPage();
  try {
    const session = await page.createCDPSession();
    await session.send('Network.clearBrowserCookies');
    const {origin, pathname} = new URL(url);
    if (SIGNED_OUT_PATHS.has(pathname)) return;
    const target = SIGNED_IN_PAGES[pathname];
    if (!target) throw new Error(`No seeded account or main figure for ${pathname}`);

    await page.goto(`${origin}/login`);
    const {email, password} = target.account;
    await page.waitForSelector('input[type="email"]', {visible: true});
    await page.type('input[type="email"]', email);
    await page.type('input[type="password"]', password);
    const [answer] = await Promise.all([
      page.waitForResponse((response) => new URL(response.url()).pathname === '/api/auth/login'),
      page.keyboard.press('Enter'),
    ]);
    if (!answer.ok()) throw new Error(`Signing in ${email} returned ${answer.status()}`);
    await page.waitForFunction(() => location.pathname !== '/login');

    await page.goto(url);
    await page.waitForFunction(
      (figure) =>
        !document.querySelector('[aria-busy="true"]') &&
        [...document.querySelectorAll(figure)].some(
          (shown) => shown.checkVisibility({visibilityProperty: true}) && shown.innerText.trim(),
        ),
      {timeout: 30_000},
      target.figure,
    );
    const shown = new URL(page.url()).pathname;
    if (shown !== pathname) throw new Error(`Opening ${pathname} ended on ${shown}`);
  } finally {
    await page.close();
  }
};
