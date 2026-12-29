import type {Locator, Page} from '@playwright/test';
import type {BankTransactionBulkCategoryUpdate, TestBankDataRequest} from '@wisp/contracts';

import {monthsBetween, paid} from '../../data/home-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountDeletion,
  accountsPage,
  expect,
  home,
  loginForm,
  loginSettings,
  preferencesSettings,
  settingsDialog,
  sidebar,
  test,
  transactionDetails,
  transactionList,
} from '../../fixtures';
import {slowReplies} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {allOf, boxOf, layoutShifts, pageScroller} from '../../utils/layout';
import {browserMovesPages, recordPageMoves} from '../../utils/page-moves';
import {authenticatorCode, turnOnThroughApi} from '../../utils/two-factor';
import {LOGIN_PAGE} from '../../utils/url';

test.use({serviceWorkers: 'block'});

const NOW = new Date('2026-11-05T12:00:00.000Z');
const PHONE = {width: 390, height: 844};
const DESKTOP = {width: 1280, height: 800};
const HOME = /^https?:\/\/[^/]+\/(?:\?|$)/;

const IN = 'from the right';
const OUT = 'from the left';

const SECTIONS = [
  {
    path: 'preferences',
    label: 'Preferences',
    shows: (page: Page) => page.getByRole('radio', {name: 'Dark'}),
  },
  {
    path: 'login',
    label: 'Login and security',
    shows: (page: Page) => loginSettings(page).changePassword,
  },
  {
    path: 'notifications',
    label: 'Notifications',
    shows: (page: Page) => page.getByRole('region', {name: 'Notifications on this device'}),
  },
  {
    path: 'categorization',
    label: 'Categorization',
    shows: (page: Page) => page.getByRole('switch', {name: 'Categorize with AI'}),
  },
  {
    path: 'integrations',
    label: 'Connected apps',
    shows: (page: Page) => page.getByRole('heading', {name: 'Access tokens', exact: true}),
  },
  {path: 'data', label: 'Your data', shows: (page: Page) => accountDeletion(page).open},
] as const;

const OLD_ADDRESSES = [
  {old: 'profile', now: 'preferences', title: 'Preferences'},
  {old: 'appearance', now: 'preferences', title: 'Preferences'},
  {old: 'security', now: 'login', title: 'Login and security'},
  {old: 'profile?form=change-email', now: 'login?form=change-email', title: 'Change email'},
  {
    old: 'profile?form=change-month-start',
    now: 'preferences?form=change-month-start',
    title: 'Month start',
  },
  {
    old: 'security?form=change-password',
    now: 'login?form=change-password',
    title: 'Change password',
  },
  {
    old: 'security?form=two-factor',
    now: 'login?form=two-factor',
    title: 'Two-factor authentication',
  },
] as const;

const twoYears = (): TestBankDataRequest => ({
  accounts: [
    {
      name: 'Everyday account',
      iban: 'NL91ABNA0417164300',
      transactionsFetchedThrough: '2026-11-04',
      transactions: monthsBetween('2025-01', '2026-10').flatMap((month) => [
        paid(`${month}-03`, '-85.00', 'Example Market', 'GROCERIES'),
        paid(`${month}-12`, '-32.50', 'Example Bistro', 'EATING_OUT'),
        paid(`${month}-19`, '-64.00', 'Example Store', 'SHOPPING'),
        paid(`${month}-25`, '2400.00', 'Example Employer', 'INCOME'),
      ]),
    },
  ],
});

const currentLabels = (nav: Locator) =>
  nav
    .locator('a[aria-current="page"]')
    .evaluateAll((links) => links.map((link) => link.textContent?.trim()));

const fillOf = (row: Locator) =>
  row.evaluate((element) => getComputedStyle(element, '::before').backgroundColor);

const edgeOf = (row: Locator) =>
  row.evaluate((element) => getComputedStyle(element, '::before').borderTopWidth);

const scrollTop = (page: Page) => pageScroller(page).evaluate((element) => element.scrollTop);

async function scrollPage(page: Page, top: number) {
  await pageScroller(page).evaluate((element, to) => (element.scrollTop = to), top);
  await expect.poll(() => scrollTop(page)).toBe(top);
}

