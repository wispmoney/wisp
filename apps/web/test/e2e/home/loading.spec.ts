import type {Page} from '@playwright/test';

import {
  HOME_ACCOUNT_ID,
  HOME_REVIEW_COUNTS,
  PAYEE_LOGO,
  homeRecurring,
  homeStandsOut,
  mockPayeeLogo,
  mockSyntheticHome,
} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockJson} from '../../utils/api-mocks';
import {expectLoaded} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';

test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

/** Chromium: the only engine that reports layout shifts. */
type Shift = {
  value: number;
  time: number;
  sources: {node: string; region: string | null; from: number[]; to: number[]}[];
};

declare global {
  interface Window {
    __shifts: Shift[];
  }
}

async function recordShifts(page: Page) {
  await page.addInitScript(() => {
    window.__shifts = [];
    const describe = (node: Node | null) => {
      if (!(node instanceof Element)) return node?.nodeName ?? 'unknown';
      const label = node.getAttribute('aria-label');
      const classes = (node.getAttribute('class') ?? '').slice(0, 60);
      return `${node.tagName.toLowerCase()}${label ? `[${label}]` : ''}${classes ? `.${classes}` : ''}`;
    };
    const rect = (r: DOMRectReadOnly) => [r.x, r.y, r.width, r.height].map(Math.round);
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as {
        value: number;
        startTime: number;
        hadRecentInput: boolean;
        sources: {node: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly}[];
      }[]) {
        if (entry.hadRecentInput) continue;
        window.__shifts.push({
          value: entry.value,
          time: Math.round(entry.startTime),
          sources: entry.sources.map((source) => ({
            node: describe(source.node),
            region:
              source.node instanceof Element
                ? (source.node.closest('[role="region"]')?.getAttribute('aria-label') ?? null)
                : null,
            from: rect(source.previousRect),
            to: rect(source.currentRect),
          })),
        });
      }
    }).observe({type: 'layout-shift', buffered: true});
  });
}

const STAGGER: [string, number][] = [
  ['**/bank-connections', 150],
  ['**/bank-transactions/spending-pace?**', 400],
  ['**/bank-connections/coverage?**', 600],
  ['**/bank-transactions/balance-trend?**', 450],
  ['**/bank-transactions/cash-flow?**', 500],
  ['**/bank-transactions/breakdown?**', 800],
  ['**/bank-transactions/stands-out?**', 1250],
  ['**/recurring-series?**', 1100],
  ['**/bank-transactions/review-counts', 1400],
  ['**/bank-transactions?**', 1200],
  ['**/merchants/ranking?**', 1300],
  [`**${PAYEE_LOGO}/mask-v3`, 1700],
];

async function staggerHome(page: Page, held: Promise<void> = Promise.resolve()) {
  for (const [url, delay] of STAGGER)
    await page.route(url, async (route) => {
      await held;
      await new Promise((resolve) => setTimeout(resolve, delay));
      await route.fallback();
    });
}

async function mockLoadingHome(page: Page, reviewCounts = HOME_REVIEW_COUNTS) {
  await mockSyntheticHome(page, {reviewCounts});
  await mockPayeeLogo(page);
  await mockJson(page, '**/bank-transactions/stands-out?**', homeStandsOut());
  const recurring = homeRecurring();
  recurring.expenses.series = recurring.expenses.series.map((series) => ({
    ...series,
    merchantLogoUrl: PAYEE_LOGO,
  }));
  await page.route('**/recurring-series?**', (route) => fulfillJson(route, recurring));
}

async function settledShifts(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1000);
  const shifts = await page.evaluate(() => window.__shifts);
  await test.info().attach('layout-shifts', {
    body: JSON.stringify(shifts, null, 2),
    contentType: 'application/json',
  });
  const total = shifts.reduce((sum, shift) => sum + shift.value, 0);
  return {shifts, total};
}

