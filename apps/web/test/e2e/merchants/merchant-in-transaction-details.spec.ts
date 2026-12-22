import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {
  MERCHANTS_NOW,
  UNBROKEN,
  fetchedToday,
  unbrokenYear,
} from '../../data/merchant-bank-data.data';
import {expect, merchantDetails, test, transactionDetails, transactionList} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  pageScroller,
  storeTheme,
} from '../../utils/layout';
import {
  barFills,
  chartBars,
  expectAxisLabelsInside,
  inspectBar,
  panelChart,
  themeColour,
} from '../../utils/panel-chart';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

type Opened = {
  francs: string;
  row: RegExp;
  index: number;
  around: RegExp[];
  listed: string;
};

const PENDING: Opened = {
  francs: '-5.00',
  row: /-€8\.00/,
  index: 1,
  around: [/^15 Oct 2026/, /^14 Oct 2026This payment-€8\.00$/, /^13 Oct 2026/],
  listed: '14 Oct · Pending · This payment',
};
const LARGE: Opened = {
  francs: '-12345678.90',
  row: /12,345,678\.90/,
  index: 2,
  around: [/^14 Oct 2026/, /^13 Oct 2026This payment-CHF/, /^6 Oct 2026/],
  listed: '13 Oct · This payment',
};

const scenarios = [
  {name: 'desktop', width: 1440},
  {name: 'tablet', width: 768},
  {name: 'phone', width: 390},
  {name: 'phone in dark', width: 390, theme: 'dark' as const},
  {name: 'narrow phone', width: 320},
  {name: 'large amounts', width: 320, opened: LARGE},
  {name: 'large text', width: 320, scale: 2},
].map((scenario) => ({
  theme: 'light' as const,
  opened: PENDING,
  scale: 1,
  ...scenario,
  touchTarget: scenario.width < 768 ? 44 : 0,
}));
type Scenario = (typeof scenarios)[number];

const isInView = (element: Element) => {
  const box = element.getBoundingClientRect();
  const area = element.closest('[data-radix-scroll-area-viewport]')!.getBoundingClientRect();
  return box.top >= area.top - 1 && box.bottom <= area.bottom + 1;
};

async function wheelUntilInView(page: Page, over: Locator, locator: Locator, by = 120) {
  await over.hover();
  await expect(async () => {
    if (!(await locator.evaluate(isInView))) await page.mouse.wheel(0, by);
    expect(await locator.evaluate(isInView)).toBe(true);
  }).toPass({intervals: [100]});
}

const enlarge = (root: Locator, scale: number) =>
  root.evaluate((element: Element, by: number) => {
    const text = [...element.querySelectorAll<HTMLElement>('h2, p, span, a')].map((el) => ({
      el,
      size: parseFloat(getComputedStyle(el).fontSize),
      line: parseFloat(getComputedStyle(el).lineHeight),
    }));
    for (const {el, size, line} of text) {
      el.style.fontSize = `${size * by}px`;
      if (Number.isFinite(line)) el.style.lineHeight = `${line * by}px`;
    }
  }, scale);

async function activate(target: Locator, scenario: Scenario) {
  if (scenario.scale === 1) return target.click();
  await target.focus();
  await target.page().keyboard.press('Enter');
}

async function cornerLine(inspector: Locator, panel: Locator, kind: Locator, back: boolean) {
  await animationsSettled(inspector);
  let icons = kind.locator('svg').or(panel.getByRole('button', {name: /^Close/}).locator('svg'));
  if (back) icons = icons.or(panel.getByRole('button', {name: /^Back to/}).locator('svg'));
  await expect(icons).toHaveCount(back ? 3 : 2);
  const [panelBox, ...iconBoxes] = await inspector.or(icons).evaluateAll((elements) =>
    elements.map((element) => {
      const {top, height} = element.getBoundingClientRect();
      return {top, height};
    }),
  );
  const centres = iconBoxes.map(({top, height}) => top + height / 2 - panelBox.top);
  for (const centre of centres) expect(Math.abs(centre - centres[0])).toBeLessThanOrEqual(0.5);
  return centres[0];
}