async function recordEmptyPaper(page: Page) {
  const most = await pageScroller(page).evaluateHandle((scroller) => {
    const record = {most: 0};
    const content = scroller.firstElementChild!.lastElementChild!;
    const measure = () => {
      const {bottom} = scroller.getBoundingClientRect();
      const padding = parseFloat(getComputedStyle(scroller.firstElementChild!).paddingBottom);
      const empty = bottom - content.getBoundingClientRect().bottom - padding;
      if (scroller.scrollTop > 0) record.most = Math.max(record.most, empty);
      requestAnimationFrame(measure);
    };
    requestAnimationFrame(measure);
    return record;
  });
  return () => most.evaluate((record) => record.most);
}

test.describe('Settings over a page', () => {
  test.beforeEach(async ({page, bankData}) => {
    await bankData(twoYears());
    await page.clock.setFixedTime(NOW);
  });

  test('on a phone, each Back undoes one step: the form, the section, the list, and then Home as it was left', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    const moves = await recordPageMoves(page);
    await page.goto('/?period=2026-10-01&day=2026-10-12');
    const {latest} = home(page);
    await expect(latest.getByRole('link').first()).toBeVisible();
    await scrollPage(page, 300);
    await sidebar(page).settings.click();
    const settings = settingsDialog(page);
    await expect(page).toHaveURL(/\/settings$/);
    await expect(settings.title('Settings')).toBeFocused();
    await expect(settings.close).toHaveText('Home');

    await settings.section('Login and security').click();
    await expect(page).toHaveURL(/\/settings\/login$/);
    await expect(settings.title('Login and security')).toBeFocused();
    await expect(settings.close).toHaveText('Settings');
    await loginSettings(page).changePassword.click();
    const form = settings.form('Change password');
    await expect(form).toBeVisible();

    await page.goBack();
    await expect(form).toBeHidden();
    await expect(page).toHaveURL(/\/settings\/login$/);
    await expect(loginSettings(page).changePassword).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(settings.section('Login and security')).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/\/\?period=2026-10-01&day=2026-10-12$/);
    await expect(latest).toHaveAccessibleName('Up to 12 Oct');
    await expect(sidebar(page).settings).toBeFocused();
    await expect.poll(() => scrollTop(page)).toBe(300);
    expect(await moves()).toEqual([IN, IN, OUT, OUT]);
  });

  test('on desktop, one Back leaves Settings from any section, and Transactions is filtered, scrolled and open as before', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const moves = await recordPageMoves(page);
    await page.goto(`/transactions?categories=${encodeURIComponent('["GROCERIES","EATING_OUT"]')}`);
    const list = transactionList(page);
    await expect(list.rows.nth(20)).toBeVisible();
    await scrollPage(page, 600);
    await list.rows.nth(14).getByRole('button').first().click();
    const details = transactionDetails(page);
    await expect(details.root).toBeVisible();
    const opened = page.url();
    const top = await scrollTop(page);
    const gear = sidebar(page).settings;
    await gear.click();
    const settings = settingsDialog(page);
    await expect(settings.title('Preferences')).toBeVisible();
    await expect(settings.close).toHaveText('Transactions');
    for (const name of ['Login and security', 'Notifications', 'Categorization']) {
      await settings.section(name).click();
      await expect(settings.title(name)).toBeVisible();
    }
    await gear.click();
    await expect(settings.title('Preferences')).toBeVisible();
    await settings.list.getByRole('link', {name: 'Help'}).click();
    await expect(page.getByRole('heading', {level: 1, name: 'Help'})).toBeVisible();
    await nextFrames(page);
    await page.goBack();
    await expect(settings.list.getByRole('link', {name: 'Help'})).toBeFocused();
    await nextFrames(page);

    await page.goBack();
    await expect(page).toHaveURL(opened);
    await expect(details.root).toBeVisible();
    await expect(gear).toBeFocused();
    await expect.poll(() => scrollTop(page)).toBe(top);
    expect(await moves()).toEqual([IN, IN, OUT, OUT]);
  });

  test('nothing moves with reduced motion, also when it is turned on during a movement, nor when the browser moved the page back itself', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.emulateMedia({reducedMotion: 'reduce'});
    const moves = await recordPageMoves(page);
    await page.goto('/');
    const {settings: gear} = sidebar(page);
    const settings = settingsDialog(page);
    await gear.click();
    await expect(settings.title('Settings')).toBeVisible();
    await settings.close.click();
    await expect(gear).toBeFocused();
    expect(await moves()).toEqual([]);

    await page.emulateMedia({reducedMotion: 'no-preference'});
    await gear.click();
    await expect(settings.title('Settings')).toBeVisible();
    expect(await moves()).toEqual([IN]);
    await browserMovesPages(page, true);
    await page.goBack();
    await expect(gear).toBeFocused();
    expect(await moves()).toEqual([]);
    await page.addStyleTag({content: '[data-page-movement] {animation-duration: 20s !important}'});
    await gear.click();
    await expect(settings.title('Settings')).toBeVisible();
    expect(await moves()).toEqual([IN]);
    const moved = page.locator('[data-page-movement]');
    // WebKit: also lists a transition of the animation's own variable, which moves nothing.
    const isSliding = () =>
      moved.evaluate((part) => part.getAnimations().some((one) => one instanceof CSSAnimation));
    expect(await isSliding()).toBe(true);
    await page.emulateMedia({reducedMotion: 'reduce'});
    await expect(moved).not.toHaveClass(/slide-in/);
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await nextFrames(page);
    expect(await isSliding()).toBe(false);
  });

  for (const {stays, isBusy} of [
    {stays: '', isBusy: false},
    {stays: ', also while a part of it stays busy', isBusy: true},
  ])
    test(`a list that became empty while Settings was open shows no empty paper after Back${stays}`, async ({
      page,
    }) => {
      await page.setViewportSize(DESKTOP);
      await page.goto(
        `/transactions?categories=${encodeURIComponent('["GROCERIES","EATING_OUT"]')}`,
      );
      await expect(transactionList(page).rows.nth(20)).toBeVisible();
      await scrollPage(page, 1200);
      await sidebar(page).settings.click();
      await expect(settingsDialog(page).root).toBeVisible();
      const moved = await page.request.patch(`${API_URL}/bank-transactions/bulk-category`, {
        data: {
          filter: {categories: ['GROCERIES', 'EATING_OUT']},
          category: 'SHOPPING',
          scope: 'SELECTED',
        } satisfies BankTransactionBulkCategoryUpdate,
        headers: APP_ORIGIN_HEADERS,
      });
      expect(moved.ok()).toBe(true);

      await pageScroller(page).evaluate(
        (scroller, busy) => scroller.firstElementChild!.setAttribute('aria-busy', `${busy}`),
        isBusy,
      );
      const emptyPaper = await recordEmptyPaper(page);
      await page.goBack();
      await expect(page.getByText('No matches', {exact: true})).toBeInViewport();
      await expect.poll(() => scrollTop(page)).toBe(0);
      expect(await emptyPaper()).toBeLessThanOrEqual(1);
    });

  test('a search typed but not yet applied is there after Settings', async ({page}) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/transactions');
    const {search, rows} = transactionList(page);
    await expect(rows.first()).toBeVisible();
    await page.clock.install({time: NOW});
    await search.fill('Bistro');
    await sidebar(page).settings.click();
    await expect(settingsDialog(page).root).toBeVisible();
    await page.clock.runFor(1000);
    await expect(page).toHaveURL(/\/settings\/preferences$/);
    await page.goBack();
    await expect(search).toHaveValue('Bistro');
    await page.clock.runFor(1000);
    await expect(page).toHaveURL(/\/transactions\?search=Bistro$/);
    await expect(rows.first()).toContainText('Example Bistro');
  });

  test('an open account is there after Settings, and Escape returns to the Settings button, also after a reload', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    await accounts.account('Everyday account').click();
    await expect(accounts.panel).toBeVisible();
    await sidebar(page).settings.click();
    await settingsDialog(page).section('Login and security').click();
    await expect(settingsDialog(page).title('Login and security')).toBeVisible();
    await page.reload();
    await expect(settingsDialog(page).title('Login and security')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/accounts\?accountId=/);
    await expect(accounts.panel).toBeVisible();
    await expect(sidebar(page).settings).toBeFocused();
  });
});

