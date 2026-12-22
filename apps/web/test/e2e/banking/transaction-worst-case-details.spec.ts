import type {Locator, Page} from '@playwright/test';
import type {
  BankTransactionsResponse,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {TODAY} from '../../data/test-bank-data.data';
import {
  BANK_NAME_LINE,
  CAFE,
  PAYROLL_REFERENCE,
  STUDIO,
  UNCONVERTED,
  WORST_ALIAS,
  worstRows,
} from '../../data/transaction-worst-case.data';
import {API_URL, expect, paymentDetails, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  brokenAmounts,
  expectLoaded,
  expectNoHorizontalOverflow,
  fieldTextStart,
  wheelIntoView,
} from '../../utils/layout';
import {
  barFills,
  chartBars,
  expectAxisLabelsInside,
  panelChart,
  themeColour,
} from '../../utils/panel-chart';
import {paymentPath} from '../../utils/payment-details';
import {openWorstDays} from '../../utils/worst-case';

test.use({timezoneId: 'Europe/Amsterdam'});

const MONTHS = /\/merchants\/[^/?]+\/periods\?/;
type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;
const CLEAR = 'rgba(0, 0, 0, 0)';

type Details = ReturnType<typeof paymentDetails>;

const warningColour = (field: Locator) =>
  field.evaluate((element) => {
    const probe = document.createElement('span');
    probe.className = 'text-warning';
    element.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return {edge: getComputedStyle(element).borderTopColor, warning: colour};
  });

async function openRow(
  page: Page,
  bankData: BankData,
  title: string,
  figure: string,
  width: number,
) {
  const response = await page.request.get(`${API_URL}/bank-transactions?pagination[pageSize]=100`);
  const {transactions} = (await response.json()) as BankTransactionsResponse;
  const {id} = transactions.find((row) => row.displayDescription === title)!;
  await page.goto(await paymentPath(page, bankData, id, TODAY));
  const details = paymentDetails(page);
  await expect(details.amount).toHaveText(figure);
  await animationsSettled(details.root);
  const [panel, heading, lineHeight] = await Promise.all([
    boxOf(details.root),
    boxOf(details.title),
    details.title.evaluate((element) => parseFloat(getComputedStyle(element).lineHeight)),
  ]);
  expect(heading.x + heading.width).toBeLessThanOrEqual(panel.x + panel.width + 1);
  expect(await brokenAmounts(details.amount), `${figure} at ${width}px`).toEqual([]);
  expect((await boxOf(details.amount)).y, `${figure} leads at ${width}px`).toBeLessThan(heading.y);
  expect(heading.height).toBeLessThanOrEqual(lineHeight * 2 + 1);
  await page.mouse.move(0, 0);
  await expect(details.category, `${figure} category fill at ${width}px`).toHaveCSS(
    'background-color',
    CLEAR,
  );
  return {details, panel};
}

async function expectHistoryInPanel(
  page: Page,
  details: Details,
  panel: {x: number; width: number},
) {
  await wheelIntoView(page, details.history);
  const [group, link] = await Promise.all([boxOf(details.history), boxOf(details.merchant)]);
  for (const box of [group, link])
    expect(box.x + box.width, 'history inside the panel').toBeLessThanOrEqual(
      panel.x + panel.width + 1,
    );
}

async function closeRow(page: Page, details: Details, figure: string, width: number) {
  await wheelIntoView(page, details.bankDetails);
  await details.bankDetails.click();
  await expect(details.bankDetails).toHaveAttribute('aria-expanded', 'true');
  const spill = await details.root.evaluate((root) => {
    const edge = root.getBoundingClientRect().right;
    return [...root.querySelectorAll('*')]
      .filter((node) => !node.closest('.sr-only'))
      .filter((node) => node.getBoundingClientRect().right > edge + 1)
      .map((node) => node.textContent?.slice(0, 40));
  });
  expect(spill, `${figure} at ${width}px`).toEqual([]);
  const leftOut = details.leftOutSetting;
  await expect(leftOut).toHaveText('Leave out of totals');
  const height = Math.round((await boxOf(leftOut)).height);
  await expectNoHorizontalOverflow(page);
  return height;
}

async function leaveRow(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/payment=/);
}

