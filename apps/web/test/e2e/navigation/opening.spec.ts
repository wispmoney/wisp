import type {Locator, Page, Route} from '@playwright/test';
import type {ScopedRecurringSeriesLists} from '@wisp/contracts';

import {DUE_BILL_TODAY, dueBill} from '../../data/due-bill.data';
import {HOME_NOW, homeBankData} from '../../data/home-bank-data.data';
import {recurringLists} from '../../data/recurring.data';
import {
  API_URL,
  accountsPage,
  expect,
  home,
  logIn,
  loginForm,
  sidebar,
  test,
  transactionList,
} from '../../fixtures';
import {holdRequests, loseConnection, mockApi} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {demoStrip, startDemo} from '../../utils/demo';
import {boxOf, expectLoaded, setTextSize, storeTheme, useAndroidSerif} from '../../utils/layout';
import {
  MAIN_CODE,
  openBeforeCode,
  openingFrame,
  recordTops,
  saveAccountOnDevice,
  takesPlaceOf,
} from '../../utils/opening';
import {waitForSavedData} from '../../utils/saved-data';
import {calendarDay} from '../../utils/upcoming';

const SESSION = `${API_URL}/accounts/me`;
const TEXT_FONT = '**/geist-latin-wght-normal*';
const REPORTING_CURRENCY = `${API_URL}/reporting-currency`;

const DUE = '2026-11-20';

const title = (page: Page, name: string | RegExp) => page.getByRole('heading', {level: 1, name});
const tabs = (page: Page, name: string) => page.getByRole('tablist', {name});

const groupHeading = (page: Page) => page.locator('[data-group-heading]').first();
const bankLabel = (page: Page) => page.locator('[data-bank-label]').first();
const settingsRow = (page: Page) =>
  page.getByRole('navigation', {name: 'Settings sections'}).getByRole('link').first();
const tabPill = (page: Page) => page.getByRole('main').locator('[data-tab-pill]').first();
const chart = (page: Page) => page.locator('[data-chart-axis]').first();

type Parts = Record<string, Locator>;

const PAGES: {
  name: string;
  path: string;
  tab?: string;
  phoneTab?: string;
  loaded: (page: Page) => Locator;
  controls: (page: Page) => Parts;
  figures: (page: Page) => Parts;
  side?: (page: Page) => Parts;
}[] = [
  {
    name: 'Home',
    path: '/',
    tab: 'Home',
    loaded: (page) => home(page).flow('Income'),
    controls: (page) => ({
      nav: sidebar(page).navigation,
      previous: page.getByRole('button', {name: /^Previous /}),
    }),
    figures: (page) => ({
      'chart-axis': chart(page),
      days: home(page).dayByDay,
      stat: home(page).flow('Income'),
      section: home(page)
        .section(/^(By category|Latest transactions)$/)
        .first(),
    }),
  },
  {
    name: 'Transactions',
    path: '/transactions',
    tab: 'Transactions',
    loaded: (page) => transactionList(page).rows.first(),
    controls: (page) => ({
      nav: sidebar(page).navigation,
      title: title(page, 'Transactions'),
      field: page.locator('[data-field]').first(),
      filters: page.getByRole('button', {name: /^Filters/}),
    }),
    figures: (page) => ({'group-heading': groupHeading(page)}),
  },
  {
    name: 'Trends',
    path: '/trends',
    tab: 'Trends',
    loaded: (page) => page.getByRole('main').getByText(/^Spent so far, to /),
    controls: (page) => ({
      nav: sidebar(page).navigation,
      title: title(page, 'Trends'),
      tablist: tabs(page, 'Show'),
      'tab-pill': tabPill(page),
    }),
    figures: (page) => ({
      'chart-axis': chart(page),
      days: page.getByRole('button', {name: 'Day by day'}),
    }),
  },
  {
    name: 'Upcoming',
    path: '/upcoming',
    tab: 'Upcoming',
    loaded: (page) => page.getByRole('main').getByText('Example Phone').first(),
    controls: (page) => ({
      nav: sidebar(page).navigation,
      title: title(page, 'Upcoming'),
      tablist: tabs(page, 'Kind'),
      'tab-pill': tabPill(page),
    }),
    figures: (page) => ({
      calendar: page.locator('[role=group][aria-label="Payment days"]'),
      'group-heading': groupHeading(page),
    }),
  },
  {
    name: 'Accounts',
    path: '/accounts',
    tab: 'Accounts',
    phoneTab: 'Home',
    loaded: (page) => accountsPage(page).account('Example Savings'),
    controls: (page) => ({
      nav: sidebar(page).navigation,
      title: title(page, 'Accounts'),
      tablist: tabs(page, 'Balance range'),
      'tab-pill': tabPill(page),
    }),
    figures: (page) => ({
      'chart-axis': chart(page),
      days: page.getByRole('button', {name: 'Month by month'}),
      'bank-label': bankLabel(page),
      'bone-row': page.getByRole('main').getByRole('listitem').first(),
    }),
    side: (page) => ({mix: page.getByRole('region', {name: 'Where your money is'})}),
  },
  {
    name: 'Transactions with a search',
    path: '/transactions?search=example',
    tab: 'Transactions',
    loaded: (page) => transactionList(page).rows.first(),
    controls: (page) => ({nav: sidebar(page).navigation}),
    figures: () => ({}),
  },
  {
    name: 'Add data',
    path: '/add-data',
    loaded: (page) => title(page, 'Add data'),
    controls: (page) => ({title: title(page, 'Add data')}),
    figures: () => ({}),
  },
  ...['/settings', '/settings/data'].map((path) => ({
    name: path,
    path,
    loaded: (page: Page) => title(page, /^(Settings|Your data)$/),
    controls: (page: Page) => ({
      title: title(page, /^(Settings|Your data)$/),
      back: page.getByRole('button', {name: /^(Home|Settings)$/}),
      ...(path === '/settings' && {'first-row': settingsRow(page)}),
    }),
    figures: () => ({}),
  })),
];

