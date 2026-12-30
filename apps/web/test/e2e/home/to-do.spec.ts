import type {Page} from '@playwright/test';
import type {BankConnectionAuthorizationResponse, TestBankDataRequest} from '@wisp/contracts';

import {
  HOME_NOW,
  homeBankData,
  toCategorize,
  waitingToCategorize,
} from '../../data/home-bank-data.data';
import {API_URL, expect, sidebar, test, toDo} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {
  bankProvider,
  errorReply,
  fulfillJson,
  holdRequests,
  rateLimited,
} from '../../utils/api-mocks';
import {codeSettled} from '../../utils/bank-refresh';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  layoutShifts,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';
import {countAfterToasts, toasts} from '../../utils/toasts';

const PANEL_CODE = '**/assets/to-do-panel-*.js';

const SYNCED = '2026-11-05T11:00:00.000Z';
const endsIn = (days: number) =>
  new Date(HOME_NOW.getTime() + days * 24 * 60 * 60 * 1000).toISOString();

const ENDED: TestBankDataRequest = {
  bankName: 'Example Bank',
  syncedAt: SYNCED,
  syncStatus: 'EXPIRED',
  consentValidUntil: endsIn(3),
  accounts: [
    {
      balance: '100.00',
      transactions: [
        toCategorize('2026-11-02', '-12.00', 'Example Kiosk'),
        toCategorize('2026-11-03', '-8.00', 'Example Bakery'),
        toCategorize('2026-11-04', '-5.00', 'Example Stall'),
      ],
    },
  ],
};
const ENDS_IN_3_DAYS: TestBankDataRequest = {
  bankName: 'Sample Bank',
  syncedAt: SYNCED,
  consentValidUntil: endsIn(3),
  accounts: [{balance: '100.00'}],
};
const ENDS_TODAY: TestBankDataRequest = {
  bankName: 'Example Evening Bank',
  syncedAt: SYNCED,
  consentValidUntil: '2026-11-05T19:00:00.000Z',
  accounts: [{balance: '100.00'}],
};
const FAILING: TestBankDataRequest = {
  bankName: 'Example Quiet Bank',
  syncedAt: '2026-11-03T11:00:00.000Z',
  syncStatus: 'FAILED',
  accounts: [{balance: '100.00'}],
};
const ENDS_IN_10_DAYS: TestBankDataRequest = {
  bankName: 'Example Later Bank',
  syncedAt: SYNCED,
  consentValidUntil: endsIn(10),
  accounts: [{balance: '100.00'}],
};

test.use({timezoneId: 'Europe/Amsterdam'});

test.beforeEach(async ({page}) => {
  await page.clock.setFixedTime(HOME_NOW);
});

test('To do lists what is broken or ends soon before the rest, its button says how much and marks what is urgent, and Reconnect goes to the bank', async ({
  page,
  bankData,
}) => {
  for (const bank of [ENDS_TODAY, FAILING, ENDED, ENDS_IN_10_DAYS, ENDS_IN_3_DAYS])
    await bankData(bank);
  const bank = 'https://bank.example.com/authorize';
  await bankProvider(page, bank, (route) =>
    route.fulfill({contentType: 'text/html', body: '<h1>Example Bank</h1>'}),
  );
  const started: unknown[] = [];
  await bankProvider(page, '**/bank-connections/authorize', (route) => {
    started.push(route.request().postDataJSON());
    return fulfillJson<BankConnectionAuthorizationResponse>(route, {authorizationUrl: bank}, 201);
  });
  const release = await holdRequests(page, '**/bank-connections/authorize');
  await page.goto('/upcoming');
  const {button, dot, rows, open, panel} = toDo(page);
  await expect(button).toHaveAccessibleName('To do, 5 open, 4 urgent');
  await expect(dot).toBeVisible();
  await open();
  await expect(rows).toHaveText([
    'Reconnect Example BankIts access has endedReconnect',
    'Reconnect Example Evening BankIts access ends todayReconnect',
    'Reconnect Sample BankIts access ends in 3 daysReconnect',
    "Example Quiet Bank doesn't syncNo updates since 3\u00a0Nov. Wisp keeps trying.Show",
    '3 uncategorized transactionsChoose their categoriesCategorize',
  ]);
  await expect(panel.getByRole('button', {name: /^Close task: /})).toHaveCount(5);
  await expectAccessible(page);

  const reconnect = rows.first().locator('[data-variant="text"]');
  await animationsSettled(panel);
  const before = await boxOf(rows.last());
  try {
    await reconnect.click();
    await expect(reconnect).toHaveAccessibleName('Starting…');
    await expect(reconnect).toBeFocused();
    expect(layoutShifts(before, await boxOf(rows.last()))).toEqual([]);
  } finally {
    release();
  }
  await expect(page).toHaveURL(bank);
  expect(started).toEqual([{aspspName: 'Example Bank', aspspCountry: 'NL'}]);
});

