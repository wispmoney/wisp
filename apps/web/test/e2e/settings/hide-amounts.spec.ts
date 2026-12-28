import type {Page} from '@playwright/test';

import {expect, test} from '../../fixtures';

const KEY = 'wisp-hide-amounts';
const WRITTEN = /[€$£]\s?\d/;

const recordAmounts = (page: Page) =>
  page.addInitScript((source) => {
    const seen: string[] = [];
    Object.assign(window, {amountsSeen: seen});
    const written = new RegExp(source);
    new MutationObserver(() => {
      const text = document.body?.innerText ?? '';
      if (written.test(text)) seen.push(text.match(written)![0]);
    }).observe(document, {childList: true, subtree: true, characterData: true});
  }, WRITTEN.source);

test('hiding amounts in one tab hides them in the other where it stands, and a reload never shows them', async ({
  page,
  context,
}) => {
  await page.goto('/');
  const main = page.getByRole('main');
  await expect(main).toContainText(WRITTEN);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  const scrolled = await page.evaluate(() => window.scrollY);

  const other = await context.newPage();
  await other.goto('/settings/appearance');
  await other.evaluate((key) => localStorage.setItem(key, 'on'), KEY);

  await expect(main).toContainText('€••••');
  await expect(main).not.toContainText(WRITTEN);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);

  await recordAmounts(page);
  await page.reload();
  await expect(main).toContainText('€••••');
  expect(await page.evaluate(() => Reflect.get(window, 'amountsSeen') as string[])).toEqual([]);
});