for (const width of [1440, 390]) {
  test(`at ${width}px, a repeat visit to Home fills each section in without moving its heading`, async ({
    page,
    homePage,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Layout shift entries are a Chromium API');
    test.setTimeout(20_000);
    await page.setViewportSize({width, height: width > 500 ? 900 : 844});
    await recordShifts(page);
    await page.addInitScript(() => localStorage.removeItem('wisp-offline-cache'));
    await mockLoadingHome(page, {
      ...HOME_REVIEW_COUNTS,
      waiting: 1240,
      waitingUntil: '2026-12-03',
      waitingLast: '2026-12-28',
    });
    await page.goto('/');
    await expect(homePage.section('Coming up')).toContainText('Example Mobile');
    await expect(homePage.section('Needs you')).toContainText('1,240 transactions');
    await expectLoaded(page.getByRole('main'));

    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await staggerHome(page, held);
    await page.reload();
    const headings = () =>
      page
        .getByRole('main')
        .getByRole('heading')
        .evaluateAll((all) =>
          all.map((one) => [one.textContent, Math.round(one.getBoundingClientRect().top)]),
        );
    try {
      await expect(homePage.section('Latest transactions')).toBeVisible();
      await expect(homePage.spending).toBeVisible();
      await expect(homePage.spendingFigure).not.toContainText('€');
    } finally {
      release();
    }
    const loading = await headings();
    expect(loading.map(([name]) => name)).toEqual([
      'Home',
      'Spending',
      'Needs you',
      'Stands out this month',
      'Coming up',
      'Latest transactions',
      ...(width >= 1000 ? ['Total balance'] : []),
    ]);
    await expect(homePage.spendingFigure).toHaveText('€1,200.00');
    await expectLoaded(page.getByRole('main'));
    expect(await headings()).toEqual(loading);

    const {shifts, total} = await settledShifts(page);
    expect(total, JSON.stringify(shifts)).toBeLessThanOrEqual(0.005);
  });
}

test('Home shows each section as soon as its own data arrives', async ({page, homePage}) => {
  await mockLoadingHome(page);
  const held: (() => void)[] = [];
  for (const url of [
    '**/bank-transactions?**',
    '**/recurring-series?**',
    '**/bank-transactions/stands-out?**',
  ])
    await page.route(url, async (route) => {
      await new Promise<void>((resolve) => held.push(resolve));
      await route.fallback();
    });

  try {
    await page.goto('/');
    await expect(homePage.spendingFigure).toHaveText('€1,200.00');
    await expect(homePage.balance).toContainText('€24,300.00');
    for (const [name, loading] of [
      ['Stands out this month', 'Loading stands out this month'],
      ['Coming up', 'Loading coming up'],
      ['Latest transactions', 'Loading latest transactions'],
    ])
      await expect(homePage.section(name).locator('[aria-busy="true"]')).toContainText(loading);
    await expect.poll(() => held.length).toBe(3);
  } finally {
    held.forEach((release) => release());
  }

  await expect(homePage.section('Stands out this month')).toContainText('Example Gym');
  await expect(homePage.section('Coming up')).toContainText('Example Mobile');
  await expect(homePage.section('Latest transactions')).toContainText('Example Shop 1');
});

const SECTIONS = {
  Spending: '€1,200.00',
  'Total balance': '€24,300.00',
  'Needs you': '3 uncategorized',
  'Stands out this month': 'Example Mobile went up',
  'Coming up': 'Example Mobile',
  'Latest transactions': 'Example Shop 1',
} as const;

for (const {read, url, section, failed, loaded} of [
  {
    read: "the month's spending",
    url: '**/bank-transactions/spending-pace?**',
    section: 'Spending',
    failed: "Couldn't load this month's spending",
    loaded: '€1,200.00',
  },
  {
    read: 'the balance',
    url: '**/bank-connections',
    section: 'Total balance',
    failed: "Couldn't load your balance",
    loaded: '€24,300.00',
  },
  {
    read: 'what needs the owner',
    url: '**/bank-transactions/review-counts',
    section: 'Needs you',
    failed: "Couldn't load what needs you",
    loaded: '3 uncategorized',
  },
  {
    read: 'what stands out',
    url: '**/bank-transactions/stands-out?**',
    section: 'Stands out this month',
    failed: "Couldn't load what stands out",
    loaded: 'Example Mobile went up',
  },
  {
    read: 'what is coming up',
    url: '**/recurring-series?**',
    section: 'Coming up',
    failed: "Couldn't load what's coming up",
    loaded: 'Example Mobile',
  },
  {
    read: 'the latest transactions',
    url: '**/bank-transactions?**',
    section: 'Latest transactions',
    failed: "Couldn't load your latest transactions",
    loaded: 'Example Shop 1',
  },
])
  test(`when ${read} fails, the rest of Home stays and Try again fills it in`, async ({
    page,
    homePage,
  }) => {
    await mockLoadingHome(page);
    let failing = true;
    await page.route(url, (route) =>
      failing && route.request().resourceType() !== 'document'
        ? fulfillJson(route, {message: 'Too Many Requests'}, 429)
        : route.fallback(),
    );
    await page.goto('/');

    const failedSection = homePage.section(section);
    await expect(failedSection).toContainText(failed);
    expect(await countAfterToasts(page, page.getByText(failed))).toBe(1);
    for (const [name, text] of Object.entries(SECTIONS))
      if (name !== section) await expect(homePage.section(name)).toContainText(text);

    failing = false;
    await failedSection.getByRole('button', {name: 'Try again'}).click();
    await expect(failedSection).toContainText(loaded);
    await expect(failedSection).not.toContainText("Couldn't load");
  });

test('when Spending fails and another month is chosen, Spending loads that month instead of the failure', async ({
  page,
  homePage,
}) => {
  await mockLoadingHome(page);
  let release = () => {};
  const answer = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/bank-transactions/spending-pace?**', async (route) => {
    if (route.request().resourceType() === 'document') return route.fallback();
    if (!new URL(route.request().url()).searchParams.has('scope[period]'))
      return fulfillJson(route, {message: 'Too Many Requests'}, 429);
    await answer;
    return route.fallback();
  });
  await page.goto('/');

  const spending = homePage.section('Spending');
  await expect(spending).toContainText("Couldn't load this month's spending");
  try {
    await spending.getByTestId('month-button').click();
    await page.getByRole('menuitemradio').nth(1).click();
    await expect(page).toHaveURL(/period=/);
    await expect(spending).not.toContainText("Couldn't load");
  } finally {
    release();
  }
  await expect(spending.getByTestId('month-button')).toHaveAccessibleName('Month, 1 – 31 Oct');
  await expect(spending).toContainText('€2,000.00');
});

