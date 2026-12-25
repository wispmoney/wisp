import type {Page, Request} from '@playwright/test';
import type {BankConnectionAspsp} from '@wisp/contracts';

import {HOME_NOW, paid, standingOutHome, waitingToCategorize} from '../../data/home-bank-data.data';
import {WIDE_LOGO} from '../../data/home-history.data';
import {asksForAllAccounts} from '../../data/report-scope.data';
import {expect, home, onlyMainAccount, sidebar, test} from '../../fixtures';
import {
  type MockMatch,
  errorReply,
  holdRequests,
  mockApi,
  rateLimited,
  staggerHome,
} from '../../utils/api-mocks';
import {
  boxOf,
  expectLoaded,
  gapBetween,
  layoutShifts,
  setTextSize,
  visibleText,
} from '../../utils/layout';
import {placedOn, recordPlaces} from '../../utils/placed';
import {READ_TRIES, recordQueries} from '../../utils/requests';
import {countAfterToasts, setToastsPaused, toasts} from '../../utils/toasts';

test.use({timezoneId: 'Europe/Amsterdam'});

test.beforeEach(async ({page, bankData}) => {
  await bankData(standingOutHome());
  await page.clock.setFixedTime(HOME_NOW);
});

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
    const nodeName = (node: Node | null) => {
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
            node: nodeName(source.node),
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
  ['**/merchant-logos/**', 1700],
  ['**/bank-connections/aspsps', 1800],
];

async function settledShifts(page: Page, staggered: {pending: number}) {
  await expect.poll(() => staggered.pending, {timeout: 10_000}).toBe(0);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  const shifts = await page.evaluate(() => window.__shifts);
  await test.info().attach('layout-shifts', {
    body: JSON.stringify(shifts, null, 2),
    contentType: 'application/json',
  });
  const total = shifts.reduce((sum, shift) => sum + shift.value, 0);
  return {shifts, total};
}

for (const {width, text} of [
  {width: 1440, text: '100%'},
  {width: 390, text: '100%'},
  {width: 390, text: '150%'},
]) {
  test(`at ${width}px and ${text} text, a repeat visit to Home fills each section in without moving its heading`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    for (const part of waitingToCategorize()) await bankData(part);
    await bankData({
      statementFiles: true,
      accounts: [
        {
          name: 'Example Card',
          bankName: 'ING',
          balance: '0.00',
          transactions: ['2024-12-01', '2026-11-05'].map((date) => ({
            ...paid(date, '-1.00', 'Example Shop', 'SHOPPING'),
            leftOutOfTotals: true,
          })),
        },
      ],
    });
    await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', [
      {name: 'ING', country: 'NL', logoUrl: WIDE_LOGO},
    ]);
    await page.setViewportSize({width, height: width > 500 ? 900 : 844});
    await recordShifts(page);
    await setTextSize(page, text);
    await page.addInitScript(() => localStorage.removeItem('wisp-offline-cache'));
    await page.goto('/');
    await expect(home(page).section('Coming up')).toContainText('Example Mobile');
    await expect(home(page).section('Needs you')).toContainText('1,240 transactions');
    await expectLoaded(page.getByRole('main'));

    const staggered = await staggerHome(page, STAGGER);
    await page.reload();
    const headings = () =>
      page
        .getByRole('main')
        .getByRole('heading')
        .evaluateAll((all) =>
          all.map((one) => [one.textContent, Math.round(one.getBoundingClientRect().top)]),
        );
    try {
      await expect(home(page).section('Latest transactions')).toBeVisible();
      await expect(home(page).spending).toBeVisible();
      await expect.poll(() => visibleText(home(page).spending)).not.toContain('€');
    } finally {
      staggered.release();
    }
    const loading = await headings();
    const latest = home(page).section('Latest transactions');
    const {height: loadingHeight} = await boxOf(latest);
    expect(loading.map(([name]) => name)).toEqual([
      'Home',
      'Spending',
      'Needs you',
      'Stands out this month',
      'Coming up',
      'Latest transactions',
      ...(width >= 1000 ? ['Total balance'] : []),
    ]);
    await expect(home(page).figure).toHaveText('€2,940.50');
    await expect(home(page).section('Coming up')).toContainText('Example Mobile');
    await expectLoaded(page.getByRole('main'));
    await expect(page.getByTestId('account-bank-logo').locator('img[src^="data:"]')).toHaveCount(
      width >= 1000 ? 1 : 0,
    );
    expect(await headings()).toEqual(loading);
    expect((await boxOf(latest)).height).toBeCloseTo(loadingHeight, 0);

    const {shifts, total} = await settledShifts(page, staggered.state);
    expect(total, JSON.stringify(shifts)).toBeLessThanOrEqual(0.005);
  });
}

