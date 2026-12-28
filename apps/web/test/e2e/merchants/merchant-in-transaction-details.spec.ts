import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {
  MERCHANTS_NOW,
  UNBROKEN,
  fetchedToday,
  unbrokenYear,
} from '../../data/merchant-bank-data.data';
import {expect, merchantDetails, paymentDetails, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectOnLineOf,
  expectTheme,
  pageScroller,
  storeTheme,
} from '../../utils/layout';
import {paymentPath} from '../../utils/payment-details';
import {wheelTo} from '../../utils/upcoming';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

type Opened = {
  francs: string;
  index: number;
  around: RegExp[];
  listed: string;
};

const PENDING: Opened = {
  francs: '-5.00',
  index: 1,
  around: [/^15 Oct 2026/, /^14 Oct 2026This payment-€8\.00$/, /^13 Oct 2026/],
  listed: '14 Oct · This payment',
};
const LARGE: Opened = {
  francs: '-12345678.90',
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
  {name: 'large amounts at large text', width: 320, opened: LARGE, scale: 2},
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

async function expectAmountSize(amount: Locator, {opened, scale}: Scenario) {
  const font = await amount.evaluate((el) => ({
    size: parseFloat(getComputedStyle(el).fontSize),
    line: parseFloat(getComputedStyle(el).lineHeight),
    root: parseFloat(getComputedStyle(document.documentElement).fontSize),
  }));
  if (opened === LARGE) {
    await expect(amount).toContainText('12,345,678.90');
    if (scale === 1) expect((await boxOf(amount)).height).toBeLessThan(font.line * 1.5);
  } else {
    expect(font.size).toBeGreaterThanOrEqual(font.root * 1.875);
  }
}

async function scrollListToEnd(page: Page, scenario: Scenario) {
  if (scenario.width >= 768) await page.setViewportSize({width: scenario.width, height: 300});
  const listTop = await pageScroller(page).evaluate((element) => {
    element.scrollTo(0, element.scrollHeight);
    return element.scrollTop;
  });
  if (scenario.width >= 768) expect(listTop).toBeGreaterThan(0);
}

const restoreHeight = (page: Page, scenario: Scenario) =>
  page.setViewportSize({width: scenario.width, height: 844});

const spillOf = (region: Locator) =>
  region.evaluate((root) => {
    const {left, right} = root.getBoundingClientRect();
    const isCut = (node: Element) => getComputedStyle(node).textOverflow === 'ellipsis';
    return [...root.querySelectorAll('*')]
      .filter((node) => !node.closest('svg, .sr-only') && !isCut(node.parentElement!))
      .filter((node) => {
        const box = node.getBoundingClientRect();
        return box.width > 1 && (box.left < left - 1 || box.right > right + 1);
      })
      .map((node) => `${node.tagName} ${node.className} ${node.textContent?.slice(0, 40)}`);
  });

async function openTransaction(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
  scenario: Scenario,
) {
  const {bankAccounts} = await bankData(fetchedToday(unbrokenYear(scenario.opened.francs)));
  await page.clock.setFixedTime(MERCHANTS_NOW);
  await page.setViewportSize({width: scenario.width, height: 844});
  await storeTheme(page, scenario.theme);
  const ids = bankAccounts[0].transactionIds;
  await page.goto(await paymentPath(page, bankData, ids[scenario.opened.index], MERCHANTS_NOW));
  await expectTheme(page, scenario.theme);
  const details = paymentDetails(page);
  await expect(details.merchant).toHaveText(`Merchant${UNBROKEN}24 payments since Oct 2025`);
  return {ids, details};
}

async function holdEscape(page: Page) {
  for (let repeat = 0; repeat < 6; repeat++) {
    await page.keyboard.down('Escape');
    await nextFrames(page);
  }
  await page.keyboard.up('Escape');
}

async function setPageText(page: Page, {scale}: Scenario) {
  if (scale > 1) await page.addStyleTag({content: `html { font-size: ${scale * 100}%; }`});
}

async function openMerchant(details: ReturnType<typeof paymentDetails>, scenario: Scenario) {
  await setPageText(details.root.page(), scenario);
  await animationsSettled(details.root);
  await details.merchant.click();
  const region = details.root.getByRole('region', {name: 'Merchant', exact: true});
  const merchant = merchantDetails(region);
  await expect(merchant.name(UNBROKEN)).toBeVisible();
  return {region, merchant};
}

for (const scenario of scenarios) {
  test.describe(`on ${scenario.name}`, () => {
    test('transaction details list the payments around this one and the merchant’s months', async ({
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
    });

    test('transaction details stack the amount, date, type and merchant inside the panel', async ({
      page,
      bankData,
    }) => {
      const {details} = await openTransaction(page, bankData, scenario);
      const {root: inspector, merchant: history, amount} = details;
      const kind = inspector.locator('header').getByText('Transaction', {exact: true});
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
      await expectAmountSize(amount, scenario);
      await expectNoHorizontalOverflow(page);
    });

    test('the merchant opens in place with its facts and names, and Back and Escape return focus to its line, in view', async ({
      page,
      bankData,
    }) => {
      const {details} = await openTransaction(page, bankData, scenario);
      const {merchant: line} = details;
      const address = page.url();
      const {region, merchant} = await openMerchant(details, scenario);
      await expect(region).toBeFocused();
      expect(page.url()).toBe(address);
      await expect(merchant.total).toHaveText('€2,716,067.16');
      await expect(merchant.facts).toHaveText([
        'Average€113,169.88',
        'How oftenAbout 2× a month',
        'First payment20 Oct 2025',
        'Latest payment14 Oct 2026',
        'Refunded€10.00',
        'Received+€183,951.36',
        'Not in totals1 transaction without a converted amount',
      ]);
      await merchant.foldNames.click();
      await expect(merchant.foldNames).toHaveText('3 names on your statements');
      await expect(merchant.names).toHaveCount(3);
      expect(await spillOf(region)).toEqual([]);
      await expectNoHorizontalOverflow(page);
      const cut = await merchant
        .name(UNBROKEN)
        .evaluate((name) => name.scrollHeight - name.clientHeight);
      expect(cut).toBeLessThanOrEqual(1);

      await merchant.back.click();
      await expect(region).toHaveCount(0);
      await expect(line).toBeFocused();
      await expect(line).toBeInViewport();
      await line.click();
      await expect(region).toBeFocused();
      await holdEscape(page);
      await expect(region).toHaveCount(0);
      await expect(line).toBeFocused();
      await expect(details.root).toBeVisible();
    });

    test('the merchant’s table takes the focus, and Back and Escape return it to its button', async ({
      page,
      bankData,
    }) => {
      const {details} = await openTransaction(page, bankData, scenario);
      const {region, merchant} = await openMerchant(details, scenario);
      const heading = region.getByRole('heading', {level: 2});
      await expectOnLineOf(
        merchant.overTime.getByRole('heading', {name: 'Over time'}),
        merchant.openTable,
      );
      for (const leave of [() => merchant.back.press('Enter'), () => holdEscape(page)]) {
        await merchant.openTable.evaluate((button) => button.focus({preventScroll: true}));
        await page.keyboard.press('Enter');
        await expect(merchant.table).toBeVisible();
        await expect(heading).toHaveText('Month by month');
        await expect(heading).toBeFocused();
        await leave();
        await expect(merchant.table).toHaveCount(0);
        await expect(heading).toHaveText('Merchant');
        await expect(merchant.openTable).toBeFocused();
        await expect(merchant.openTable).toBeInViewport();
      }
    });

    test('the merchant’s chart by week puts a read week in the total, and leaving the chart restores it', async ({
      page,
      bankData,
    }) => {
      const {details} = await openTransaction(page, bankData, scenario);
      const {region, merchant} = await openMerchant(details, scenario);
      await merchant.interval('Week').click();
      const {chart, reading, total} = merchant;
      await expect(reading).toHaveText(
        /^12 – 18 Oct, so far\s*Spent €8\.00\s*Received €85,185\.93$/,
      );
      await wheelTo(region, merchant.openTable, 200);
      const [before, chartBefore] = await Promise.all([boxOf(total), boxOf(chart)]);
      await chart.press('End');
      await expect(total).toHaveText('€8.00');
      expect((await boxOf(total)).height).toBe(before.height);
      expect((await boxOf(chart)).y).toBeCloseTo(chartBefore.y, 0);
      for (let week = 0; week < 7; week++) await chart.press('ArrowLeft');
      await expect(reading).toHaveText(/^24 – 30 Aug\s*Spent €0\.00\s*Received €98,765\.43$/);
      await expect(total).toHaveText('+€98,765.43');
      await expect(merchant.caption).toContainText('Received');
      expect((await boxOf(chart)).y).toBeCloseTo(chartBefore.y, 0);
      expect(await spillOf(region)).toEqual([]);
      await merchant.openTable.focus();
      await expect(total).toHaveText('+€98,765.43');
      await merchant.all.focus();
      await expect(total).toHaveText('€2,716,067.16');
    });

    test('the merchant lists more while scrolling and marks this payment, which returns to its details in place', async ({
      page,
      bankData,
    }) => {
      const release = await holdRequests(page, '**/bank-transactions?**', {
        when: (request) => {
          const params = new URL(request.url()).searchParams;
          return params.has('filter[merchantGroup]') && params.get('pagination[pageIndex]') === '1';
        },
      });
      const {ids, details} = await openTransaction(page, bankData, scenario);
      const address = page.url();
      const {region, merchant} = await openMerchant(details, scenario);
      const current = merchant.rows.nth(scenario.opened.index);
      try {
        await expect(merchant.items).toHaveCount(10);
        await expect(merchant.rows.filter({hasText: 'This payment'})).toHaveCount(1);
        await expect(current).toContainText(scenario.opened.listed);
        await wheelTo(region, merchant.items.nth(9), 600);
        await expect(merchant.items).toHaveCount(10);
      } finally {
        release();
      }
      await wheelTo(region, merchant.items.nth(27), 600);
      expect(await merchant.ids()).toEqual(ids);
      expect(await spillOf(region)).toEqual([]);

      await wheelTo(region, current, -600);
      await current.click();
      await expect(region).toHaveCount(0);
      await expect(details.amount).toBeVisible();
      await expect(details.merchant).toBeFocused();
      expect(page.url()).toBe(address);
    });

    test('another payment picked in the merchant replaces the details in place, Escape closes them and Back leaves', async ({
      page,
      bankData,
    }) => {
      const {ids, details} = await openTransaction(page, bankData, scenario);
      const {root: inspector, amount} = details;
      const listView = new URL(page.url()).search;
      await scrollListToEnd(page, scenario);
      await restoreHeight(page, scenario);
      await setPageText(page, scenario);
      await nextFrames(page);
      const listTop = await pageScroller(page).evaluate((element) => element.scrollTop);
      const {region, merchant} = await openMerchant(details, scenario);
      await merchant.rows.filter({hasText: '+€10.00'}).click();
      await expect(region).toHaveCount(0);
      await expect(amount).toContainText('10.00');
      expect(await pageScroller(page).evaluate((element) => element.scrollTop)).toBe(listTop);
      await expect(details.title).toBeFocused();
      const opened = new URLSearchParams(listView).get('payment')!;
      expect(new URL(page.url()).search).toBe(listView.replace(opened, ids[3]));
      await page.keyboard.press('Escape');
      await expect(inspector).toHaveCount(0);
      await expect(page).toHaveURL(/\/upcoming$/);
      await page.goBack();
      expect(page.url()).not.toContain('/upcoming');
    });
  });
}

for (const [width, height] of [
  [1000, 700],
  [768, 844],
  [390, 844],
])
  test(`at ${width}px a press outside goes from the merchant back to the transaction, and closes the details from there`, async ({
    page,
    bankData,
  }) => {
    const {details} = await openTransaction(page, bankData, {...scenarios[0], width});
    await page.setViewportSize({width, height});
    const {region} = await openMerchant(details, scenarios[0]);
    await page.mouse.click(5, 5);
    await expect(region).toHaveCount(0);
    await expect(details.merchant).toBeFocused();
    await animationsSettled(details.root);
    await page.mouse.click(5, 5);
    await expect(details.root).toHaveCount(0);
    await expect(page).toHaveURL(/\/upcoming$/);
  });