test('suggestions leave the button without a dot, Categorize closes the panel and opens the list, and Back returns to the button', async ({
  page,
  bankData,
}) => {
  await bankData(homeBankData());
  await page.goto('/');
  const {button, dot, rows, open, panel} = toDo(page);
  await expect(button).toHaveAccessibleName('To do, 1 open');
  await expect(dot).toHaveCount(0);
  await expectLoaded(page);
  await open();
  await rows.getByRole('link', {name: 'Categorize'}).click();
  await expect(page).toHaveURL(/\/transactions\?uncategorized=true$/);
  await expect(panel).toBeHidden();
  await page.goBack();
  await expect(button).toBeFocused();
});

test('closed tasks move focus to the next row, stay closed on another device, and the last one leaves "Nothing to do"', async ({
  page,
  browser,
  bankData,
}) => {
  await bankData(ENDED);
  await bankData(FAILING);
  await page.goto('/');
  const {button, dot, rows, open, panel} = toDo(page);
  await expect(button).toHaveAccessibleName('To do, 3 open, 2 urgent');
  await expect(dot).toHaveCSS('background-color', await themeColour(page, 'negative'));
  await expect(button.locator('svg')).toHaveClass(/\blucide-square-check\b/);
  const place = await boxOf(button);
  await open();
  const closeOf = (title: string) =>
    panel.getByRole('button', {name: `Close task: ${title}`, exact: true});
  for (const [row, colour] of [
    [/^Reconnect Example Bank/, 'negative'],
    [/^Example Quiet Bank/, 'attention'],
  ] as const)
    await expect(rows.filter({hasText: row}).locator('svg').first()).toHaveCSS(
      'color',
      await themeColour(page, colour),
    );
  await closeOf('Reconnect Example Bank').press('Enter');
  await expect(rows).toHaveCount(2);
  await expect(dot).toHaveCSS('background-color', await themeColour(page, 'attention'));
  await expect(closeOf("Example Quiet Bank doesn't sync")).toBeFocused();
  await closeOf('3 uncategorized transactions').press('Enter');
  await expect(rows).toHaveText([/^Example Quiet Bank/]);
  await expect(closeOf("Example Quiet Bank doesn't sync")).toBeFocused();

  const second = await browser.newContext({
    storageState: await page.context().storageState(),
    timezoneId: 'Europe/Amsterdam',
  });
  try {
    const other = await second.newPage();
    await other.clock.setFixedTime(HOME_NOW);
    await other.goto('/');
    await expect(toDo(other).button).toHaveAccessibleName('To do, 1 open, 1 urgent');
    await toDo(other).open();
    await expect(toDo(other).rows).toHaveText([/^Example Quiet Bank/]);
  } finally {
    await second.close();
  }

  const saved = page.waitForResponse(
    (response) => response.url() === `${API_URL}/closed-tasks` && response.status() === 200,
  );
  await closeOf("Example Quiet Bank doesn't sync").press('Enter');
  await expect(panel.getByRole('heading', {name: 'Nothing to do'})).toBeVisible();
  await expect(panel).toContainText(
    'Banks to reconnect, statements to import and transactions to categorize show up here.',
  );
  await expect(panel.locator(':focus')).toBeVisible();
  await saved;
  await page.reload();
  await expect(button).toHaveAccessibleName('To do');
  await expectLoaded(page);
  expect(layoutShifts(place, await boxOf(button))).toEqual([]);
});