const LOWER = ['Needs you', 'Stands out this month', 'Coming up', 'Latest transactions'];

for (const {when, latest, isLate, width} of [
  {when: 'answers within two seconds', latest: 900, isLate: false, width: 1440},
  {when: 'answers within two seconds', latest: 900, isLate: false, width: 390},
  {when: 'has one answer after two seconds', latest: 3500, isLate: true, width: 1440},
  {when: 'has one answer after two seconds', latest: 3500, isLate: true, width: 390},
])
  test(`at ${width}px, a first visit that ${when} shows the lower sections together, and nothing shown moves`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await recordPlaces(page);
    const staggered = await staggerHome(page, [
      ['**/recurring-series?**', 200],
      ['**/bank-transactions/review-counts', 600],
      ['**/bank-transactions/stands-out?**', 400],
      ['**/bank-transactions?**', latest],
    ]);
    try {
      await page.goto('/');
      await expect(page.getByText('Loading the rest of Home')).toBeAttached();
    } finally {
      staggered.release();
    }
    await expect(home(page).section('Latest transactions')).toContainText('Example Furniture');
    await expect(page.getByRole('button', {name: 'Arrange Home'})).toBeVisible();

    const placed = await placedOn(page);
    const headings = LOWER.map((name) => placed.find(({what}) => what === `${name}: h2 ${name}`));
    expect(new Set(headings.map((heading) => heading?.frame)).size).toBe(1);
    const firstRow = placed.find(({what}) => what.startsWith('Latest transactions: li'));
    expect(firstRow!.frame > headings[3]!.frame).toBe(isLate);
    expect(placed.filter(({places}) => places.length > 1)).toEqual([]);
  });

test('a repeat visit to Home shows each section as soon as its own data arrives', async ({
  page,
}) => {
  await page.goto('/');
  await expectLoaded(page.getByRole('main'));
  await page.evaluate(() => localStorage.removeItem('wisp-offline-cache'));
  const held: Awaited<ReturnType<typeof holdRequests>>[] = [];
  for (const url of [
    '**/bank-transactions?**',
    '**/recurring-series?**',
    '**/bank-transactions/stands-out?**',
  ])
    held.push(await holdRequests(page, url));

  try {
    await page.reload();
    await expect(home(page).figure).toHaveText('€1,700.50');
    await expect(home(page).balance).toContainText('€24,300.00');
    for (const [name, loading] of [
      ['Stands out this month', 'Loading stands out this month'],
      ['Coming up', 'Loading coming up'],
      ['Latest transactions', 'Loading latest transactions'],
    ])
      await expect(home(page).section(name).locator('[aria-busy="true"]')).toContainText(loading);
    await expect.poll(() => held.flatMap((release) => release.held).length).toBe(3);
  } finally {
    held.forEach((release) => release());
  }

  await expect(home(page).section('Stands out this month')).toContainText('Example Gym');
  await expect(home(page).section('Coming up')).toContainText('Example Mobile');
  await expect(home(page).section('Latest transactions')).toContainText('Example Furniture');
});

const SECTIONS = {
  Spending: '€1,700.50',
  'Total balance': '€24,300.00',
  'Needs you': '3 uncategorized',
  'Stands out this month': 'Example Mobile went up',
  'Coming up': 'Example Mobile',
  'Latest transactions': 'Example Furniture',
} as const;

