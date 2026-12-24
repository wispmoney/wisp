import type {Locator, Page} from '@playwright/test';

import {expect} from '../fixtures';

export const row = (scope: Page | Locator, name: string) =>
  scope.locator('li[data-series-key]').filter({hasText: name});
export const section = (page: Page, name: string) => page.getByRole('region', {name, exact: true});
export const figureOf = (page: Page) =>
  page.getByRole('region', {name: /^(Left to pay in |Monthly bills cost about$)/});
export const barChart = (page: Page) =>
  page.getByRole('region', {name: /^Bills (this month|by category)$/});
export const readout = (chart: Locator) => chart.getByRole('paragraph');
export const detail = (page: Page) => page.getByRole('region', {name: 'Recurring payment details'});

export async function showView(page: Page, view: 'This month' | 'All') {
  await page.getByRole('radio', {name: view, exact: true}).click();
  await expect(page.getByRole('radio', {name: view, exact: true})).toBeChecked();
}

export async function closeDetails(page: Page) {
  await page.getByRole('button', {name: 'Close details'}).click();
  await expect(detail(page)).toBeHidden();
  await expect(page).not.toHaveURL(/[?&]series=/);
}

export const properties = (page: Page) => detail(page).locator('dl > div');
export const hideSwitch = (page: Page) =>
  detail(page).getByRole('switch', {name: 'Hide from recurring bills and totals'});
export const paymentReadout = (page: Page) =>
  detail(page)
    .getByRole('heading', {name: /^Last \d+ payments$/})
    .locator('xpath=following-sibling::div[1]/p');
export const monthLabels = (page: Page) => detail(page).locator('.recharts-xAxis-tick-labels text');

export async function openSeries(page: Page, name: string) {
  const paid = page.getByRole('button', {name: /^Paid in /, expanded: false});
  if ((await row(page, name).count()) === 0 && (await paid.count()) > 0) await paid.click();
  await row(page, name).first().getByRole('button').click();
  await expect(detail(page)).toContainText(name);
  await expect(page).toHaveURL(/[?&]series=[0-9a-f]{32}/);
}

export async function expectPropertiesOnOneLine(page: Page) {
  for (const property of await properties(page).all()) {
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