const markedTabs = ({tab, phoneTab = tab}: (typeof PAGES)[number], width: number) =>
  [width >= 1000 ? tab : phoneTab].flatMap((name) => (name ? [new RegExp(name)] : []));

const sideOf = ({side}: (typeof PAGES)[number], width: number, page: Page) =>
  width >= 1000 ? side?.(page) : {};

const SIZES = [
  {name: 'a small phone', width: 320, height: 640},
  {name: 'a phone', width: 390, height: 844},
  {name: 'a tablet', width: 820, height: 1100},
  {name: 'a laptop', width: 1440, height: 900},
];
const VIEWS = SIZES.flatMap((size) => [
  {...size, textSize: '100%', theme: 'light' as const},
  {
    ...size,
    name: `${size.name} with larger text in the dark theme`,
    textSize: '150%',
    theme: 'dark' as const,
  },
]);

test.describe('before the app code runs', () => {
  test.use({serviceWorkers: 'block'});

  for (const {name, textSize, theme, ...viewport} of VIEWS)
    test(`each page draws its frame on ${name}, and the page takes the same places`, async ({
      page,
      bankData,
    }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(viewport);
      await setTextSize(page, textSize);
      await storeTheme(page, theme);
      await page.clock.setFixedTime(HOME_NOW);
      const history = homeBankData();
      const main = {...history.accounts[0], balance: '500.00'};
      const transactions = main.transactions!.filter((_, index) => index % 20 === 0);
      await bankData({
        ...history,
        accounts: [main, {...main, name: 'Example Savings', transactions}],
      });
      await saveAccountOnDevice(page);
      await expect(home(page).dayByDay).toBeVisible();
      await expectLoaded(page.getByRole('main'));
      const bill = dueBill(1, 'Example Phone', DUE);
      await mockApi<ScopedRecurringSeriesLists>(
        page,
        '**/recurring-series?**',
        recurringLists([{...bill, thisMonth: bill.nextMonth}], [], DUE.slice(0, 7)),
      );
      await page.goto('/upcoming');
      await expect(calendarDay(page, DUE)).toBeEnabled();
      await page.goto('/trends');
      await expectLoaded(page.getByRole('main'));
      for (const opened of PAGES)
        await test.step(opened.name, async () => {
          const {path, loaded, controls, figures} = opened;
          const answer = await holdRequests(page, REPORTING_CURRENCY);
          const release = await openBeforeCode(page, path);
          try {
            await expect(page.getByRole('navigation')).toHaveCount(0);
            await page.keyboard.press('Tab');
            expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

            const {frame, part} = openingFrame(page);
            const real = {
              ...controls(page),
              ...figures(page),
              ...sideOf(opened, viewport.width, page),
            };
            const drawn = Object.fromEntries(Object.keys(real).map((one) => [one, part(one)]));
            const expectSamePlaces = await takesPlaceOf(drawn, real);
            const marked = markedTabs(opened, viewport.width);
            await expect(part('nav').locator('[aria-current=page]')).toHaveText(marked);
            release();
            await expect(frame).toHaveCount(0);
            await expect(sidebar(page).current).toHaveText(marked);
            await expectSamePlaces(Object.keys(controls(page)));
            answer();
            await expect(loaded(page)).toBeVisible();
            await expectLoaded(page.getByRole('main'));
            await expectSamePlaces();
          } finally {
            release();
            answer();
          }
          await page.unroute(MAIN_CODE);
          await page.unroute(REPORTING_CURRENCY);
        });
    });

  for (const {width, height} of [SIZES[1], SIZES[3]])
    test(`at ${width}px, the frame of Upcoming has as many grey payments as the page has while it loads`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height});
      await bankData({accounts: [{balance: '100.00'}]});
      await saveAccountOnDevice(page);
      const answer = await holdRequests(page, '**/recurring-series?**');
      const release = await openBeforeCode(page, '/upcoming');
      const {frame} = openingFrame(page);
      const greyRows = (area: Locator) =>
        area.locator('[data-bone-row]').filter({visible: true}).count();
      try {
        const drawn = await greyRows(frame);
        release();
        await expect(frame).toHaveCount(0);
        await expect(
          page.getByRole('status', {name: 'Loading your bills and income'}),
        ).toBeVisible();
        expect(await greyRows(page.getByRole('main'))).toBe(drawn);
      } finally {
        release();
        answer();
      }
    });

  test('a look at a past quarter on Trends, with a taller comparison, leaves the next opening as it was', async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.clock.setFixedTime(HOME_NOW);
    await setTextSize(page, '130%');
    const history = homeBankData();
    await bankData({...history, accounts: [{...history.accounts[0], alias: 'Current account'}]});
    const dayByDay = page.getByRole('button', {name: 'Day by day'});
    for (const address of ['/trends', '/trends?interval=quarter&period=2026-07-01']) {
      await page.goto(address);
      await expect(page.getByRole('main').getByRole('region', {name: /^Spent in/})).toBeVisible();
      await expectLoaded(page.getByRole('main'));
    }
    const release = await openBeforeCode(page, '/trends');
    try {
      const {frame, part} = openingFrame(page);
      const expectSamePlaces = await takesPlaceOf({days: part('days')}, {days: dayByDay});
      release();
      await expect(frame).toHaveCount(0);
      await expect(dayByDay).toBeVisible();
      await expectLoaded(page.getByRole('main'));
      await expectSamePlaces();
    } finally {
      release();
    }
  });

  test('without sizes kept from an earlier visit, Home’s frame draws Spending and Total balance with one account, and Home takes their places', async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.clock.setFixedTime(HOME_NOW);
    await bankData(homeBankData());
    await saveAccountOnDevice(page);
    await expect(home(page).dayByDay).toBeVisible();
    await expectLoaded(page.getByRole('main'));
    const {frame} = openingFrame(page);
    const rows = frame.locator('[data-page] [data-bone-row]').filter({visible: true});
    const kept = await openBeforeCode(page, '/');
    try {
      expect(await rows.count()).toBeGreaterThan(1);
    } finally {
      kept();
    }
    await expect(frame).toHaveCount(0);
    await page.unroute(MAIN_CODE);
    await page.addInitScript(() => localStorage.removeItem('wisp-known-sizes'));
    const release = await openBeforeCode(page, '/');
    try {
      await expect(rows).toHaveCount(1);
      const expectSamePlaces = await takesPlaceOf(
        {previous: openingFrame(page).part('previous'), days: openingFrame(page).part('days')},
        {previous: home(page).previousPeriod, days: home(page).dayByDay},
      );
      release();
      await expect(frame).toHaveCount(0);
      await expectSamePlaces();
    } finally {
      release();
    }
  });

  test.describe('during first setup', () => {
    test.use({inSetup: true});

    test("a reload of Add data draws setup's own title and ribbon until setup is done", async ({
      page,
      freshAccount: _account,
    }) => {
      await saveAccountOnDevice(page);
      const heading = title(page, 'Your accounts in one place');
      const {frame, part} = openingFrame(page);
      const reload = async (shown: Locator) => {
        const release = await openBeforeCode(page, '/add-data');
        try {
          const expectSamePlaces = await takesPlaceOf({title: part('title')}, {title: shown});
          release();
          await expect(frame).toHaveCount(0);
          await expectSamePlaces();
        } finally {
          release();
        }
        await page.unroute(MAIN_CODE);
      };
      for (const {width, height} of SIZES) {
        await page.setViewportSize({width, height});
        await reload(heading);
      }
      await page.getByRole('button', {name: 'Skip for now'}).click();
      await expect(page).toHaveURL('/');
      await reload(title(page, 'Add data'));
    });
  });

  test('on a phone, the frames of Settings, Add data and Import are on the screen before the app code comes', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize(SIZES[1]);
    await saveAccountOnDevice(page);
    for (const path of ['/settings', '/add-data', '/import']) {
      const release = await holdRequests(page, MAIN_CODE);
      try {
        await page.goto(path, {waitUntil: 'commit'});
        const painted = () => page.evaluate(() => performance.getEntriesByType('paint').length);
        await expect.poll(painted, path).toBeGreaterThan(0);
        await expect(openingFrame(page).frame).toBeVisible();
      } finally {
        release();
      }
      await expect(openingFrame(page).frame).toHaveCount(0);
      await page.unroute(MAIN_CODE);
    }
  });

  for (const {width, height} of [SIZES[1], SIZES[3]])
    test(`at ${width}px, once a session has ended the frame is the same with and without a late payment, and gives way to the login page`, async ({
      page,
      freshAccount,
      bankData,
    }) => {
      await page.setViewportSize({width, height});
      await page.clock.setFixedTime(`${DUE_BILL_TODAY}T10:00:00Z`);
      await bankData({accounts: [{balance: '100.00'}]});
      const frames: string[] = [];
      for (const dates of [['2026-10-20'], ['2026-09-28', '2026-10-20', '2026-10-13']]) {
        await logIn(page.request, freshAccount);
        await mockApi<ScopedRecurringSeriesLists>(
          page,
          '**/recurring-series?**',
          recurringLists(dates.map((date, index) => dueBill(index, 'Example Phone', date))),
        );
        await page.goto('/upcoming');
        await expect(calendarDay(page, dates[dates.length - 1])).toBeEnabled();
        await page.goto('about:blank');
        await page.context().clearCookies();
        const answer = await holdRequests(page, SESSION, {serverFirst: true});
        const release = await openBeforeCode(page, '/upcoming');
        const {frame, part} = openingFrame(page);
        try {
          await expect(part('calendar')).toBeVisible();
          frames.push(await frame.evaluate((element) => element.outerHTML));
        } finally {
          release();
          answer();
        }
        await expect(loginForm(page).submit).toBeVisible();
        await expect(frame).toHaveCount(0);
        await expect(page.getByRole('navigation')).toHaveCount(0);
        await page.unroute(MAIN_CODE);
        await page.unroute(SESSION);
      }
      expect(frames[1]).toBe(frames[0]);
    });

  for (const {name, textSize, theme, ...viewport} of VIEWS)
    test(`a visitor sees a frame of the page they get on ${name}`, async ({page}) => {
      const titleFonts: string[] = [];
      page.on('request', (request) => {
        if (/newsreader-latin/.test(request.url())) titleFonts.push(request.url());
      });
      await page.setViewportSize(viewport);
      await setTextSize(page, textSize);
      await storeTheme(page, theme);
      const heading = page.getByRole('heading', {level: 1});
      const field = page.locator('[data-field]').first();
      for (const [path, parts] of Object.entries<Record<string, Locator>>({
        '/transactions': {title: heading, field},
        '/signup': {title: heading, field},
        '/reset-password': {title: heading},
        '/demo': {title: heading},
        '/help': {title: heading},
      }))
        await test.step(path, async () => {
          titleFonts.length = 0;
          const release = await openBeforeCode(page, path);
          const {frame, part} = openingFrame(page);
          try {
            await expect(part('nav')).toHaveCount(0);
            expect(titleFonts.length > 0).toBe(path !== '/transactions');
            const drawn = Object.fromEntries(Object.keys(parts).map((one) => [one, part(one)]));
            const expectSamePlaces = await takesPlaceOf(drawn, parts);
            release();
            await expect(frame).toHaveCount(0);
            await expectSamePlaces();
          } finally {
            release();
          }
          await page.unroute(MAIN_CODE);
        });
    });

  for (const {path, width, textSize, below, arrive} of [
    {path: '/trends', width: 390, textSize: '130%', below: 'tablist', arrive: saveAccountOnDevice},
    {
      path: '/signup',
      width: 390,
      textSize: '150%',
      below: 'field',
      arrive: (page: Page) => page.context().clearCookies(),
    },
  ])
    test(`a title font that comes late, after Android's own serif, moves nothing below the title of ${path}`, async ({
      page,
      freshAccount: _account,
    }) => {
      await page.setViewportSize({width, height: 800});
      await setTextSize(page, textSize);
      await useAndroidSerif(page);
      await arrive(page);
      const font = await holdRequests(page, '**/newsreader-latin-opsz-normal*');
      const code = await holdRequests(page, MAIN_CODE);
      const part = openingFrame(page).part(below);
      try {
        await page.goto(path, {waitUntil: 'commit'});
        await expect(part).toBeVisible();
        await expect
          .poll(() => page.evaluate(() => document.fonts.check('1em "Geist Variable"')))
          .toBe(true);
        await nextFrames(page);
        const tops = await recordTops(part);
        await expect.poll(() => font.held.length).toBeGreaterThan(0);
        font();
        await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe('loaded');
        await nextFrames(page);
        expect(await tops()).toHaveLength(1);
      } finally {
        font();
        code();
      }
    });

  for (const {path, width, textSize} of [
    {path: '/accounts', width: 390, textSize: '100%'},
    {path: '/trends', width: 320, textSize: '150%'},
  ])
    test(`the filled place in the frame of ${path} stays behind the chosen tab when the text font comes late`, async ({
      page,
      freshAccount: _account,
    }) => {
      await page.setViewportSize({width, height: 844});
      await setTextSize(page, textSize);
      await loseConnection(page, TEXT_FONT);
      await saveAccountOnDevice(page);
      await page.unroute(TEXT_FONT);
      const font = await holdRequests(page, TEXT_FONT);
      const code = await holdRequests(page, MAIN_CODE);
      const {frame, part} = openingFrame(page);
      const chosen = frame.locator('[role=tab][data-active]').filter({visible: true});
      const places = async () => {
        const [filled, tab] = await Promise.all([part('tab-pill'), chosen].map(boxOf));
        return {beside: Math.abs(filled.x - tab.x), wider: Math.abs(filled.width - tab.width), tab};
      };
      try {
        await page.goto(path, {waitUntil: 'commit'});
        await expect(part('tab-pill')).toBeVisible();
        await expect.poll(() => font.held.length).toBeGreaterThan(0);
        const {tab: early} = await places();
        font();
        await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe('loaded');
        await nextFrames(page);
        const {beside, wider, tab} = await places();
        expect(tab, 'the font changes the tab').not.toEqual(early);
        expect(beside).toBeLessThanOrEqual(1);
        expect(wider).toBeLessThanOrEqual(1);
      } finally {
        font();
        code();
      }
    });

  for (const [how, answer] of [
    ['fails to load', (route: Route) => route.abort()],
    [
      'breaks',
      (route: Route) =>
        route.fulfill({contentType: 'text/javascript', body: 'throw new Error("Broken");'}),
    ],
  ] as const)
    test(`the frame goes when the app code ${how}`, async ({page, freshAccount: _account}) => {
      await saveAccountOnDevice(page);
      const finish = await holdRequests(page, MAIN_CODE, {then: answer});
      await page.goto('/', {waitUntil: 'commit'});
      const {frame} = openingFrame(page);
      try {
        await expect(frame).toBeVisible();
      } finally {
        finish();
      }
      await expect(frame).toHaveCount(0);
    });

  for (const width of [390, 1440])
    test(`at ${width}px, the frames of Accounts and Add data keep the place of the demo's strip`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 844});
      await startDemo(page);
      await expectLoaded(page.getByRole('main'));
      await waitForSavedData(page);
      for (const [path, name] of [
        ['/accounts', 'Accounts'],
        ['/add-data', 'Add data'],
      ]) {
        const release = await openBeforeCode(page, path);
        try {
          const strip = openingFrame(page).frame.locator('[data-demo-strip]');
          expect(await boxOf(strip)).toMatchObject({x: 0, y: 0, width});
          const {height} = await boxOf(strip);
          const drawn = await boxOf(openingFrame(page).part('title'));
          release();
          await expect(title(page, name)).toBeVisible();
          expect((await boxOf(title(page, name))).y).toBeCloseTo(drawn.y, 0);
          expect(await boxOf(demoStrip(page))).toMatchObject({x: 0, y: 0, width, height});
        } finally {
          release();
        }
        await page.unroute(MAIN_CODE);
      }
    });

  test('a frame that breaks while it is laid out goes, and the page opens', async ({
    page,
    freshAccount: _account,
  }) => {
    await saveAccountOnDevice(page);
    await page.addInitScript(() => {
      Element.prototype.replaceChildren = () => {
        throw new Error('Broken');
      };
    });
    const release = await holdRequests(page, MAIN_CODE);
    try {
      await page.goto('/upcoming', {waitUntil: 'commit'});
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
      await expect(page.locator('#root')).toBeAttached();
      await expect(openingFrame(page).frame).toHaveCount(0);
    } finally {
      release();
    }
    await expect(title(page, 'Upcoming')).toBeVisible();
  });
});