async function expectStudioAccount(details: Details, width: number) {
  const account = details.property('Paid from');
  await expect(account.getByRole('term')).toHaveText('Paid from');
  for (const text of [WORST_ALIAS, BANK_NAME_LINE]) {
    const line = account.getByText(text, {exact: true});
    expect(
      await line.evaluate((element) => element.scrollWidth > element.clientWidth),
      `${text} cut short at ${width}px`,
    ).toBe(true);
    expect((await boxOf(line)).height, `${text} on one line`).toBeLessThan(24);
  }
}

async function expectBankDetailsAlias(details: Details) {
  const full = details.root
    .getByRole('definition')
    .filter({hasText: new RegExp(`^${WORST_ALIAS}$`)});
  await expect(full).toBeVisible();
  expect(await full.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
}

async function expectTagAndIconLinedUp(details: Details, width: number) {
  await animationsSettled(details.root);
  const value = details.property('Paid from').getByRole('definition');
  const tag = details.tags.getByRole('listitem').first();
  const dot = await boxOf(tag.locator('[aria-hidden]').first());
  const {x} = await boxOf(value);
  expect(Math.abs(dot.x - x), `tag at ${width}px`).toBeLessThan(1);
  const icon = await boxOf(details.category.locator('svg').first());
  expect(Math.abs(icon.x - x), `category icon at ${width}px`).toBeLessThan(1);
  expect(await details.root.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true,
  );
}

async function expectStudioMonths(page: Page, details: Details, figure: string) {
  const {history, months, merchant, series, readout} = details;
  await expect(merchant).toContainText('7 payments · €74,074,118.40 since Jan 2026');
  await expect(series).toContainText('Every 4 weeksNext expected 8 Dec 2026');
  await expect(chartBars(history)).toHaveCount(8);
  await expect(panelChart(history).locator('.recharts-xAxis-tick-labels text')).toHaveText([
    'Jan 2026 so far',
    'Nov 2026 so far',
  ]);
  await expectAxisLabelsInside(history);
  const cells = (row: number) => months.getByRole('row').nth(row).locator('th, td');
  await expect(months.getByRole('row')).toHaveCount(12);
  await expect(cells(11)).toHaveText([
    "November 2026 so far, this payment's month",
    '€12,345,678.90',
    '1 payment',
  ]);
  await expect(cells(3)).toHaveText(['March 2026', '+€80.00 back', '1 payment']);
  const [primary, chartIn] = await Promise.all([
    themeColour(page, 'chart-primary'),
    themeColour(page, 'chart-in'),
  ]);
  const past = [primary, '0.7', null];
  expect(
    await chartBars(history).evaluateAll((paths) =>
      paths.map((bar) => [
        getComputedStyle(bar).fill,
        bar.getAttribute('fill-opacity'),
        [null, 'none'].includes(bar.getAttribute('stroke'))
          ? null
          : bar.getAttribute('stroke-opacity'),
      ]),
    ),
  ).toEqual([past, past, past, past, past, past, [primary, '1', null], [chartIn, '0.14', '0.7']]);
  await wheelIntoView(page, panelChart(history));
  const chartTop = (await boxOf(panelChart(history))).y;
  const [sliver, back, plot] = await Promise.all([
    boxOf(chartBars(history).first()),
    boxOf(chartBars(history).last()),
    boxOf(panelChart(history)),
  ]);
  await page.mouse.move(sliver.x + sliver.width / 2, plot.y + plot.height / 2);
  await expect(readout).toHaveText('Jan 2026 so far · €45.00 · 1 payment');
  await page.mouse.move(back.x + back.width / 2, plot.y + plot.height / 2);
  await expect(readout).toHaveText('Mar 2026 · +€80.00 back · 1 payment');
  await expect(details.amount).toHaveText(figure);
  expect((await boxOf(panelChart(history))).y).toBe(chartTop);
  await details.title.hover();
  await expect(readout).toHaveText('');
  await atLargeText(page, async () => {
    await wheelIntoView(page, panelChart(history));
    const [panelBox, plotBox] = await Promise.all([
      boxOf(details.root),
      boxOf(panelChart(history)),
    ]);
    await page.mouse.move(plotBox.x + plotBox.width - 8, plotBox.y + plotBox.height / 2);
    await expect(readout).toContainText('Nov 2026 so far');
    for (const part of [merchant, series, readout, history]) {
      const box = await boxOf(part);
      expect(box.x + box.width).toBeLessThanOrEqual(panelBox.x + panelBox.width + 1);
    }
    for (const part of [details.readout, details.paymentsAround])
      expect(await brokenAmounts(part)).toEqual([]);
    for (const [link, detail] of [
      [merchant, merchant.getByText(/since Jan 2026$/)],
      [series, series.getByText(/^Next expected /)],
    ] as const) {
      for (const part of [link, detail])
        expect(await part.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
          true,
        );
    }
    await details.title.hover();
  });
}

async function scrollStudioDetails(page: Page, details: Details) {
  const body = details.scroller;
  await body.hover();
  await page.mouse.wheel(0, 2000);
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(80);
  return Promise.all([boxOf(details.close), boxOf(body)]);
}

async function expectPayrollMonths(page: Page, details: Details) {
  await expect(details.merchant).toContainText('3 payments · +€98,765,434.10 since Sep 2026');
  await expect(details.history.getByRole('table', {name: 'Received per month'})).toHaveCount(1);
  const [incomeFill, outflowFill] = await Promise.all([
    themeColour(page, 'chart-in'),
    themeColour(page, 'chart-primary'),
  ]);
  await expect.poll(() => barFills(details.history)).toEqual([incomeFill]);
  expect(outflowFill).not.toBe(incomeFill);
  await expect(details.category).toContainText('Uncategorized');
  await expect(details.category.locator('svg:visible')).toHaveCount(2);
}

async function expectUnconvertedMonths(details: Details) {
  await expect(details.merchant).toContainText('1 payment since Sep 2026');
  await expect(details.history.getByRole('table', {name: 'Payments per month'})).toHaveCount(1);
  await expect(details.months.getByRole('row').nth(10).locator('th, td')).toHaveText([
    'October 2026',
    '1 payment',
  ]);
  const heights = await chartBars(details.history).evaluateAll((bars) =>
    bars.map((bar) => bar.getBoundingClientRect().height),
  );
  expect(heights).toHaveLength(3);
  expect(heights[1]).toBeGreaterThan(0);
  expect(heights[1]).toBe(heights[2]);
}

async function expectUnconvertedLinedUp(details: Details, width: number) {
  await expect(details.merchant).toContainText('1 payment since Sep 2026');
  await expectLoaded(details.root);
  await animationsSettled(details.root);
  const value = (await boxOf(details.property('Paid from').getByRole('definition'))).x;
  const plus = details.addTag.locator('svg path');
  for (const [what, x] of [
    ['category', (await boxOf(details.category.getByText('Choose a category'))).x],
    ['note', await fieldTextStart(details.note)],
    ['Add tag', (await boxOf(plus.first())).x],
  ] as const)
    expect(Math.abs(x - value), `${what} text at ${width}px`).toBeLessThan(1);
  for (const part of [details.merchant, details.merchant.getByText(/since Sep 2026$/)])
    expect(
      await part.evaluate((element) => element.scrollWidth <= element.clientWidth),
      `merchant row at ${width}px`,
    ).toBe(true);
}

async function expectUncategorizedField(details: Details, width: number) {
  const {edge, warning} = await warningColour(details.category);
  expect(edge, `uncategorized outline at ${width}px`).toBe(warning);
  await expect(details.categoryStatus).toHaveText('Uncategorized');
  expect((await boxOf(details.property('Category'))).height).toBe(
    (await boxOf(details.property('Paid from'))).height,
  );
}

async function expectQuietField(details: Details, figure: string, width: number) {
  const {edge, warning} = await warningColour(details.category);
  expect(edge, `${figure} field edge at ${width}px`).not.toBe(warning);
}

async function expectFirstCafePayment(details: Details, panel: {x: number; width: number}) {
  await expect(
    details.history.getByRole('heading', {name: `First payment to ${CAFE}`}),
  ).toBeVisible();
  await expect(details.categoryStatus).toHaveText('AI categorization is off. Choose a category.');
  const status = await boxOf(details.categoryStatus);
  expect(status.x + status.width, 'category status inside the panel').toBeLessThanOrEqual(
    panel.x + panel.width + 1,
  );
}

for (const width of [1440, 320])
  test(`at ${width}px, the merchant row fits a huge refund with no payment in totals`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    const {bankAccounts} = await bankData({
      accounts: [
        {
          transactionsFetchedThrough: '2026-11-10',
          transactions: [
            {
              ...worstRows.payroll,
              description: STUDIO,
              counterpartyName: STUDIO,
              category: 'REFUND',
              categoryStatus: 'COMPLETED',
              categorySource: 'AI',
            },
            {
              amount: '-12345678.90',
              bookingDate: '2026-09-15',
              counterpartyName: STUDIO,
              leftOutOfTotals: true,
            },
          ],
        },
      ],
    });
    await page.clock.setFixedTime(TODAY);
    await page.goto(await paymentPath(page, bankData, bankAccounts[0].transactionIds[0], TODAY));
    const {root, merchant} = paymentDetails(page);
    const detail = merchant.getByText('+€98,765,432.10 refunded since Nov 2026', {exact: true});
    const fits = async () => {
      await expect(detail).toBeVisible();
      await animationsSettled(root);
      const [panel, row] = await Promise.all([boxOf(root), boxOf(merchant)]);
      expect(row.x + row.width).toBeLessThanOrEqual(panel.x + panel.width + 1);
      for (const part of [merchant, detail])
        expect(await part.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
          true,
        );
    };
    await fits();
    await atLargeText(page, fits);
  });

