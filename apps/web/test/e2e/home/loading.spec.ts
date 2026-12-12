import type {Page} from '@playwright/test';

import {
  EMPLOYER_LOGO,
  HOME_REVIEW_COUNTS,
  homeHistory,
  homeRecurring,
  homeStandsOut,
  mockSourceLogo,
  mockSyntheticHome,
} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockJson} from '../../utils/api-mocks';
import {expectLoaded} from '../../utils/layout';

// Every response is synthetic: these checks never read or mutate a shared API stack.
test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

/** Layout shifts as the browser reports them, with the elements that moved. Chromium only. */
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

/** When each of Home's answers arrives after it is asked for, in the order a real load tends to finish. */
const STAGGER: [string, number][] = [
  ['**/bank-connections', 150],
  ['**/bank-transactions/spending-pace?**', 400],
  ['**/bank-connections/coverage?**', 600],
  ['**/bank-transactions/balance-trend?**', 450],
  ['**/bank-transactions/cash-flow?**', 500],
  ['**/bank-transactions/breakdown?**', 800],
  ['**/bank-transactions/stands-out?**', 1250],
  ['**/recurring-series/summary?**', 1100],
  ['**/recurring-series?**', 1100],
  ['**/bank-transactions/review-counts', 1400],
  ['**/bank-transactions?**', 1200],
  ['**/merchants/ranking?**', 1300],
  ['**/bank-transactions/summary?**', 1350],
  [`**${EMPLOYER_LOGO}/mask-v3`, 1700],
];

async function staggerHome(page: Page, held: Promise<void> = Promise.resolve()) {
  for (const [url, delay] of STAGGER)
    await page.route(url, async (route) => {
      await held;
      await new Promise((resolve) => setTimeout(resolve, delay));
      await route.fallback();
    });
}

/** A Home with logos on the income source and the next payment, so their images load last. */
async function mockLoadingHome(page: Page, reviewCounts = HOME_REVIEW_COUNTS) {
  await mockSyntheticHome(page, {history: homeHistory({sourceLogos: true}), reviewCounts});
  await mockSourceLogo(page);
  await mockJson(page, '**/bank-transactions/stands-out?**', homeStandsOut());
  const recurring = homeRecurring();
  recurring.summary.upcoming = recurring.summary.upcoming.map((payment) => ({
    ...payment,
    merchantLogoUrl: EMPLOYER_LOGO,
  }));
  await page.route('**/recurring-series/summary?**', (route) =>
    fulfillJson(route, recurring.summary),
  );
  recurring.lists.expenses.series = recurring.lists.expenses.series.map((series) => ({
    ...series,
    merchantLogoUrl: EMPLOYER_LOGO,
  }));
  await page.route('**/recurring-series?**', (route) => fulfillJson(route, recurring.lists));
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
    // The figures saved for offline use would fill Home at once; a visit after they expire loads everything again.
    await page.addInitScript(() => localStorage.removeItem('wisp-offline-cache'));
    // On a phone the waiting row takes more lines than the others.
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
      await expect(homePage.monthBand).toContainText('Spent in November');
      await expect(homePage.monthBand).not.toContainText('€');
    } finally {
      release();
    }
    const loading = await headings();
    expect(loading.map(([name]) => name)).toEqual([
      expect.stringContaining('Good'),
      'Needs you',
      'Stands out this month',
      'Coming up',
      'Latest transactions',
    ]);
    await expect(homePage.paceFigure).toHaveText('€1,200');
    await expectLoaded(page.getByRole('main'));
    expect(await headings()).toEqual(loading);

    const {shifts, total} = await settledShifts(page);
    expect(total, JSON.stringify(shifts)).toBeLessThanOrEqual(0.005);
  });

  test(`at ${width}px, a month opened from a link loads in place`, async ({
    page,
    homePage,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Layout shift entries are a Chromium API');
    await page.setViewportSize({width, height: width > 500 ? 900 : 844});
    await recordShifts(page);
    await mockLoadingHome(page);
    await staggerHome(page);

    await page.goto('/insights/months/2026-10');
    const dialog = homePage.monthPage('October 2026');
    await expect(dialog.getByRole('region', {name: 'The month'})).toContainText('€3,000');
    await expect(
      dialog.getByRole('region', {name: 'Transactions'}).getByRole('listitem'),
    ).not.toHaveCount(0);

    const {shifts, total} = await settledShifts(page);
    expect(total, JSON.stringify(shifts)).toBeLessThanOrEqual(0.02);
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
    await expect(homePage.paceFigure).toHaveText('€1,200');
    await expect(homePage.balanceFigure).toHaveText('€24,300');
    await expect(homePage.balance).toHaveAttribute('aria-busy', 'true');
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

  await expect(homePage.balanceNote).toHaveText('€15 due by 19 Nov');
  await expect(homePage.section('Stands out this month')).toContainText('Example Gym');
  await expect(homePage.section('Coming up')).toContainText('Example Mobile');
  await expect(homePage.section('Latest transactions')).toContainText('Example Shop 1');
});

test('the running month asks for its transactions once, up to today, while the rest of the month loads', async ({
  page,
  homePage,
}) => {
  await mockLoadingHome(page);
  const asked: string[] = [];
  await page.route('**/bank-transactions?**', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has('filter[date][from]'))
      asked.push(`${params.get('filter[date][from]')}..${params.get('filter[date][to]')}`);
    await route.fallback();
  });
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/bank-transactions/balance-trend?**', async (route) => {
    await held;
    await route.fallback();
  });

  try {
    await page.goto('/insights/months/2026-11');
    const dialog = homePage.monthPage('November 2026');
    const transactions = dialog.getByRole('region', {name: 'Transactions'});
    await expect(transactions.getByRole('listitem').first()).toBeVisible();
    await expect(dialog.getByRole('region', {name: 'The month'})).toHaveAttribute(
      'aria-busy',
      'true',
    );
  } finally {
    release();
  }
  await expect(
    homePage.monthPage('November 2026').getByRole('region', {name: 'The month'}),
  ).toContainText('Kept so far');
  await expect(
    homePage.monthPage('November 2026').getByRole('region', {name: 'The month'}),
  ).not.toHaveAttribute('aria-busy');
  expect(asked).toEqual(['2026-11-01..2026-11-05']);
});

const SECTIONS = {
  'This month': '€1,200',
  'Needs you': '3 uncategorized',
  'Stands out this month': 'Example Mobile went up',
  'Coming up': 'Example Mobile',
  'Latest transactions': 'Example Shop 1',
} as const;

for (const {read, url, section, failed, loaded} of [
  {
    read: "the month's spending",
    url: '**/bank-transactions/spending-pace?**',
    section: 'This month',
    failed: "Couldn't load this month's spending",
    loaded: '€1,200',
  },
  {
    read: 'the balance',
    url: '**/bank-connections',
    section: 'This month',
    failed: "Couldn't load your balance",
    loaded: '€24,300',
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
    for (const [name, text] of Object.entries(SECTIONS))
      if (name !== section) await expect(homePage.section(name)).toContainText(text);
    if (section === 'This month')
      await expect(failedSection).toContainText(loaded === '€1,200' ? '€24,300' : '€1,200');

    failing = false;
    await failedSection.getByRole('button', {name: 'Try again'}).click();
    await expect(failedSection).toContainText(loaded);
    await expect(failedSection).not.toContainText("Couldn't load");
  });