test('a double click on an X closes one task, and the next task under the pointer stays', async ({
  page,
  bankData,
}) => {
  await bankData(ENDED);
  await bankData(FAILING);
  await page.goto('/');
  const {rows, open, panel} = toDo(page);
  await open();
  await animationsSettled(panel);
  await rows.first().locator('[data-task-close]').dblclick({delay: 60});
  await expect(rows).toHaveText([/^Example Quiet Bank/, /^3\suncategorized/]);
  await rows.first().locator('[data-task-close]').press('Enter');
  await expect(rows).toHaveText([/^3\suncategorized/]);
});

test('a task that fails to close comes back with the focus, and says so once', async ({
  page,
  bankData,
}) => {
  await bankData(homeBankData());
  await page.goto('/');
  const {rows, open, panel} = toDo(page);
  await open();
  const close = panel.getByRole('button', {name: /^Close task: /});
  await errorReply(page, `${API_URL}/closed-tasks`, {method: 'PUT', times: 1});
  const release = await holdRequests(page, `${API_URL}/closed-tasks`, {method: 'PUT'});
  const failure = page.getByText("Couldn't close the task. Try again.");
  try {
    await close.press('Enter');
    await expect(panel).toContainText('Nothing to do');
    await expect(panel.locator(':focus')).toBeVisible();
  } finally {
    release();
  }
  await expect(failure).toBeVisible();
  expect(await countAfterToasts(page, failure)).toBe(1);
  await expect(rows).toHaveText([/^3\suncategorized/]);
  await expect(close).toBeFocused();
});

test('when the closed tasks fail to load, the button names only what is urgent, the panel says so, and Try again fills it in', async ({
  page,
  bankData,
}) => {
  await bankData(homeBankData());
  await bankData({...ENDED, bankName: 'Example Closed Bank', accounts: [{balance: '100.00'}]});
  let failing = true;
  await rateLimited(page, `${API_URL}/closed-tasks`, {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: () => failing,
  });
  const release = await holdRequests(page, '**/bank-transactions/review-counts');
  const {button, rows, open, panel} = toDo(page);
  try {
    await page.goto('/');
    await expect(button).toHaveAccessibleName('To do, 1 urgent');
  } finally {
    release();
  }
  await open();
  await expect(panel).toContainText("Couldn't load what to do");
  await page.keyboard.press('Escape');
  await expect(button).toHaveAccessibleName('To do, 1 urgent');
  await open();
  failing = false;
  await panel.getByRole('button', {name: 'Try again'}).press('Enter');
  await expect(rows).toHaveText([/^Reconnect Example Closed Bank/, /^3\suncategorized/]);
  await expect(panel.locator(':focus')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button).toHaveAccessibleName('To do, 2 open, 1 urgent');
});