async function expectAmountSize(amount: Locator, opened: Opened) {
  const font = await amount.evaluate((el) => ({
    size: parseFloat(getComputedStyle(el).fontSize),
    line: parseFloat(getComputedStyle(el).lineHeight),
    root: parseFloat(getComputedStyle(document.documentElement).fontSize),
  }));
  if (opened === LARGE) {
    await expect(amount).toContainText('12,345,678.90');
    expect((await boxOf(amount)).height).toBeLessThan(font.line * 1.5);
  } else {
    expect(font.size).toBeGreaterThanOrEqual(font.root * 1.875);
  }
}

async function expectDefaultTextLayout(
  merchant: ReturnType<typeof merchantDetails>,
  scale: number,
) {
  if (scale > 1) return;
  const heading = merchant.name(UNBROKEN);
  const lineHeight = await heading.evaluate((element) =>
    parseFloat(getComputedStyle(element).lineHeight),
  );
  expect((await boxOf(heading)).height).toBeLessThanOrEqual(lineHeight * 2 + 1);
  const row = merchant.rows.first();
  const [rowBox, tileBox] = await Promise.all([
    boxOf(row),
    boxOf(row.getByTestId('merchant-logo-tile')),
  ]);
  expect({row: rowBox.height, tile: [tileBox.width, tileBox.height]}).toEqual({
    row: 60,
    tile: [36, 36],
  });
}

async function scrollListToEnd(page: Page, scenario: Scenario) {
  if (scenario.width >= 768) await page.setViewportSize({width: scenario.width, height: 300});
  const listTop = await pageScroller(page).evaluate((element) => {
    element.scrollTo(0, element.scrollHeight);
    return element.scrollTop;
  });
  if (scenario.width >= 768) expect(listTop).toBeGreaterThan(0);
  return listTop;
}

const restoreHeight = (page: Page, scenario: Scenario) =>
  page.setViewportSize({width: scenario.width, height: 844});

const transactionIdsOf = (links: Element[]) =>
  links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get('transactionId'));

async function openTransaction(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
  scenario: Scenario,
) {
  const {bankAccounts} = await bankData(fetchedToday(unbrokenYear(scenario.opened.francs)));
  await page.clock.setFixedTime(MERCHANTS_NOW);
  await page.setViewportSize({width: scenario.width, height: 844});
  await storeTheme(page, scenario.theme);
  const sort = encodeURIComponent('{"by":"amount","order":"DESC"}');
  await page.goto(`/transactions?search=Burger&sort=${sort}`);
  await expectTheme(page, scenario.theme);
  await transactionList(page)
    .rows.filter({hasText: scenario.opened.row})
    .getByRole('button')
    .first()
    .click();
  const details = transactionDetails(page);
  await expect(details.merchant).toHaveText(`Merchant${UNBROKEN}24 payments since Oct 2025`);
  return {ids: bankAccounts[0].transactionIds, details};
}

async function openMerchant(details: ReturnType<typeof transactionDetails>, scenario: Scenario) {
  await enlarge(details.root, scenario.scale);
  await animationsSettled(details.root);
  await activate(details.merchant, scenario);
  const region = details.root.getByRole('region', {name: 'Merchant', exact: true});
  const merchant = merchantDetails(region);
  await expect(merchant.name(UNBROKEN)).toBeVisible();
  return {region, merchant};
}

