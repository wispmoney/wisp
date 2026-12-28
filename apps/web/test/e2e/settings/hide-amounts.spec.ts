import type {Page} from '@playwright/test';

import {HOME_NOW, homeBankData} from '../../data/home-bank-data.data';
import {expect, test} from '../../fixtures';
import {expectNoAmounts} from '../../utils/hidden-amounts';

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
  await other.goto('/');
  const main = other.getByRole('main');
  await expect(main).toContainText(WRITTEN);
  await other.mouse.move(400, 400);
  await other.mouse.wheel(0, 400);
  const scroller = other.locator('[data-page-scroller]');
  const scrolled = () => scroller.evaluate(({scrollTop}) => scrollTop);
  await expect.poll(scrolled).toBe(400);

  await page.goto('/settings/appearance');
  const hide = page.getByRole('switch', {name: 'Hide amounts'});
  await expect(hide).not.toBeChecked();
  await hide.click();
  await expect(hide).toBeChecked();

  await expect(main).toContainText('€••••');
  await expectNoAmounts(other);
  expect(await scrolled()).toBe(400);

  await recordAmounts(other);
  await other.reload();
  await expect(main).toContainText('€••••');
  await expectNoAmounts(other);
  expect(await other.evaluate(() => Reflect.get(window, 'amountsSeen') as string[])).toEqual([]);

  await hide.click();
  await expect(main).toContainText(WRITTEN);
});