test.describe('while the code of the panel is still loading', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block'});

  test('a press on To do opens the panel once it can show its tasks, and a second press takes it back', async ({
    page,
    bankData,
  }) => {
    await bankData(homeBankData());
    const release = await holdRequests(page, PANEL_CODE);
    await page.goto('/');
    const {button, rows, panel} = toDo(page);
    await expect(button).toHaveAccessibleName('To do, 1 open');
    try {
      await button.click();
      await expect.poll(() => release.held.length).toBe(1);
      await expect(button).toHaveAttribute('aria-expanded', 'false');
      await button.click();
      await button.click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    } finally {
      release();
    }
    await expect(rows).toHaveText([/^3\suncategorized/]);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(button).toBeFocused();
  });

  for (const {what, act} of [
    {what: 'a press on Search', act: (page: Page) => sidebar(page).search.click()},
    {what: 'Escape', act: (page: Page) => page.keyboard.press('Escape')},
    {what: 'another page', act: (page: Page) => sidebar(page).link('Trends').click()},
  ])
    test(`${what} takes back a press on To do that is still waiting`, async ({page, bankData}) => {
      await bankData(homeBankData());
      const release = await holdRequests(page, PANEL_CODE);
      await page.goto('/');
      // Safari: a clicked button gets no focus.
      await page.evaluate(() =>
        document.addEventListener('mousedown', (event) => event.preventDefault()),
      );
      const {button, panel} = toDo(page);
      try {
        await button.click();
        await expect.poll(() => release.held.length).toBe(1);
        await act(page);
      } finally {
        release();
      }
      await codeSettled(page, release.held[0].url());
      await expect(panel).toHaveCount(0);
    });

  test('when the code of the panel fails to load, a press says so, but not one that was taken back', async ({
    page,
    bankData,
  }) => {
    await bankData(homeBankData());
    const release = await holdRequests(page, PANEL_CODE, {
      then: (route) => route.fulfill({status: 404, body: ''}),
    });
    await page.goto('/');
    const {button} = toDo(page);
    try {
      await button.click();
      await expect.poll(() => release.held.length).toBe(1);
      await button.click();
    } finally {
      release();
    }
    await codeSettled(page, release.held[0].url());
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await button.click();
    await expect(toasts(page)).toContainText("Couldn't open To do");
    await expect(button).toHaveAttribute('aria-expanded', 'false');
  });
});

test('To do says how many transactions wait to be categorized and from which day, and opens them', async ({
  page,
  bankData,
}) => {
  await bankData(ENDS_IN_10_DAYS);
  for (const part of waitingToCategorize()) await bankData(part);
  await page.goto('/');
  const {rows, open} = toDo(page);
  await open();
  await expect(rows).toHaveText([
    '1,240 transactions will be categorized from 3 DecYou can choose their categories yourself nowShow',
  ]);
  await rows.getByRole('link', {name: 'Show'}).click();
  await expect(page).toHaveURL(/\/transactions\?waiting=true/);
});

const MANY = [
  {...ENDED, bankName: 'Example Cooperative Savings and Loan Association of the Netherlands'},
  ENDS_IN_3_DAYS,
  ENDS_TODAY,
  {...FAILING, bankName: 'Example Cooperative Savings and Loan Association of Luxembourg'},
];

for (const width of [320, 390, 1000, 1440])
  test(`at ${width}px, To do stands beside Settings, and long bank names fit its panel, also at 150% text`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    for (const bank of MANY) await bankData(bank);
    await page.goto('/');
    const {button, icon, dot, rows, open, panel} = toDo(page);
    await expect(button).toHaveAccessibleName('To do, 5 open, 4 urgent');
    await expectLoaded(page);
    const settings = await boxOf(sidebar(page).settings.filter({visible: true}));
    const place = await boxOf(button);
    expect(place.y + place.height / 2).toBeCloseTo(settings.y + settings.height / 2, 0);
    expect(settings.x).toBeGreaterThanOrEqual(place.x + place.width);
    const dotOnIcon = async () => {
      const [drawn, mark] = [await boxOf(icon), await boxOf(dot)];
      return {right: mark.x - drawn.x, down: mark.y - drawn.y, icon: drawn.width, dot: mark.width};
    };
    const usual = await dotOnIcon();
    await open();
    const fits = async () => {
      await animationsSettled(panel);
      await expectNoHorizontalOverflow(page);
      const box = await boxOf(panel);
      for (const row of await rows.all()) {
        const {x, width: wide} = await boxOf(row);
        expect(x).toBeGreaterThanOrEqual(box.x);
        expect(x + wide).toBeLessThanOrEqual(box.x + box.width);
      }
    };
    await fits();
    await atLargeText(page, async () => {
      await fits();
      expect(layoutShifts(usual, await dotOnIcon())).toEqual([]);
    });
  });
