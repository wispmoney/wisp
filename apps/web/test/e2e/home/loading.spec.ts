import type {Page} from '@playwright/test';

import {HOME_NOW, standingOutHome, waitingToCategorize} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {holdRequests, rateLimited} from '../../utils/api-mocks';
import {expectLoaded} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';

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
];

async function staggerHome(page: Page) {
  const state = {pending: 0};
  const releases: (() => void)[] = [];
  for (const [url, delay] of STAGGER)
    releases.push(
      await holdRequests(page, url, {
        then: async (route) => {
          state.pending++;
          await new Promise((resolve) => setTimeout(resolve, delay));
          await route.fallback();
          state.pending--;
        },
      }),
    );
  return {state, release: () => releases.forEach((release) => release())};
}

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

for (const width of [1440, 390]) {
  test(`at ${width}px, a repeat visit to Home fills each section in without moving its heading`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    for (const part of waitingToCategorize()) await bankData(part);
    await page.setViewportSize({width, height: width > 500 ? 900 : 844});
    await recordShifts(page);
    await page.addInitScript(() => localStorage.removeItem('wisp-offline-cache'));
    await page.goto('/');
    await expect(home(page).section('Coming up')).toContainText('Example Mobile');
    await expect(home(page).section('Needs you')).toContainText('1,240 transactions');
    await expectLoaded(page.getByRole('main'));

    const staggered = await staggerHome(page);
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
      await expect(home(page).monthBand).toContainText('Spent in November');
      await expect(home(page).monthBand).not.toContainText('€');
    } finally {
      staggered.release();
    }
    const loading = await headings();
    expect(loading.map(([name]) => name)).toEqual([
      expect.stringContaining('Good'),
      'Needs you',
      'Stands out this month',
      'Coming up',
      'Latest transactions',
    ]);
    await expect(home(page).section('Coming up')).toContainText('Example Mobile');
    await expectLoaded(page.getByRole('main'));
    expect(await headings()).toEqual(loading);

    const {shifts, total} = await settledShifts(page, staggered.state);
    expect(total, JSON.stringify(shifts)).toBeLessThanOrEqual(0.005);
  });
}

test('Home shows each section as soon as its own data arrives', async ({page}) => {
  const held: Awaited<ReturnType<typeof holdRequests>>[] = [];
  for (const url of [
    '**/bank-transactions?**',
    '**/recurring-series?**',
    '**/bank-transactions/stands-out?**',
  ])
    held.push(await holdRequests(page, url));

  try {
    await page.goto('/');
    await expect(home(page).pace.getByText('€1,701', {exact: true})).toBeVisible();
    await expect(home(page).balance.getByText('€24,300', {exact: true})).toBeVisible();
    await expect(home(page).balance).toHaveAttribute('aria-busy', 'true');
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

  await expect(home(page).balance.getByText('€91 due by 19 Nov', {exact: true})).toBeVisible();
  await expect(home(page).section('Stands out this month')).toContainText('Example Gym');
  await expect(home(page).section('Coming up')).toContainText('Example Mobile');
  await expect(home(page).section('Latest transactions')).toContainText('Example Furniture');
});

const SECTIONS = {
  'This month': '€1,701',
  'Needs you': '3 uncategorized',
  'Stands out this month': 'Example Mobile went up',
  'Coming up': 'Example Mobile',
  'Latest transactions': 'Example Furniture',
} as const;

for (const {read, url, section, failed, stays, loaded} of [
  {
    read: "the month's spending",
    url: '**/bank-transactions/spending-pace?**',
    section: 'This month',
    failed: "Couldn't load this month's spending",
    stays: ['€24,300'],
    loaded: '€1,701',
  },
  {
    read: 'the balance',
    url: '**/bank-connections',
    section: 'This month',
    failed: "Couldn't load your balance",
    stays: ['€1,701'],
    loaded: '€24,300',
  },
  {
    read: 'what needs the owner',
    url: '**/bank-transactions/review-counts',
    section: 'Needs you',
    failed: "Couldn't load what needs you",
    stays: [],
    loaded: '3 uncategorized',
  },
  {
    read: 'what stands out',
    url: '**/bank-transactions/stands-out?**',
    section: 'Stands out this month',
    failed: "Couldn't load what stands out",
    stays: [],
    loaded: 'Example Mobile went up',
  },
  {
    read: 'what is coming up',
    url: '**/recurring-series?**',
    section: 'Coming up',
    failed: "Couldn't load what's coming up",
    stays: [],
    loaded: 'Example Mobile',
  },
  {
    read: 'the latest transactions',
    url: '**/bank-transactions?**',
    section: 'Latest transactions',
    failed: "Couldn't load your latest transactions",
    stays: [],
    loaded: 'Example Furniture',
  },
]) {
  const others = Object.entries(SECTIONS).filter(([name]) => name !== section);

  test(`when ${read} fails, the rest of Home stays and Try again fills it in`, async ({page}) => {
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
    for (const text of stays) await expect(failedSection).toContainText(text);

    failing = false;
    await failedSection.getByRole('button', {name: 'Try again'}).click();
    await expect(failedSection).toContainText(loaded);
    await expect(failedSection).not.toContainText("Couldn't load");
  });
}
