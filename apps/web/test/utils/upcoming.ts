import type {Locator, Page} from '@playwright/test';
import type {BankTransactionRecurring} from '@wisp/contracts';

import {API_URL, expect} from '../fixtures';
import {allOf, animationsSettled, isInScroller, placeSettled} from './layout';

export const row = (scope: Page | Locator, name: string) =>
  scope.locator('li[data-series-key]').filter({hasText: name});
export const section = (page: Page | Locator, name: string) =>
  page.getByRole('region', {name, exact: true});
export const figureOf = (page: Page) =>
  page.getByRole('region', {name: /^(Bills|Income) in the next 30 days$/});
export const allRecurring = (page: Page) =>
  page
    .getByRole('dialog', {name: 'All recurring', exact: true})
    .or(page.getByRole('complementary', {name: 'All recurring', exact: true}));
export const costOf = (page: Page) =>
  allRecurring(page).getByRole('region', {name: 'Monthly bills cost about'});
export const viewTab = (page: Page, name: 'All' | 'Changes' | 'Hidden') =>
  allRecurring(page).getByRole('tab', {name, exact: true});
export const doneThisMonth = (page: Page) =>
  page.getByRole('button', {name: /^(Paid|Received) in /});
export const calendar = (page: Page) => page.getByRole('group', {name: 'Payment days'});
export const calendarDay = (page: Page, date: string) =>
  calendar(page).locator(`[data-day="${date}"]`);
const SERIES_NAME = /^Recurring (payment|income)$/;
export const detail = (page: Page) =>
  page
    .getByRole('dialog', {name: SERIES_NAME})
    .or(page.getByRole('complementary', {name: SERIES_NAME}))
    .filter({has: page.getByRole('button', {name: 'Close', exact: true})});
export const amount = (page: Page) => detail(page).getByRole('paragraph').nth(1);
export const closeButton = (page: Page) =>
  detail(page).getByRole('button', {name: 'Close', exact: true});

export async function showAllRecurring(page: Page) {
  await page.getByRole('button', {name: 'All recurring', exact: true}).click();
  await expect(allRecurring(page)).toBeVisible();
}

export async function backToAll(page: Page) {
  await detail(page).getByRole('button', {name: 'Back', exact: true}).click();
  await expect(allRecurring(page)).toBeVisible();
}

export async function closeDetails(page: Page) {
  await closeButton(page).click();
  await expect(detail(page)).toBeHidden();
  await expect(page).not.toHaveURL(/[?&](series=|open=recurring)/);
}

export const properties = (page: Page) =>
  detail(page).locator('[data-facts] dl').filter({visible: true});
export const hideSwitch = (page: Page) =>
  detail(page).getByRole('switch', {name: 'Hide from recurring'});
export const cancelSwitch = (page: Page) =>
  detail(page).getByRole('switch', {name: 'I cancelled this'});
export const paymentChart = (page: Page) =>
  detail(page).getByRole('slider', {name: /^\d+ payments from /});
export const paymentReadout = (page: Page) => detail(page).locator('[data-chart-reading]');
export const monthLabels = (page: Page) =>
  detail(page).locator('[data-chart-labels] span, [data-chart-pin]').filter({visible: true});

export const wheelDetailsTo = (page: Page, target: Locator, by = 400) =>
  wheelTo(detail(page), target, by);

export async function wheelTo(over: Locator, target: Locator, by = 400) {
  const page = over.page();
  await animationsSettled(over);
  await over.hover();
  await expect(async () => {
    const isThere = (await target.count()) > 0 && (await isInScroller(target));
    if (!isThere) await page.mouse.wheel(0, by);
    await expect(target).toBeInViewport({ratio: 0.9, timeout: 200});
  }).toPass({intervals: [100]});
  // Browsers: a press focuses its target, which scrolls it clear of the scroller's edge first.
  // WebKit: stops up to a pixel short of that edge, so the press would still scroll without the extra pixel.
  await target.evaluate((element: HTMLElement) => {
    const {scrollMarginTop, scrollMarginBottom} = getComputedStyle(element);
    element.style.scrollMarginTop = `calc(${scrollMarginTop} + 1px)`;
    element.style.scrollMarginBottom = `calc(${scrollMarginBottom} + 1px)`;
    element.scrollIntoView({block: 'nearest', behavior: 'instant'});
    element.style.removeProperty('scroll-margin-top');
    element.style.removeProperty('scroll-margin-bottom');
  });
  await placeSettled(target);
}

async function openRow(listed: Locator, name: string) {
  const page = listed.page();
  await listed.getByRole('button').first().click();
  await expect(detail(page)).toContainText(name);
  await expect(page).toHaveURL(/[?&](series=|open=recurring\.)[0-9a-f]{32}/);
}

export const openListedSeries = (page: Page, name: string) =>
  openRow(row(allRecurring(page), name), name);

export async function openSeries(page: Page, name: string) {
  const paid = page.getByRole('button', {name: /^Paid in /, expanded: false});
  await expect(row(page, name).or(paid).first()).toBeVisible();
  if ((await row(page, name).count()) === 0) await paid.click();
  await openRow(row(page, name).first(), name);
}

export async function expectPropertiesOnOneLine(page: Page) {
  for (const property of await allOf(properties(page))) {
    const lines = await property.evaluate((element) =>
      [...element.children].map((part) => {
        const tops: number[] = [];
        const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const rect of range.getClientRects()) tops.push(rect.top);
        }
        // Browsers: text in another font on the same line can sit a pixel or two lower; a new line is a line height down.
        const lineTops = tops
          .sort((a, b) => a - b)
          .filter((top, index, all) => index === 0 || top - all[index - 1] > 4);
        const cut = [part, ...part.querySelectorAll('*')].some(
          (child) => child.scrollWidth > child.clientWidth,
        );
        return {lines: lineTops.length, cut};
      }),
    );
    expect(lines, await property.innerText()).toEqual([
      {lines: 1, cut: false},
      {lines: 1, cut: false},
    ]);
  }
}

export async function openedPaymentPath(
  page: Page,
  seriesPaymentId: string,
  transactionId: string,
  asOf: string,
) {
  const response = await page.request.get(
    `${API_URL}/bank-transactions/${seriesPaymentId}/recurring?asOf=${asOf}`,
  );
  const {key} = (await response.json()) as BankTransactionRecurring;
  return `/upcoming?series=${key}&payment=${transactionId}`;
}