for (const theme of ['light', 'dark'] as const) {
  test(`at 1440px in ${theme}, the details rail fits each worst-case transaction, its history and bank details`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    const width = 1440;
    await openWorstDays(page, bankData, width, theme);
    const leftOut: number[] = [];

    const releaseMonths = await holdRequests(page, MONTHS);
    try {
      const studio = await openRow(page, bankData, STUDIO, '-€12,345,678.90', width);
      await expectQuietField(studio.details, STUDIO, width);
      const loading = studio.details.history.getByRole('status', {name: 'Loading months'});
      const kept = (await boxOf(loading)).height;
      releaseMonths();
      await expect(studio.details.months).toBeVisible();
      expect((await boxOf(panelChart(studio.details.history))).height).toBe(kept);
      await expectStudioMonths(page, studio.details, '-€12,345,678.90');
      await expectHistoryInPanel(page, studio.details, studio.panel);
      leftOut.push(await closeRow(page, studio.details, '-€12,345,678.90', width));
      const [close] = await scrollStudioDetails(page, studio.details);
      expect(close.y - studio.panel.y, 'pinned Close').toBeLessThanOrEqual(16);
      await expect(studio.details.close).toHaveCSS(
        'background-color',
        await studio.details.root.evaluate((element) => {
          let behind = element;
          while (getComputedStyle(behind).backgroundColor === 'rgba(0, 0, 0, 0)')
            behind = behind.parentElement!;
          return getComputedStyle(behind).backgroundColor;
        }),
      );
      expect(
        await studio.details.close.evaluate((element) =>
          parseFloat(getComputedStyle(element).borderRadius),
        ),
      ).toBeLessThan(close.width / 4);
      await expectStudioAccount(studio.details, width);
      await expectBankDetailsAlias(studio.details);
      await leaveRow(page);
    } finally {
      releaseMonths();
    }

    const payroll = await openRow(page, bankData, PAYROLL_REFERENCE, '+€98,765,432.10', width);
    await expectQuietField(payroll.details, PAYROLL_REFERENCE, width);
    for (const control of [
      payroll.details.category,
      payroll.details.note,
      payroll.details.addTag,
    ]) {
      await expect(control).toHaveCSS('background-color', CLEAR);
      await control.hover();
      await expect(control).not.toHaveCSS('background-color', CLEAR);
      await page.mouse.move(0, 0);
      await expect(control).toHaveCSS('background-color', CLEAR);
      await page.keyboard.press('Tab');
      await control.focus();
      await expect(control).not.toHaveCSS('background-color', CLEAR);
    }
    await expectPayrollMonths(page, payroll.details);
    expect((await boxOf(payroll.details.category)).height, 'category field').toBe(32);
    await expectHistoryInPanel(page, payroll.details, payroll.panel);
    leftOut.push(await closeRow(page, payroll.details, '+€98,765,432.10', width));
    await leaveRow(page);

    const unconverted = await openRow(page, bankData, UNCONVERTED, '-CHF 12,345,678.90', width);
    await expectUncategorizedField(unconverted.details, width);
    await expectUnconvertedMonths(unconverted.details);
    await expectHistoryInPanel(page, unconverted.details, unconverted.panel);
    leftOut.push(await closeRow(page, unconverted.details, '-CHF 12,345,678.90', width));
    await expectUnconvertedLinedUp(unconverted.details, width);
    await atLargeText(page, () => expectUnconvertedLinedUp(unconverted.details, width));
    await leaveRow(page);

    const cafe = await openRow(page, bankData, CAFE, '-SEK 1,234,567.89', width);
    await expectQuietField(cafe.details, CAFE, width);
    await expectFirstCafePayment(cafe.details, cafe.panel);
    await expectTagAndIconLinedUp(cafe.details, width);
    await atLargeText(page, () => expectTagAndIconLinedUp(cafe.details, width));
    leftOut.push(await closeRow(page, cafe.details, '-SEK 1,234,567.89', width));
    await leaveRow(page);

    expect(new Set(leftOut).size, `${width}px left-out rows`).toBe(1);
  });

  for (const width of [390, 320]) {
    test(`at ${width}px in ${theme}, the details drawer fits each worst-case transaction, its history and bank details`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      await openWorstDays(page, bankData, width, theme);
      const leftOut: number[] = [];

      const studio = await openRow(page, bankData, STUDIO, '-€12,345,678.90', width);
      await expectQuietField(studio.details, STUDIO, width);
      await expect(studio.details.months).toBeVisible();
      await expectStudioMonths(page, studio.details, '-€12,345,678.90');
      await expectHistoryInPanel(page, studio.details, studio.panel);
      leftOut.push(await closeRow(page, studio.details, '-€12,345,678.90', width));
      const [close, body] = await scrollStudioDetails(page, studio.details);
      expect(close.y + close.height, 'Close scrolled away').toBeLessThan(body.y);
      await expectStudioAccount(studio.details, width);
      await expectBankDetailsAlias(studio.details);
      await leaveRow(page);

      const payroll = await openRow(page, bankData, PAYROLL_REFERENCE, '+€98,765,432.10', width);
      await expectQuietField(payroll.details, PAYROLL_REFERENCE, width);
      for (const control of [
        payroll.details.category,
        payroll.details.note,
        payroll.details.addTag,
      ])
        await expect(control).toHaveCSS('background-color', CLEAR);
      await expectPayrollMonths(page, payroll.details);
      expect((await boxOf(payroll.details.category)).height, 'category field').toBe(44);
      await expectHistoryInPanel(page, payroll.details, payroll.panel);
      leftOut.push(await closeRow(page, payroll.details, '+€98,765,432.10', width));
      await leaveRow(page);

      const unconverted = await openRow(page, bankData, UNCONVERTED, '-CHF 12,345,678.90', width);
      await expectUncategorizedField(unconverted.details, width);
      await expectUnconvertedMonths(unconverted.details);
      await expectHistoryInPanel(page, unconverted.details, unconverted.panel);
      leftOut.push(await closeRow(page, unconverted.details, '-CHF 12,345,678.90', width));
      await expectUnconvertedLinedUp(unconverted.details, width);
      await atLargeText(page, () => expectUnconvertedLinedUp(unconverted.details, width));
      await leaveRow(page);

      const cafe = await openRow(page, bankData, CAFE, '-SEK 1,234,567.89', width);
      await expectQuietField(cafe.details, CAFE, width);
      await expectFirstCafePayment(cafe.details, cafe.panel);
      await expectTagAndIconLinedUp(cafe.details, width);
      await atLargeText(page, () => expectTagAndIconLinedUp(cafe.details, width));
      await expectTagAndIconLinedUp(cafe.details, width);
      await atLargeText(page, () => expectTagAndIconLinedUp(cafe.details, width));
      leftOut.push(await closeRow(page, cafe.details, '-SEK 1,234,567.89', width));
      await leaveRow(page);

      expect(new Set(leftOut).size, `${width}px left-out rows`).toBe(1);
    });
  }
}
