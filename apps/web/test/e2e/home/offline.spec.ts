import type {BrowserContext, Page, Route} from '@playwright/test';
import type {
  BankConnectionAspsp,
  BankLogo,
  BankTransactionsResponse,
  ScopedPeriodSpending,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {
  HOME_NOW,
  homeBankData,
  lateSavingsHome,
  paid,
  standingOutHome,
  toCategorize,
} from '../../data/home-bank-data.data';
import {
  API_URL,
  accountsPage,
  expect,
  home,
  loginForm,
  settingsDialog,
  sidebar,
  test,
  toDo,
  transactionList,
} from '../../fixtures';
import {fulfillJson, holdRequests, mockApi, worstCaseReply} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {skipClock} from '../../utils/clock';
import {
  allOf,
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  layoutShifts,
  setTextSize,
} from '../../utils/layout';
import {openingFrame, saveAccountOnDevice} from '../../utils/opening';
import {placedOn, recordPlaces} from '../../utils/placed';
import {waitForOfflineShell} from '../../utils/saved-data';
import {categoryRows, spentFigure} from '../../utils/trends';
import {LOGIN_PAGE} from '../../utils/url';

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;

const CACHE_KEY = 'wisp-offline-cache';
const PADDING = {padding: 'x'.repeat(700_000)};
const EXAMPLE_BANK_LOGO = `/bank-connections/aspsps/logos/NL/${Buffer.from('Example Bank').toString('base64url')}`;
type SavedCache = {
  timestamp: number;
  clientState: {queries: {queryKey: unknown[]; state: {dataUpdatedAt: number; data: unknown}}[]};
};
const readCache = (page: Page) =>
  page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? 'null') as SavedCache | null,
    CACHE_KEY,
  );

const offlineStatus = (page: Page) => page.getByRole('status').filter({hasText: /^Offline/});
const reviewBadge = (page: Page, count: number) =>
  page.getByRole('link', {name: `Transactions, ${count} uncategorized`}).first();