for (const scenario of scenarios) {
  test.describe(`on ${scenario.name}`, () => {
    test('transaction details list the payments around this one and the merchant’s months, at an address that keeps the search', async ({
      page,
      bankData,
    }) => {
      const {details} = await openTransaction(page, bankData, scenario);
      const {paymentsAround} = details;
      await expect(paymentsAround.getByRole('listitem')).toHaveText(scenario.opened.around);
      await expect(paymentsAround.locator('[aria-current="true"]')).toContainText(
        scenario.opened.around[1],
      );
      await expect(details.history.getByRole('button', {name: /^All \d+ payments$/})).toHaveText(
        'All 28 payments',
      );
      await expect(details.history.getByRole('status', {name: 'Loading months'})).toHaveCount(0);
      await expect(details.months.getByRole('row')).toHaveCount(13);
      const listView = new URL(page.url()).search;
      expect(listView).toContain('search=Burger');
      expect(listView).toContain('amount');
    });

    test('transaction details stack the amount, date, type and merchant inside the panel', async ({
      page,
      bankData,
    }) => {
      const {details} = await openTransaction(page, bankData, scenario);
      const {root: inspector, merchant: history, amount} = details;
      const kind = inspector.locator('header').getByText('Transaction', {exact: true});
      await cornerLine(inspector, inspector, kind, false);
      await expect(details.months.getByRole('row')).toHaveCount(13);
      await enlarge(inspector, scenario.scale);
      await animationsSettled(inspector);
      const date = inspector.getByRole('definition').filter({hasText: /^1[34] Oct 2026$/});
      const type = inspector.getByRole('definition').filter({hasText: /^Card Payment$/});
      const [amountBox, dateBox, typeBox, historyBox, inspectorBox] = await Promise.all(
        [amount, date, type, history, inspector].map(boxOf),
      );
      expect(dateBox.y).toBeGreaterThanOrEqual(amountBox.y + amountBox.height);
      expect(typeBox.y).toBeGreaterThanOrEqual(dateBox.y + dateBox.height);
      expect(historyBox.y).toBeGreaterThanOrEqual(
        Math.max(dateBox.y + dateBox.height, typeBox.y + typeBox.height),
      );
      expect(historyBox.height).toBeGreaterThanOrEqual(scenario.touchTarget);
      for (const locator of [kind, amount, date, type, history]) {
        await wheelUntilInView(page, inspector, locator);
        const box = await boxOf(locator);
        expect(box.x).toBeGreaterThanOrEqual(inspectorBox.x);
        expect(box.x + box.width).toBeLessThanOrEqual(inspectorBox.x + inspectorBox.width);
        expect(await locator.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      }
      await expectAmountSize(amount, scenario.opened);
      await expectNoHorizontalOverflow(page);
    });

    test('the merchant opens in place on the same corner line and address', async ({
      page,
      bankData,
    }) => {
      const {details} = await openTransaction(page, bankData, scenario);
      const {root: inspector} = details;
      const kind = inspector.locator('header').getByText('Transaction', {exact: true});
      await expect(details.months.getByRole('row')).toHaveCount(13);
      const transactionLine = await cornerLine(inspector, inspector, kind, false);
      const listView = new URL(page.url()).search;
      const {region, merchant} = await openMerchant(details, scenario);
      await expect(merchant.kind).toBeVisible();
      await expect(region).toBeFocused();
      expect(
        Math.abs((await cornerLine(inspector, region, merchant.kind, true)) - transactionLine),
      ).toBeLessThanOrEqual(0.5);
      expect(new URL(page.url()).search).toBe(listView);
      await expect(kind).toBeHidden();
      await expectDefaultTextLayout(merchant, scenario.scale);
    });

    test('the merchant’s chart by week puts an inspected week in the total, and leaving the chart restores it', async ({
      page,
      bankData,
    }) => {
      const {details} = await openTransaction(page, bankData, scenario);
      const {root: inspector} = details;
      const {region, merchant} = await openMerchant(details, scenario);
      await merchant.name(UNBROKEN).hover();
      await expect(merchant.total).toHaveText('€2,716,067.16');
      const {overTime, readout} = merchant;
      await merchant.interval.getByRole('radio', {name: 'Week'}).click();
      await expect(chartBars(overTime)).toHaveCount(7);
      const fills = new Set([
        await themeColour(page, 'chart-primary'),
        await themeColour(page, 'chart-in'),
      ]);
      await expect.poll(async () => new Set(await barFills(overTime))).toEqual(fills);
      const lastBar = chartBars(overTime).last();
      await wheelUntilInView(page, region, lastBar);
      await animationsSettled(inspector);
      await expectAxisLabelsInside(overTime);
      const surface = panelChart(overTime).locator('svg.recharts-surface');
      const [before, chartBefore] = await Promise.all([boxOf(merchant.total), boxOf(surface)]);
      await inspectBar(page, lastBar);
      await expect(merchant.total).toHaveText('€8.00');
      await expect(readout).toHaveText('Week of 12 Oct 2026 so far · +€85,185.93 received');
      expect((await boxOf(merchant.total)).height).toBe(before.height);
      expect((await boxOf(surface)).y).toBe(chartBefore.y);
      await expectNoHorizontalOverflow(page);
      await inspectBar(page, chartBars(overTime).first());
      await expect(merchant.total).toHaveText('+€98,765.43');
      await expect(merchant.total).toHaveCSS('color', await themeColour(page, 'success'));
      await expect(readout).toHaveText('Week of 24 Aug 2026');
      expect((await boxOf(surface)).y).toBe(chartBefore.y);
      await overTime.getByText('Over time', {exact: true}).hover();
      await expect(merchant.total).toHaveText('€2,716,067.16');
      await expect(readout).toHaveText('');
    });

    test('the merchant lists its facts', async ({page, bankData}) => {
      const {details} = await openTransaction(page, bankData, scenario);
      const {merchant} = await openMerchant(details, scenario);
      await expect(merchant.factLabels).toHaveText([
        'Average',
        'How often',
        'First payment',
        'Latest payment',
        'Refunded',
        'Received',
        'Not in totals',
      ]);
      await expect(merchant.factValues).toHaveText([
        '€113,169.88',
        'About 2× a month',
        '20 Oct 2025',
        '14 Oct 2026',
        '€10.00',
        '+€183,951.36',
        '1 transaction without a converted amount',
      ]);
      await expectNoHorizontalOverflow(page);
    });

    test('the merchant loads the next page of its transactions, keeping the first page while it loads', async ({
      page,
      bankData,
    }) => {
      const releaseSecond = await holdRequests(page, '**/bank-transactions?**', {
        when: (request) => {
          const params = new URL(request.url()).searchParams;
          return params.has('filter[merchantGroup]') && params.get('pagination[pageIndex]') === '1';
        },
      });
      const {ids, details} = await openTransaction(page, bankData, scenario);
      const {merchant} = await openMerchant(details, scenario);
      await expect(merchant.items).toHaveCount(10);
      try {
        await merchant.loadMore.click();
        await expect(merchant.loadMore).toHaveAttribute('aria-busy', 'true');
        await expect(merchant.items).toHaveCount(10);
      } finally {
        releaseSecond();
      }
      await expect(merchant.items).toHaveCount(20);
      expect(await merchant.rows.evaluateAll(transactionIdsOf)).toEqual(ids.slice(0, 20));
    });

    test('the merchant unfolds the names on your statements, each on one line inside the panel', async ({
      page,
      bankData,
    }) => {
      const {details} = await openTransaction(page, bankData, scenario);
      const {root: inspector} = details;
      const {region, merchant} = await openMerchant(details, scenario);
      await merchant.foldNames.click();
      await expect(merchant.foldNames).toHaveText('3 names on your statements');
      await enlarge(region, scenario.scale);
      await expectNoHorizontalOverflow(page);
      await animationsSettled(inspector);
      const spill = await region.evaluate((root) => {
        const {left, right} = root.getBoundingClientRect();
        return [...root.querySelectorAll('*')]
          .filter((node) => !node.closest('svg, .sr-only'))
          .filter((node) => {
            const box = node.getBoundingClientRect();
            return box.width > 0 && (box.left < left - 1 || box.right > right + 1);
          })
          .map((node) => `${node.tagName} ${node.className} ${node.textContent?.slice(0, 40)}`);
      });
      expect(spill).toEqual([]);
      await expect(merchant.names).toHaveCount(3);
      for (const item of await merchant.names.all())
        expect(await item.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
          true,
        );
    });

    test('the merchant marks this payment in its list', async ({page, bankData}) => {
      const {details} = await openTransaction(page, bankData, scenario);
      const {root: inspector} = details;
      const {region, merchant} = await openMerchant(details, scenario);
      await merchant.loadMore.click();
      await expect(merchant.items).toHaveCount(20);
      await enlarge(region, scenario.scale);
      await animationsSettled(inspector);
      const current = merchant.rows.nth(scenario.opened.index);
      await expect(current).toHaveAttribute('aria-current', 'page');
      await expect(current).toContainText(scenario.opened.listed);
      await expect(merchant.rows.first()).not.toHaveAttribute('aria-current');
    });

    test('Back from the end of the merchant’s list returns focus to the merchant line, in view, and reopening it lists the first ten', async ({
      page,
      bankData,
    }) => {
      const {details} = await openTransaction(page, bankData, scenario);
      const {root: inspector, merchant: history} = details;
      const {region, merchant} = await openMerchant(details, scenario);
      await merchant.loadMore.click();
      await expect(merchant.items).toHaveCount(20);
      await enlarge(region, scenario.scale);
      await animationsSettled(inspector);
      const last = merchant.rows.last();
      await region.hover();
      expect(await last.evaluate(isInView)).toBe(false);
      await wheelUntilInView(page, region, last, 360);
      await merchant.back.click();
      await expect(region).toHaveCount(0);
      await expect(history).toBeFocused();
      await expect(history).toBeInViewport();
      await history.click();
      await expect(merchant.items).toHaveCount(10);
    });

    test('this payment picked in the merchant returns to its details in place, at the same address', async ({
      page,
      bankData,
    }) => {
      const {details} = await openTransaction(page, bankData, scenario);
      const {root: inspector, merchant: history, amount} = details;
      const listView = new URL(page.url()).search;
      await enlarge(inspector, scenario.scale);
      await history.click();
      const region = inspector.getByRole('region', {name: 'Merchant', exact: true});
      const merchant = merchantDetails(region);
      await expect(merchant.items).toHaveCount(10);
      await page.evaluate(() => ((window as {samePage?: boolean}).samePage = true));
      await merchant.rows.nth(scenario.opened.index).click();
      await expect(region).toHaveCount(0);
      await expect(amount).toBeVisible();
      await expect(history).toBeFocused();
      expect(new URL(page.url()).search).toBe(listView);
      expect(await page.evaluate(() => (window as {samePage?: boolean}).samePage)).toBe(true);
    });

    test('another payment picked in the merchant replaces the details in place, Escape closes them and Back leaves', async ({
      page,
      bankData,
    }) => {
      const {ids, details} = await openTransaction(page, bankData, scenario);
      const {root: inspector, merchant: history, amount} = details;
      const listView = new URL(page.url()).search;
      await enlarge(inspector, scenario.scale);
      await history.click();
      const region = inspector.getByRole('region', {name: 'Merchant', exact: true});
      const merchant = merchantDetails(region);
      const listTop = await scrollListToEnd(page, scenario);
      await merchant.rows.filter({hasText: '+€10.00'}).click();
      await expect(region).toHaveCount(0);
      await expect(amount).toContainText('10.00');
      expect(await pageScroller(page).evaluate((element) => element.scrollTop)).toBe(listTop);
      await restoreHeight(page, scenario);
      await expect(details.title).toBeFocused();
      const opened = new URLSearchParams(listView).get('transactionId')!;
      expect(new URL(page.url()).search).toBe(listView.replace(opened, ids[3]));
      await page.keyboard.press('Escape');
      await expect(inspector).toHaveCount(0);
      expect(new URL(page.url()).search).toBe(listView.replace(`&transactionId=${opened}`, ''));
      await page.goBack();
      expect(page.url()).not.toContain('/transactions');
    });
  });
}