for (const {read, url, section, failed, loaded} of [
  {
    read: "the month's spending",
    url: '**/bank-transactions/spending-pace?**',
    section: 'Spending',
    failed: "Couldn't load this month's spending",
    loaded: '€1,700.50',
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
    loaded: 'Example Furniture',
  },
]) {
  const others = Object.entries(SECTIONS).filter(([name]) => name !== section);

  test(`when ${read} fails, the rest of Home stays, and Try again waits in place, fills it in and moves focus on to it`, async ({
    page,
  }) => {
    let failing = true;
    await rateLimited(page, url, {
      body: {statusCode: 429, message: 'Too Many Requests'},
      when: () => failing,
    });
    await page.goto('/');

    const failedSection = home(page).section(section);
    await expect(failedSection).toContainText(failed);
    expect(await countAfterToasts(page, page.getByText(failed))).toBe(1);
    for (const [name, text] of others) await expect(home(page).section(name)).toContainText(text);

    failing = false;
    const retry = failedSection.getByRole('button', {name: /^(Try again|Trying again…)$/});
    await retry.focus();
    const before = await boxOf(retry);
    const release = await holdRequests(page, url);
    try {
      await retry.press('Enter');
      await expect(retry).toHaveAccessibleName('Trying again…');
      await expect(retry).toBeFocused();
      await expect(failedSection).toContainText(failed);
      expect(layoutShifts(before, await boxOf(retry))).toEqual([]);
    } finally {
      release();
    }
    await expect(failedSection).toContainText(loaded);
    await expect(failedSection.locator(':focus')).toHaveCount(1);
    await expect(failedSection).not.toContainText("Couldn't load");
  });
}

const PACE = '**/bank-transactions/spending-pace?**';
const refuse = (page: Page, url: string, when: MockMatch['when']) =>
  rateLimited(page, url, {body: {statusCode: 429, message: 'Too Many Requests'}, when});
const paceQuery = (request: Request) => new URL(request.url()).searchParams;

test('when Spending fails and another month is chosen, Spending loads that month in place of the failure', async ({
  page,
}) => {
  const forMonth = (request: Request) => paceQuery(request).has('scope[period]');
  await refuse(page, PACE, (request) => !forMonth(request));
  const release = await holdRequests(page, PACE, {when: forMonth});
  await page.goto('/');

  const {monthButton, spending} = home(page);
  await expect(spending).toContainText("Couldn't load this month's spending");
  try {
    await monthButton.click();
    await page.getByRole('menuitemradio').nth(1).click();
    await expect(page).toHaveURL(/period=/);
    await expect(spending).not.toContainText("Couldn't load");
    await expect(spending.getByText('Left over', {exact: true})).toBeVisible();
  } finally {
    release();
  }
  await expect(monthButton).toHaveAccessibleName('Month, 1 – 31 Oct');
  await expect(home(page).figure).toHaveText('€2,101.50');
});

for (const width of [390, 1440])
  test(`at ${width}px, when only Spending fails, what follows keeps its place until Try again fills it in`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    let failing = true;
    await refuse(page, PACE, () => failing);
    await page.goto('/');
    const {figure, section, spending} = home(page);
    await expect(spending.getByRole('alert')).toContainText("Couldn't load this month's spending");
    const below = section('Needs you');
    await expect(below).toContainText('3 uncategorized');
    await expectLoaded(page);
    const {y} = await boxOf(below);
    failing = false;
    await spending.getByRole('button', {name: 'Try again'}).click();
    await expect(figure).toHaveText('€1,700.50');
    expect((await boxOf(below)).y).toBeCloseTo(y, 0);
  });

const isMonthOfAll = (query: URLSearchParams) =>
  query.has('scope[period]') && asksForAllAccounts(query);

for (const {all, answer} of [
  {all: 'has not answered', answer: holdRequests},
  {all: "can't be read", answer: errorReply},
])
  test(`with accounts chosen, another month's figures come as soon as they answer, while the same month of all accounts ${all}`, async ({
    page,
  }) => {
    await page.goto('/');
    await page.goto(await onlyMainAccount(page));
    await expect(home(page).figure).toHaveText('€1,700.50');
    const asked = recordQueries(page, /spending-pace$/, isMonthOfAll).all;
    await answer(page, PACE, {when: (request) => isMonthOfAll(paceQuery(request))});
    await home(page).monthButton.click();
    await page.getByRole('menuitemradio').nth(1).click();
    await expect(home(page).figure).toHaveText('€2,101.50');
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.length, 'before the last try').toBeLessThan(READ_TRIES);
  });

