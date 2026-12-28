import type {Page} from '@playwright/test';

import {HOME_NOW, homeBankData} from '../../data/home-bank-data.data';
import {expect, test, transactionDetails} from '../../fixtures';
import {expectNoAmounts, setAmountsHidden} from '../../utils/hidden-amounts';
import {expectLoaded} from '../../utils/layout';
import {detail, openSeries} from '../../utils/upcoming';

const WRITTEN = /[€$£]\s?\d/;

const recordAmounts = (page: Page) =>
  page.addInitScript((source) => {
    const seen: string[] = [];
    Object.assign(window, {amountsSeen: seen});
    const written = new RegExp(source);
    new MutationObserver(() => {
      const [amount] = document.body?.textContent?.match(written) ?? [];
      if (amount) seen.push(amount);
    }).observe(document, {childList: true, subtree: true, characterData: true});
  }, WRITTEN.source);

test('hiding amounts changes another open tab where it stands, and a reload never shows one', async ({
  page,
  context,
  bankData,
}) => {
  await bankData(homeBankData());
  await context.clock.setFixedTime(HOME_NOW);
  const other = await context.newPage();
  await other.setViewportSize({width: 1000, height: 500});
  await other.goto('/');
  const main = other.getByRole('main');
  await expect(main).toContainText(WRITTEN);
  await expectLoaded(other);
  await other.mouse.move(400, 400);
  await other.mouse.wheel(0, 200);
  const scroller = other.locator('[data-page-scroller]');
  const scrolled = () => scroller.evaluate(({scrollTop}) => scrollTop);
  await expect.poll(scrolled).toBe(200);

  await page.goto('/settings/appearance');
  const hide = page.getByRole('switch', {name: 'Hide amounts'});
  await expect(hide).not.toBeChecked();
  await hide.click();
  await expect(hide).toBeChecked();

  await expect(main).toContainText('€••••');
  await expectNoAmounts(other);
  expect(await scrolled()).toBe(200);

  await recordAmounts(other);
  await other.reload();
  await expect(main).toContainText('€••••');
  await expectNoAmounts(other);
  expect(await other.evaluate(() => Reflect.get(window, 'amountsSeen') as string[])).toEqual([]);

  await hide.click();
  await expect(main).toContainText(WRITTEN);
});

test('no amount shows in what opens over a page while amounts are hidden', async ({
  page,
  bankData,
}) => {
  await bankData(homeBankData());
  await page.clock.setFixedTime(HOME_NOW);
  await setAmountsHidden(page);

  await page.goto('/');
  await page.getByRole('button', {name: 'Day by day'}).first().click();
  await expect(page.getByRole('table').first()).toBeVisible();
  await expectNoAmounts(page);

  await page.goto('/upcoming');
  await openSeries(page, 'Example Housing');
  await expect(detail(page).getByRole('term').filter({hasText: 'Per year'})).toBeVisible();
  await expectNoAmounts(page);

  await page.goto('/transactions');
  await page
    .getByRole('button', {name: /^Example Housing/})
    .first()
    .click();
  const details = transactionDetails(page).root;
  await expect(details).toBeVisible();
  await expectLoaded(details);
  await expectNoAmounts(page);
});
