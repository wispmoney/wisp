import type {Page} from '@playwright/test';

import {cashFlowBankData} from '../../data/home-bank-data.data';
import {expect, quickSearch, test, transactionList} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {codeSettled} from '../../utils/bank-refresh';
import {expectLoaded} from '../../utils/layout';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

const PANEL_CODE = '**/assets/quick-search-*.js';

for (const [way, leave] of [
  ['a press on another field', () => Promise.resolve()],
  ['Escape', (page: Page) => page.keyboard.press('Escape')],
] as const)
  test(`${way} before quick search has loaded cancels it`, async ({page, bankData}) => {
    await bankData(cashFlowBankData());
    await page.goto('/transactions');
    await expectLoaded(page);
    const release = await holdRequests(page, PANEL_CODE);
    const {layer, field} = quickSearch(page);
    const {search} = transactionList(page);
    try {
      await page.getByRole('heading', {level: 1}).click();
      await page.keyboard.press('/');
      await expect.poll(() => release.held.length).toBe(1);
      await leave(page);
      await search.click();
      await page.keyboard.type('market');
      await expect(search).toHaveValue('market');
      const loaded = page.waitForResponse(PANEL_CODE);
      release();
      await (await loaded).finished();
    } finally {
      release();
    }
    await search.blur();
    await page.keyboard.press('/');
    await expect(field).toHaveValue('');
    await expect(layer).toHaveCount(1);
  });

test.describe('while the code of quick search is still loading', () => {
  test.use({userAgent: 'Windows'});

  for (const [way, open] of [
    ['its button', (page: Page) => quickSearch(page).button.click()],
    ['/', (page: Page) => page.keyboard.press('/')],
    ['Control+K', (page: Page) => page.keyboard.press('Control+k')],
  ] as const) {
    const openAnd = async (page: Page, act: () => Promise<unknown>) => {
      const release = await holdRequests(page, PANEL_CODE);
      await page.goto('/transactions');
      await expect(quickSearch(page).button).toBeVisible();
      await expectLoaded(page);
      try {
        await open(page);
        await expect.poll(() => release.held.length).toBe(1);
        await act();
      } finally {
        release();
      }
      await codeSettled(page, release.held[0].url());
    };

    test(`a press on an empty part of the page takes back an opening with ${way}`, async ({
      page,
      bankData,
    }) => {
      await bankData(cashFlowBankData());
      await openAnd(page, () => page.mouse.click(4, 400));
      await expect(quickSearch(page).layer).toHaveCount(0);
      await expect(page).toHaveURL(/\/transactions$/);
    });

    test(`letters typed after opening with ${way} stand in the field once it shows`, async ({
      page,
      bankData,
    }) => {
      await bankData(cashFlowBankData());
      await openAnd(page, () => page.keyboard.type('book shop'));
      const {field} = quickSearch(page);
      await expect(field).toHaveValue('book shop');
      await expect(field).toBeFocused();
    });
  }
});