test('when Show all accounts leads to a Spending failure, focus moves to its Try again, Back returns it to Show all accounts, and a slow read leaves focus where the owner moved it', async ({
  page,
  homePage,
}) => {
  await mockLoadingHome(page);
  let answer = Promise.resolve();
  await page.route('**/bank-transactions/spending-pace?**', async (route) => {
    if (
      route.request().resourceType() === 'document' ||
      new URL(route.request().url()).searchParams.has('scope[bankAccountIds][]')
    )
      return route.fallback();
    await answer;
    return fulfillJson(route, {message: 'Too Many Requests'}, 429);
  });
  await page.goto(`/?accounts=${encodeURIComponent(JSON.stringify([HOME_ACCOUNT_ID]))}`);

  const spending = homePage.spending;
  const showAll = spending.getByRole('link', {name: 'Show all accounts'});
  await showAll.focus();
  await page.keyboard.press('Enter');
  await expect(spending).toContainText("Couldn't load this month's spending");
  await expect(spending.getByRole('button', {name: 'Try again'})).toBeFocused();

  await page.goBack();
  await expect(showAll).toBeFocused();
  await page.goForward();
  await expect(spending.getByRole('button', {name: 'Try again'})).toBeFocused();

  let release = () => {};
  answer = new Promise((resolve) => (release = resolve));
  await page.reload();
  const addData = page.getByRole('button', {name: 'Add data'}).filter({visible: true});
  try {
    await addData.focus();
  } finally {
    release();
  }
  await expect(spending).toContainText("Couldn't load this month's spending");
  await expect(addData).toBeFocused();
});

for (const {device, viewport} of [
  {device: 'phone', viewport: {width: 390, height: 844}},
  {device: 'desktop', viewport: {width: 1440, height: 900}},
])
  test(`on a ${device}, when the balance fails, Home says so with Try again, keeps Add data, Try again stays busy until the retry settles, and a successful retry fills in the balance and moves focus on`, async ({
    page,
    homePage,
  }) => {
    await page.setViewportSize(viewport);
    await mockLoadingHome(page);
    let failing = true;
    let answer = Promise.resolve();
    await page.route('**/bank-connections', async (route) => {
      if (!failing || route.request().resourceType() === 'document') return route.fallback();
      await answer;
      return fulfillJson(route, {message: 'Too Many Requests'}, 429);
    });
    await page.goto('/');

    const failed = page.getByRole('alert').filter({hasText: "Couldn't load your balance"});
    await expect(failed).toBeVisible();
    await expect(
      page.getByRole('button', {name: 'Add data'}).filter({visible: true}),
    ).toBeVisible();
    const tryAgain = failed.getByRole('button', {name: /^Try(ing)? again/});
    let release = () => {};
    answer = new Promise((resolve) => (release = resolve));
    await tryAgain.focus();
    await page.keyboard.press('Enter');
    try {
      await expect(failed.getByRole('button', {name: 'Trying again…'})).toBeVisible();
    } finally {
      release();
    }
    await expect(failed.getByRole('button', {name: 'Try again'})).toBeFocused();

    failing = false;
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('balance').filter({visible: true})).toContainText('€24,300');
    await expect(failed).toHaveCount(0);
    await expect(
      device === 'desktop'
        ? homePage.section('Total balance').getByRole('link', {name: /^Total balance/})
        : homePage.spending.getByRole('button', {name: /^Month/}),
    ).toBeFocused();
  });