test.describe('Settings screens', () => {
  test.beforeEach(async ({freshAccount: _account}) => {});

  test('Settings opened from Help is there again after Transactions, a reload and Back, and leaving it returns to Help', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const moves = await recordPageMoves(page);
    await page.goto('/help');
    await page.getByRole('link', {name: 'Open Login and security'}).first().click();
    const settings = settingsDialog(page);
    await expect(settings.title('Login and security')).toBeVisible();
    await expect(settings.close).toHaveText('Help');
    expect(await moves()).toEqual([IN]);
    await sidebar(page).link('Transactions').click();
    await expect(transactionList(page).title).toBeVisible();
    expect(await moves()).toEqual([]);
    await page.reload();
    await expect(transactionList(page).title).toBeVisible();

    await page.goBack();
    await expect(settings.title('Login and security')).toBeVisible();
    expect(await moves()).toEqual([]);
    await settings.close.click();
    await expect(page).toHaveURL(/\/help$/);
    await expect(page.getByRole('heading', {level: 1, name: 'Help'})).toBeVisible();
    expect(await moves()).toEqual([OUT]);
    await expect(settings.root).toHaveCount(0);
  });

  test('on desktop, a section opened afresh shows by itself, also with the form of another section in the address, a form opened there is one Back step, and Escape leaves for Home without a Back step', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/settings/login?form=new-tag');
    const settings = settingsDialog(page);
    await expect(settings.title('Login and security')).toBeVisible();
    await expect(settings.form('New tag')).toHaveCount(0);
    await expect(page).toHaveTitle('Settings · Wisp');
    await expect(settings.close).toHaveText('Home');
    await loginSettings(page).changePassword.click();
    await expect(settings.form('Change password')).toBeVisible();
    await page.goBack();
    await expect(settings.form('Change password')).toBeHidden();
    await expect(settings.title('Login and security')).toBeVisible();
    const entries = await page.evaluate(() => history.length);
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(HOME);
    await expect(settings.root).toHaveCount(0);
    expect(await page.evaluate(() => history.length)).toBe(entries);
  });

  test('on a phone, a section opened afresh leads back to the list and from there Home, without a Back step', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    const moves = await recordPageMoves(page);
    await page.goto('/settings/login');
    const settings = settingsDialog(page);
    await expect(settings.title('Login and security')).toBeVisible();
    const entries = await page.evaluate(() => history.length);
    await expect(settings.close).toHaveText('Settings');
    await settings.close.click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(settings.section('Login and security')).toBeFocused();
    await expect(settings.close).toHaveText('Home');
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(HOME);
    await expect(settings.root).toHaveCount(0);
    expect(await page.evaluate(() => history.length)).toBe(entries);
    expect(await moves()).toEqual([OUT]);
  });

  test('on a phone, a section opened from Help leads back to the list and then to Help, each from the left', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    const moves = await recordPageMoves(page);
    await page.goto('/help');
    await page.getByRole('link', {name: 'Open Login and security'}).first().click();
    const settings = settingsDialog(page);
    await expect(settings.title('Login and security')).toBeVisible();
    expect(await moves()).toEqual([IN]);
    await settings.close.click();
    await expect(settings.title('Settings')).toBeVisible();
    expect(await moves()).toEqual([OUT]);
    await settings.close.click();
    await expect(page.getByRole('heading', {level: 1, name: 'Help'})).toBeVisible();
    expect(await moves()).toEqual([OUT]);
  });

  test('on a phone, logged out, a section asks for login and opens after it, also after a wrong password', async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize(PHONE);
    await page.context().clearCookies();
    await page.goto('/settings/login');
    await expect(page).toHaveURL('/login');
    const login = loginForm(page);
    await login.submitWith(freshAccount.email, 'not-the-password-1');
    await expect(login.password).toHaveAttribute('aria-invalid', 'true');
    await login.submitWith(freshAccount.email, freshAccount.password);
    await expect(settingsDialog(page).title('Login and security')).toBeVisible();
    await expect(page).toHaveURL('/settings/login');
  });

  for (const {address, now, title, form} of [
    {
      address: '/settings/profile?form=change-email',
      now: '/settings/login?form=change-email',
      title: 'Login and security',
      form: 'Change email',
    },
    {
      address: '/settings/security?form=change-password',
      now: '/settings/login?form=change-password',
      title: 'Login and security',
      form: 'Change password',
    },
    {
      address: '/settings/profile?form=change-month-start',
      now: '/settings/preferences?form=change-month-start',
      title: 'Preferences',
      form: 'Month start',
    },
  ])
    test(`${address}, opened after the login ended, opens "${form}" after logging in again, and "${title}" alone for a tab without a login`, async ({
      page,
      browser,
      freshAccount,
    }) => {
      await page.goto('/settings/login');
      await expect(settingsDialog(page).title('Login and security')).toBeVisible();
      await page.context().clearCookies();
      await page.goto(address);
      await expect(page).toHaveURL(LOGIN_PAGE);
      await loginForm(page).submitWith(freshAccount.email, freshAccount.password);
      await expect(settingsDialog(page).form(form)).toBeVisible();
      await expect(page).toHaveURL(now);

      const other = await browser.newContext({storageState: {cookies: [], origins: []}});
      try {
        const tab = await other.newPage();
        await tab.goto(address);
        await expect(tab).toHaveURL(LOGIN_PAGE);
        await loginForm(tab).submitWith(freshAccount.email, freshAccount.password);
        await expect(settingsDialog(tab).title(title)).toBeVisible();
        await expect(tab).toHaveURL(now.replace(/\?.*/, ''));
      } finally {
        await other.close();
      }
    });

  test('on a computer, logged out, a section asks for login and opens after its second step, and closing it leads Home', async ({
    page,
    freshAccount,
  }) => {
    const secret = await turnOnThroughApi(page.request, freshAccount.password);
    await page.setViewportSize(DESKTOP);
    await page.context().clearCookies();
    await page.goto('/settings/login');
    await expect(page).toHaveURL('/login');
    const login = loginForm(page);
    await login.submitWith(freshAccount.email, freshAccount.password);
    await login.code.fill(authenticatorCode(secret, 1));
    await login.submit.click();
    await expect(settingsDialog(page).title('Login and security')).toBeVisible();
    await expect(page).toHaveURL('/settings/login');
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(HOME);
  });

  test('logged out, an unknown Settings address says so, and its way Home leads there after login, also when a section was asked for before', async ({
    page,
    freshAccount,
  }) => {
    await page.context().clearCookies();
    await page.goto('/settings/login');
    await expect(loginForm(page).email).toBeVisible();
    await page.goto('/settings/unknown');
    await expect(page.getByRole('heading', {name: "This page doesn't exist"})).toBeVisible();
    await page.getByRole('link', {name: 'Back to Home'}).click();
    await loginForm(page).submitWith(freshAccount.email, freshAccount.password);
    await home(page).arrived();
    await expect(page).toHaveURL('/');
  });

  for (const {width, height} of [PHONE, DESKTOP])
    test(`at ${width}px, each address Settings had before leads to the tab or form it named, and one Back leaves it`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height});
      const settings = settingsDialog(page);
      for (const {old, now, title} of OLD_ADDRESSES) {
        await page.goto('/help');
        await page.goto(`/settings/${old}`);
        await expect(page, old).toHaveURL(`/settings/${now}`);
        await expect(page.getByRole('heading', {name: title, exact: true}), old).toBeVisible();
        await page.goBack();
        await expect(page, old).toHaveURL('/help');
        await expect(settings.root).toHaveCount(0);
      }
    });

  test('on desktop, the list stands beside every section, marks the open one and leads to all of them in one Back step', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/help');
    await sidebar(page).settings.click();
    await expect(page).toHaveURL(/\/settings\/preferences$/);
    const settings = settingsDialog(page);
    await expect(settings.root.getByRole('heading', {level: 1})).toHaveText('Settings');
    await expect(settings.title('Settings')).toBeFocused();
    await expect(sidebar(page).settings).toHaveAttribute('aria-current', 'page');
    await expect(sidebar(page).current).toHaveCount(0);
    expect(await currentLabels(settings.list)).toEqual(['Preferences']);
    await expect(preferencesSettings(page).timeZone).toBeVisible();
    const entries = await page.evaluate(() => history.length);

    const titles: number[] = [];
    const row = await boxOf(settings.section('Login and security'));
    expect(row.height).toBeLessThan(44);
    for (const section of SECTIONS) {
      await pageScroller(page).evaluate((element) => (element.scrollTop = 400));
      await settings.section(section.label).click();
      await expect(page).toHaveURL(new RegExp(`/settings/${section.path}$`));
      const title = settings.root.getByRole('heading', {
        level: 2,
        name: section.label,
        exact: true,
      });
      await expect(title).toBeVisible();
      await expect(section.shows(page)).toBeVisible();
      await expect(settings.section(section.label)).toBeFocused();
      expect(await currentLabels(settings.list)).toEqual([section.label]);
      expect(await scrollTop(page)).toBe(0);
      titles.push((await boxOf(title)).y);
    }
    expect(
      layoutShifts(
        titles,
        titles.map(() => titles[0]),
      ),
    ).toEqual([]);
    expect(await page.evaluate(() => history.length)).toBe(entries);
  });

  test('on a phone, the list and each section are screens of their own without the dock', async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/');
    await sidebar(page).settings.click();
    const settings = settingsDialog(page);
    await expect(settings.title('Settings')).toBeVisible();
    await expect(page.getByRole('navigation', {name: 'Primary'})).toHaveCount(0);
    await expect(settings.list.getByRole('link')).toHaveText([
      ...SECTIONS.map(({label}) => label),
      'Help',
    ]);
    await expect(settings.root).not.toContainText(freshAccount.email);
    await expect(settings.list.getByRole('listitem').last()).toHaveText('Help');
    for (const link of await allOf(settings.list.getByRole('link')))
      expect((await boxOf(link)).height).toBeGreaterThanOrEqual(44);

    for (const section of SECTIONS) {
      await settings.section(section.label).click();
      await expect(settings.root.getByRole('heading', {level: 1})).toHaveText(section.label);
      await expect(section.shows(page)).toBeVisible();
      await expect(settings.list).toHaveCount(0);
      await settings.close.click();
      await expect(settings.section(section.label)).toBeFocused();
    }

    await settings.section('Help').click();
    await expect(page.getByRole('heading', {level: 1, name: 'Help'})).toBeVisible();
    await page.goBack();
    await expect(settings.title('Settings')).toBeVisible();
    await settings.close.click();
    await expect(page).toHaveURL(HOME);
    await expect(home(page).title).toBeVisible();
  });

  test.describe('by touch on a wide screen', () => {
    test.use({hasTouch: true, isMobile: true, viewport: DESKTOP});

    test('every place in the list is 44px high, and the open one is tinted, or edged in forced colours', async ({
      page,
      browserName,
    }) => {
      // WebKit: Playwright's build reports a fine pointer on a touch screen.
      test.skip(browserName === 'webkit');
      await page.goto('/settings/login');
      const {list, section} = settingsDialog(page);
      await expect(section('Login and security')).toBeVisible();
      for (const link of await allOf(list.getByRole('link')))
        expect((await boxOf(link)).height).toBeGreaterThanOrEqual(44);
      expect(await fillOf(section('Login and security'))).not.toBe(
        await fillOf(section('Preferences')),
      );
      await page.emulateMedia({forcedColors: 'active'});
      expect(await edgeOf(section('Login and security'))).not.toBe('0px');
      expect(await edgeOf(section('Preferences'))).toBe('0px');
    });
  });

  test('crossing 1000px keeps the section, and the list alone becomes Preferences beside it', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/settings');
    const settings = settingsDialog(page);
    await expect(settings.title('Settings')).toBeVisible();
    await page.setViewportSize(DESKTOP);
    await expect(page).toHaveURL(/\/settings\/preferences$/);
    await expect(settings.title('Preferences')).toBeVisible();
    await page.setViewportSize(PHONE);
    await expect(settings.list).toHaveCount(0);
    await expect(settings.title('Preferences')).toBeVisible();
  });

  test('moves the dock marker as soon as another page opens', async ({page}) => {
    await page.setViewportSize({width: 320, height: 700});
    await page.goto('/upcoming');
    const dock = sidebar(page).navigation;
    await expect.poll(() => currentLabels(dock)).toEqual(['Upcoming']);

    await slowReplies(page, /\/assets\/.+\.js$/, 750);
    await dock.getByRole('link', {name: 'Home'}).click();
    await expect(page).toHaveURL(HOME);
    expect(await currentLabels(dock)).toEqual(['Home']);
  });
});