const shopping = (page: Page) => categoryRows(page).filter({hasText: 'Shopping'});
const phoneHeader = (page: Page) => page.getByTestId('app-phone-header');
const LOGO_URL = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#2563eb"/></svg>',
)}`;
const bankLogo = (page: Page) => page.getByRole('main').locator(`img[src="${LOGO_URL}"]`).first();

const savedPeriod = (queryKey: readonly unknown[]) =>
  /"period":"(\d{4}-\d{2})/.exec(JSON.stringify(queryKey))?.[1];

const withPurchases = () => {
  const data = homeBankData();
  data.accounts[0].transactions!.push(
    paid('2026-07-14', '-900.00', 'Example Furniture', 'SHOPPING'),
    paid('2026-08-14', '-1100.00', 'Example Laptop', 'SHOPPING'),
    paid('2026-09-14', '-1300.00', 'Example Sofa', 'SHOPPING'),
  );
  return data;
};

async function mockBankLogos(page: Page) {
  await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', [
    {name: 'Example Bank', country: 'NL', logoUrl: LOGO_URL},
    {name: 'Other Bank', country: 'FI', logoUrl: LOGO_URL},
  ]);
  await mockApi<BankLogo>(page, `**${EXAMPLE_BANK_LOGO}`, {url: LOGO_URL});
}

async function openSavedHome(page: Page) {
  await page.goto('/trends?period=2026-09-01');
  await expect(shopping(page)).toContainText('€1,');
  await page
    .getByRole('navigation', {name: 'Primary'})
    .getByRole('link', {name: 'Home', exact: true})
    .click();
  await expect(reviewBadge(page, 3)).toBeVisible();
  await waitForOfflineShell(page);
  await page.clock.runFor(1100);
  await expect.poll(() => readCache(page)).not.toBe(null);
}

test.describe('saved Home', () => {
  test.use({timezoneId: 'Europe/Amsterdam'});

  async function openSavedHomeOffline(page: Page, context: BrowserContext, bankData: BankData) {
    await bankData(withPurchases());
    await page.clock.install({time: HOME_NOW});
    await openSavedHome(page);
    await expect
      .poll(async () => {
        await page.clock.runFor(1100);
        return (await readCache(page))?.clientState.queries.some(
          ({queryKey}) =>
            queryKey[1] === 'scoped-period-spending' && savedPeriod(queryKey) === '2026-09',
        );
      })
      .toBe(true);
    await context.setOffline(true);
  }

  test('saves the bank logos Home showed and the latest transactions, and reopens Home offline with when it was saved', async ({
    page,
    context,
    bankData,
  }) => {
    await bankData(withPurchases());
    await page.clock.install({time: HOME_NOW});
    await mockBankLogos(page);
    await openSavedHome(page);
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts', exact: true})
      .click();
    await expect(bankLogo(page)).toBeVisible();
    await page.goBack();
    await expect(home(page).figure).toHaveText('€1,200.00');
    const savedQueries = async () => {
      await page.clock.runFor(1100);
      return (await readCache(page))?.clientState.queries ?? [];
    };
    await expect
      .poll(
        async () =>
          (await savedQueries()).find((query) => query.queryKey[0] === 'connected-bank-logos')
            ?.state.data,
      )
      .toEqual({
        'NL:example bank': {
          logo: {metadataUrl: EXAMPLE_BANK_LOGO},
        },
      });
    await expect
      .poll(async () => (await savedQueries()).some((query) => query.queryKey[0] === 'bank-logo'))
      .toBe(true);
    expect(JSON.stringify(await savedQueries())).not.toContain('Other Bank');
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts', exact: true})
      .click();
    await skipClock(page, '02:00:00');
    await reviewBadge(page, 3).click();
    await expect(page).toHaveURL(/\/transactions/);
    await expect
      .poll(async () =>
        (await savedQueries()).some(
          (query) =>
            query.queryKey[0] === 'bank-transactions' &&
            query.state.dataUpdatedAt >= HOME_NOW.getTime() + 2 * 60 * 60_000,
        ),
      )
      .toBe(true);
    await context.setOffline(true);
    await page.goto('/');
    await expect(offlineStatus(page)).toContainText('updated 13:00');
    await expect(home(page).figure).toHaveText('€1,200.00');
    await expect(reviewBadge(page, 3)).toBeVisible();
  });

  test('offline, Trends steps between the saved months', async ({page, context, bankData}) => {
    await openSavedHomeOffline(page, context, bankData);
    await page.goto('/trends?period=2026-09-01');
    await expect(shopping(page)).toContainText('€1,');
    await page.getByRole('button', {name: 'Previous month'}).click();
    await expect(page).toHaveURL('/trends?period=2026-08-01');
    await expect(spentFigure(page, 'August 2026')).toBeVisible();
    await expect(spentFigure(page, 'August 2026')).not.toContainText('€', {useInnerText: true});
    await expect(page.getByText('Example Sofa')).toHaveCount(0);
    await page.getByRole('button', {name: 'Next month'}).click();
    await expect(spentFigure(page, 'September 2026')).toContainText('€3,305');
    await expect(shopping(page)).toContainText('€1,');
  });

  for (const {width, at, text, page: name, path, reasonBelow} of [
    {width: 250, at: atUsualText, text: 'usual', page: 'Home', path: '/', reasonBelow: true},
    {width: 320, at: atLargeText, text: '150%', page: 'Home', path: '/', reasonBelow: true},
    {width: 390, at: atUsualText, text: 'usual', page: 'Home', path: '/', reasonBelow: false},
    {
      width: 320,
      at: atLargeText,
      text: '150%',
      page: 'a category',
      path: '/trends/categories/HOUSING_AND_UTILITIES',
      reasonBelow: true,
    },
  ])
    test(`offline at ${width}px with ${text} text, a line above the header of ${name} says the day and time its data was saved and what is off, whole, and ${reasonBelow ? 'only the reason takes a second line' : 'the header stays as it was'}`, async ({
      page,
      context,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 844});
      await page.clock.setFixedTime(HOME_NOW);
      await bankData(withPurchases());
      await page.goto(path);
      const header = phoneHeader(page);
      await expect(header.getByRole('link').first()).toBeVisible();
      await expectLoaded(page);
      const check = async () => {
        const inHeader = async () => {
          const controls = await allOf(header.getByRole('link').or(header.getByRole('button')));
          return Promise.all([header, ...controls].map(boxOf));
        };
        const before = await inHeader();
        await page.clock.setFixedTime(new Date(HOME_NOW.getTime() + 2 * 86_400_000));
        await context.setOffline(true);
        const status = offlineStatus(page).filter({visible: true});
        await expect(status).toHaveText(
          /^Offline\s· updated \d+\s[A-Z][a-z]{2},\s\d\d:\d\d\s· Can't save changes$/,
        );
        const [time, reason] = await Promise.all(
          [/^updated /, "Can't save changes"].map((part) => boxOf(status.getByText(part).last())),
        );
        expect(time.y).toBe(0);
        expect(reason.y > time.y).toBe(reasonBelow);
        const after = await inHeader();
        const down = after[0].y - before[0].y;
        expect(down > 0).toBe(reasonBelow);
        expect(down).toBeLessThanOrEqual(reason.height);
        expect(
          layoutShifts(
            before,
            after.map((box) => ({...box, y: box.y - down})),
          ),
        ).toEqual([]);
        const line = await boxOf(status);
        expect(line.y + line.height).toBeLessThanOrEqual(after[0].y);
        expect(line.x).toBeGreaterThanOrEqual(0);
        expect(line.x + line.width).toBeLessThanOrEqual(width);
        expect(await status.evaluate((line) => line.scrollWidth <= line.clientWidth)).toBe(true);
      };
      await at(page, check);
    });

  test('offline, Accounts shows the saved bank logo, and reconnecting refreshes the review count', async ({
    page,
    context,
    bankData,
  }) => {
    await bankData(withPurchases());
    await page.clock.install({time: HOME_NOW});
    await mockBankLogos(page);
    await openSavedHome(page);
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts', exact: true})
      .click();
    await expect(bankLogo(page)).toBeVisible();
    await page.goBack();
    await expect(home(page).figure).toHaveText('€1,200.00');
    await expect
      .poll(async () => {
        await page.clock.runFor(1100);
        return (await readCache(page))?.clientState.queries.some(
          (query) => query.queryKey[0] === 'bank-logo',
        );
      })
      .toBe(true);
    await context.setOffline(true);
    await page.goto('/');
    await expect(home(page).figure).toHaveText('€1,200.00');

    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts', exact: true})
      .click();
    await expect(bankLogo(page)).toBeVisible();
    await page.goBack();
    await expect(home(page).figure).toHaveText('€1,200.00');

    await bankData({
      accounts: [{transactions: [toCategorize('2026-11-04', '-6.00', 'Example Kiosk')]}],
    });
    await context.setOffline(false);
    await page.clock.resume();
    await expect(offlineStatus(page)).not.toBeVisible({timeout: 15000});
    await expect(reviewBadge(page, 4)).toBeVisible();
  });

  test('shares the recent-data budget with transaction views on every page', async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30000);
    await bankData(withPurchases());
    await page.clock.install({time: HOME_NOW});
    await mockBankLogos(page);
    for (const url of [
      `${API_URL}/bank-transactions?**`,
      '**/bank-transactions/period-spending?**',
    ])
      await worstCaseReply(page, url, async (route) => {
        const response = await route.fetch();
        const body = (await response.json()) as BankTransactionsResponse | ScopedPeriodSpending;
        await fulfillJson<BankTransactionsResponse | ScopedPeriodSpending>(
          route,
          {...body, ...PADDING},
          response,
        );
      });
    await page.goto('/trends?period=2026-07-01');
    await expect(shopping(page)).toContainText('€');
    for (const month of ['2026-08', '2026-09']) {
      await page.getByRole('button', {name: 'Next month'}).click();
      await expect(page).toHaveURL(`/trends?period=${month}-01`);
      await expect(shopping(page)).toContainText('€1,');
      await page.clock.runFor(1100);
    }
    const savedMonths = async () =>
      (await readCache(page))?.clientState.queries
        .filter((query) => query.queryKey[1] === 'scoped-period-spending')
        .map(({queryKey}) => savedPeriod(queryKey))
        .sort();
    await expect.poll(savedMonths).toEqual(['2026-07', '2026-08', '2026-09']);
    await page
      .getByRole('link', {name: /^Transactions/})
      .first()
      .click();
    await expect(transactionList(page).rows.first()).toBeVisible();
    await page.clock.runFor(1100);
    await expect.poll(savedMonths).toEqual(['2026-08', '2026-09']);
    await page.getByRole('link', {name: 'Accounts', exact: true}).first().click();
    await expect(accountsPage(page).bank('Example Bank')).toBeVisible();
    await page.clock.runFor(1100);
    await expect.poll(savedMonths).toEqual(['2026-09']);
    const queries = (await readCache(page))!.clientState.queries;
    expect(queries.some((query) => query.queryKey[0] === 'currentAccount')).toBe(true);
    expect(
      queries.some(
        (query) =>
          query.queryKey[0] === 'bank-dashboard' && query.queryKey[1] !== 'scoped-period-spending',
      ),
    ).toBe(true);
  });
});

test.describe('notes about missing bank data', () => {
  test.use({timezoneId: 'Europe/Amsterdam'});

  test('opened offline the next morning, Home keeps the room of the notes until the figures come', async ({
    page,
    context,
    bankData,
  }) => {
    test.setTimeout(30_000);
    for (const bank of lateSavingsHome()) await bankData(bank);
    await page.setViewportSize({width: 390, height: 900});
    await setTextSize(page, '150%');
    await page.clock.install({time: HOME_NOW});
    await page.goto('/');
    await expect(home(page).heldBack).toBeVisible();
    await expectLoaded(page.getByRole('main'));
    await waitForOfflineShell(page);
    await expect
      .poll(async () => JSON.stringify((await readCache(page))?.clientState.queries))
      .toContain('"coverage"');
    await page.clock.setSystemTime(new Date('2026-11-06T08:00:00.000Z'));
    await recordPlaces(page);
    await context.setOffline(true);
    await page.goto('/');
    await expect(home(page).spending).toContainText("You're offline");
    const release = await holdRequests(page, '**/bank-transactions/spending-pace?**');
    const income = home(page).spending.getByText('Income', {exact: true}).filter({visible: true});
    try {
      await context.setOffline(false);
      await expect(income).toBeVisible();
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
    } finally {
      release();
    }
    await expect(home(page).figure).toBeVisible();
    const placed = await placedOn(page);
    expect(placed.find(({what}) => what === 'Spending: span Income')!.places).toHaveLength(1);
  });
});

async function appSaving(page: Page) {
  await page.addInitScript(() => {
    const {serviceWorker} = navigator;
    const register = serviceWorker.register.bind(serviceWorker);
    serviceWorker.register = (...request) => {
      document.documentElement.dataset.savesApp = '';
      return register(...request);
    };
  });
  return page.locator('html[data-saves-app]');
}

test('a signed-out visitor gets the login form without waiting for a font', async ({page}) => {
  const release = await holdRequests(page, '**/*.woff2');
  try {
    await page.goto('/', {waitUntil: 'commit'});
    await expect.poll(() => release.held.length).toBeGreaterThan(1);
    await expect(loginForm(page).email).toBeVisible();
  } finally {
    release();
  }
});

test('a signed-out visit loads the serif its title is drawn in, not the figures, and saves the app after the login form has loaded', async ({
  page,
}) => {
  await page.clock.install({time: HOME_NOW});
  const savesApp = await appSaving(page);
  const serif: string[] = [];
  page.on('request', (request) => {
    const cut = /newsreader-[a-z]+/.exec(request.url());
    if (cut) serif.push(cut[0]);
  });
  const release = await holdRequests(page, '**/assets/login-*.js');
  try {
    await page.goto('/');
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    await page.clock.runFor(10_000);
    await expect(savesApp, 'the login form is still loading').toHaveCount(0);
  } finally {
    release();
  }
  await expect(loginForm(page).email).toBeVisible();
  expect(serif).toEqual(['newsreader-latin']);
  await page.clock.runFor(10_000);
  await expect(savesApp).toHaveCount(1);
});

test('a first visit checks the session once, loads only the figures of the serif before Home shows and the rest once, after the first figure, saves the app after Home has loaded, and then opens offline', async ({
  page,
  context,
  bankData,
}) => {
  await bankData(homeBankData());
  await page.clock.install({time: HOME_NOW});
  const opened: string[] = [];
  page.on('request', (request) => opened.push(new URL(request.url()).pathname));
  const requested = (path: RegExp) => opened.filter((pathname) => path.test(pathname)).length;
  const savesApp = await appSaving(page);
  const release = await holdRequests(page, '**/bank-transactions/stands-out?**');

  const showHome = await holdRequests(page, '**/assets/routes-*.js');

  try {
    await page.goto('/');
    for (const font of [/geist-latin-wght/, /newsreader-figures/])
      await expect.poll(() => requested(font), `${font} starts before Home shows`).toBe(1);
    expect(requested(/newsreader-latin/), 'the whole serif waits for Home').toBe(0);
    showHome();
    await expect(home(page).figure).toHaveText('€1,200.00');
    await page.clock.runFor(10_000);
    await expect(savesApp, 'Home is still loading').toHaveCount(0);
  } finally {
    showHome();
    release();
  }
  await expect(savesApp).toHaveCount(1);
  await waitForOfflineShell(page);
  expect(requested(/\/accounts\/me$/)).toBe(1);
  expect(requested(/newsreader-figures/)).toBe(1);
  expect(requested(/newsreader-latin-opsz/)).toBe(1);
  expect(requested(/newsreader-(?!figures|latin-opsz)/)).toBe(0);

  await context.setOffline(true);
  await page.goto('/trends');
  await expect(sidebar(page).navigation).toBeVisible();
});

test('when the connection drops while Home first loads, each section that has not loaded says so, and back online the one tried again keeps saying so until it loads', async ({
  page,
  context,
  bankData,
}) => {
  await bankData(homeBankData());
  await page.clock.setFixedTime(HOME_NOW);
  let answer = (route: Route) => route.abort();
  const releases = await Promise.all(
    ['**/bank-transactions/stands-out?**', '**/recurring-series?**', '**/bank-transactions?**'].map(
      (url) => holdRequests(page, url, {then: (route) => answer(route)}),
    ),
  );
  try {
    await page.goto('/');
    await expect(home(page).figure).toHaveText('€1,200.00');
    await expect.poll(() => releases.filter(({held}) => held.length > 0).length).toBe(3);
    await context.setOffline(true);
  } finally {
    releases.forEach((release) => release());
  }
  for (const name of ['Stands out this month', 'Upcoming', 'Latest transactions'])
    await expect(home(page).section(name)).toContainText("You're offline");

  const latest = home(page).section('Latest transactions');
  const standsOut = home(page).section('Stands out this month');
  const again = latest.getByRole('button', {name: /^Try(ing)? again/});
  await again.press('Enter');
  await expect(again).toHaveAccessibleName('Trying again…');
  answer = (route) => route.fallback();
  const reads = [
    await holdRequests(page, '**/bank-transactions?**'),
    await holdRequests(page, '**/bank-transactions/stands-out?**'),
  ];
  try {
    await context.setOffline(false);
    await expect.poll(() => reads.every(({held}) => held.length > 0)).toBe(true);
    await expect(standsOut).not.toContainText("You're offline");
    await expect(latest.getByRole('alert')).toContainText("You're offline");
    await expect(again).toHaveAccessibleName('Trying again…');
    await expect(again).toBeFocused();
  } finally {
    reads.forEach((release) => release());
  }
  await expect(latest.getByRole('listitem').first()).toBeVisible();
  await expect(latest.getByRole('link').first()).toBeFocused();
});

for (const {section, first, later} of [
  {
    section: 'Stands out this month',
    first: '**/bank-transactions/stands-out?**',
    later: ['**/reporting-currency'],
  },
  {
    section: 'Spending',
    first: '**/bank-transactions/spending-pace?**',
    later: ['**/reporting-currency'],
  },
  {
    section: 'Total balance',
    first: '**/bank-connections',
    later: ['**/reporting-currency'],
  },
])
  test(`${section}, tried again offline, keeps its message and focus until everything it needs is back`, async ({
    page,
    context,
    bankData,
  }) => {
    await bankData(standingOutHome());
    await page.clock.setFixedTime(HOME_NOW);
    let answer = (route: Route) => route.abort();
    const dropped = await Promise.all(
      [first, ...later].map((url) =>
        holdRequests(page, url, {method: 'GET', then: (route) => answer(route)}),
      ),
    );
    try {
      await page.goto('/');
      await expect.poll(() => dropped[0].held.length).toBeGreaterThan(0);
      await context.setOffline(true);
    } finally {
      dropped.forEach((release) => release());
    }
    const part = home(page).section(section);
    const again = part.getByRole('button', {name: /^Try(ing)? again/});
    await expect(part.getByRole('alert').first()).toContainText("You're offline");
    await again.first().press('Enter');
    answer = (route) => route.fallback();
    const held = await Promise.all(later.map((url) => holdRequests(page, url, {method: 'GET'})));
    try {
      const firstAnswer = page.waitForResponse(first);
      await context.setOffline(false);
      await (await firstAnswer).finished();
      await expect.poll(() => held.some((one) => one.held.length > 0)).toBe(true);
      await nextFrames(page);
      await expect(part.getByRole('alert')).toContainText("You're offline");
      await expect(again).toHaveAccessibleName('Trying again…');
      await expect(again).toBeFocused();
    } finally {
      held.forEach((release) => release());
    }
    await expect(again).toHaveCount(0);
    await expect(part.locator(':focus')).toBeVisible();
  });

test('logout removes saved Home data and prevents an offline reload from reopening it', async ({
  page,
  context,
  bankData,
}) => {
  await bankData(withPurchases());
  await page.clock.install({time: HOME_NOW});
  await mockBankLogos(page);
  await openSavedHome(page);
  await expect(sidebar(page).navigation).toBeVisible();
  const rowCounts = (): Promise<unknown[]> =>
    page.evaluate(() =>
      Object.values(
        JSON.parse(localStorage.getItem('wisp-known-sizes') ?? '{}') as Record<string, unknown>,
      ),
    );
  await expect.poll(async () => (await rowCounts()).length).toBeGreaterThan(0);
  expect(
    (await rowCounts()).every((count) => Number.isFinite(count)),
    'row counts and heights',
  ).toBe(true);
  await expect
    .poll(async () =>
      (await readCache(page))?.clientState.queries.some(
        (query) => query.queryKey[0] === 'bank-dashboard',
      ),
    )
    .toBe(true);
  await settingsDialog(page).logOut();
  await expect(page).toHaveURL(LOGIN_PAGE);
  await page.clock.runFor(1100);
  expect(await readCache(page)).toBe(null);
  expect(await rowCounts()).toEqual([]);
  await context.setOffline(true);
  await page.goto('/trends?period=2026-09-01');
  await expect(page.getByRole('heading', {name: "Can't reach Wisp"})).toBeVisible();
  await expect(spentFigure(page, 'September 2026')).toHaveCount(0);
});

test('the saved app draws the frame offline', async ({page, context, freshAccount: _account}) => {
  await saveAccountOnDevice(page);
  await waitForOfflineShell(page);
  await page.addInitScript(() => {
    new MutationObserver((_changes, watch) => {
      if (!document.querySelector('#opening [data-part=nav]')) return;
      watch.disconnect();
      document.documentElement.dataset.sawFrame = '';
    }).observe(document, {childList: true, subtree: true});
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('html[data-saw-frame]')).toBeAttached();
  await expect(sidebar(page).navigation).toBeVisible();
  await expect(openingFrame(page).frame).toHaveCount(0);
});

test('To do opened offline before its closed tasks were ever read says so, and fills in once the device is back online', async ({
  page,
  context,
  bankData,
}) => {
  test.setTimeout(30_000);
  await bankData(homeBankData());
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/accounts');
  await expectLoaded(page);
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await page.getByRole('link', {name: 'Home', exact: true}).click();
  const {rows, open, panel} = toDo(page);
  await open();
  await expect(panel).toContainText("You're offline");
  await expect(panel.getByRole('button', {name: 'Try again'})).toBeVisible();
  await context.setOffline(false);
  await expect(rows).toHaveText([/^3\suncategorized/]);
});