test('when Show all accounts leads to a Spending failure, focus moves to its Try again, Back returns it to Show all accounts, and a slow read leaves focus where the owner moved it', async ({
  page,
}) => {
  const forAll = (request: Request) => asksForAllAccounts(paceQuery(request));
  await page.goto('/');
  await expect(home(page).figure).toHaveText('€1,700.50');
  const url = await onlyMainAccount(page);
  await page.evaluate(() => localStorage.removeItem('wisp-offline-cache'));
  await refuse(page, PACE, forAll);
  await page.goto(url);

  const {showAll, spending} = home(page);
  const tryAgain = spending.getByRole('button', {name: 'Try again'});
  await showAll.focus();
  await page.keyboard.press('Enter');
  await expect(spending).toContainText("Couldn't load this month's spending");
  await expect(tryAgain).toBeFocused();

  await page.goBack();
  await expect(showAll).toBeFocused();
  await page.goForward();
  await expect(tryAgain).toBeFocused();

  const release = await holdRequests(page, PACE, {when: forAll});
  await page.reload();
  const {addData} = sidebar(page);
  try {
    await addData.focus();
  } finally {
    release();
  }
  await expect(spending).toContainText("Couldn't load this month's spending");
  await expect(addData).toBeFocused();
});

test('a retry that fills in the balance leaves the focus in a message the person moved to', async ({
  page,
}) => {
  let failing = true;
  await refuse(page, '**/bank-connections', () => failing);
  await page.goto('/verify-email');
  await expect(toasts(page)).toContainText('Your email has already been verified.');
  await setToastsPaused(page, true);
  const failed = page.getByRole('alert').filter({hasText: "Couldn't load your balance"});
  await expect(failed).toBeVisible();
  failing = false;
  const release = await holdRequests(page, '**/bank-connections');
  const close = toasts(page).getByRole('button', {name: 'Close'});
  try {
    await page.getByRole('button', {name: 'Try again'}).press('Enter');
    await expect(page.getByRole('button', {name: 'Trying again…'})).toBeVisible();
    await page.keyboard.press('F6');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
  } finally {
    release();
  }
  await expect(failed).toHaveCount(0);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(close).toBeFocused();
});

test('on a phone, a balance that fails keeps a section’s room below the header', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await refuse(page, '**/bank-connections', () => true);
  await page.goto('/');
  const failed = page.getByRole('alert').getByText("Couldn't load your balance");
  await expect
    .poll(() => gapBetween(page.getByTestId('app-phone-header'), failed))
    .toBeGreaterThan(31);
});

for (const {device, viewport} of [
  {device: 'phone', viewport: {width: 390, height: 844}},
  {device: 'desktop', viewport: {width: 1440, height: 900}},
])
  test(`on a ${device}, when the balance fails, Home says so with Try again, keeps Add data, Try again stays busy until the retry settles, and a successful retry fills in the balance and moves focus on`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    let failing = true;
    await refuse(page, '**/bank-connections', () => failing);
    await page.goto('/');

    const failed = page.getByRole('alert').filter({hasText: "Couldn't load your balance"});
    await expect(failed).toBeVisible();
    await expect(sidebar(page).addData).toBeVisible();
    const tryAgain = page.getByRole('button', {name: 'Try again'});
    const release = await holdRequests(page, '**/bank-connections');
    await tryAgain.focus();
    await page.keyboard.press('Enter');
    try {
      await expect(page.getByRole('button', {name: 'Trying again…'})).toBeVisible();
      await expect(failed).toBeVisible();
    } finally {
      release();
    }
    await expect(tryAgain).toBeFocused();

    failing = false;
    await page.keyboard.press('Enter');
    await expect(home(page).balance).toContainText('€24,300');
    await expect(failed).toHaveCount(0);
    await expect(
      device === 'desktop'
        ? home(page).balance.getByRole('link', {name: /^Total balance/})
        : home(page).monthButton,
    ).toBeFocused();
  });
