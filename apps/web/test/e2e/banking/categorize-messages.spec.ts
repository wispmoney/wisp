import type {Page} from '@playwright/test';

import {TODAY, history} from '../../data/test-bank-data.data';
import {categorizeWalk, expect, test, transactionList} from '../../fixtures';
import {rateLimited} from '../../utils/api-mocks';
import {swipeToastAway, toasts} from '../../utils/toasts';
import {showUncategorized} from '../../utils/transaction-filters';

test.beforeEach(async ({page, bankData}) => {
  await bankData({accounts: [{transactions: history()}]});
  await rateLimited(page, /\/bank-transactions\/[\da-f-]{36}\/category-impact\?/);
  await page.clock.setFixedTime(TODAY);
});

async function openWithFailure(page: Page) {
  await page.goto('/transactions');
  await showUncategorized(page);
  await transactionList(page).categorize.click();
  const walk = categorizeWalk(page);
  await walk.categories.getByRole('button', {name: 'Groceries'}).click();
  await expect(toasts(page)).toContainText('Too many requests');
  return walk;
}

for (const viewport of [
  {width: 390, height: 844},
  {width: 1440, height: 900},
])
  test(`at ${viewport.width} px, Escape in a message over Categorize closes the message and leaves Categorize open`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const walk = await openWithFailure(page);
    await toasts(page).getByRole('button', {name: 'Close'}).press('Escape');
    await expect(toasts(page)).toBeHidden();
    await expect(walk.progress).toHaveText('1 of 3');
    await walk.skip.click();
    await expect(walk.progress).toHaveText('2 of 3');
  });

test.describe('on a touch phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

  test('after a message is swiped away over Categorize, a press by keyboard goes on with it', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', "needs Chromium's touch input");
    const walk = await openWithFailure(page);
    await swipeToastAway(page);

    await walk.skip.press('Enter');
    await expect(walk.progress).toHaveText('2 of 3');
  });
});
