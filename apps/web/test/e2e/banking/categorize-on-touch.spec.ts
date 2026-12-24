import {TODAY, history} from '../../data/test-bank-data.data';
import {categorizeWalk, expect, test, transactionList} from '../../fixtures';
import {rateLimited} from '../../utils/api-mocks';
import {swipeToastAway, toasts} from '../../utils/toasts';
import {showUncategorized} from '../../utils/transaction-filters';

test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

test('after a message is swiped away over Categorize, a press by keyboard goes on with it', async ({
  page,
  bankData,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', "needs Chromium's touch input");
  await bankData({accounts: [{transactions: history()}]});
  await rateLimited(page, /\/bank-transactions\/[\da-f-]{36}\/category-impact\?/);
  await page.clock.setFixedTime(TODAY);
  await page.goto('/transactions');
  await showUncategorized(page);
  await transactionList(page).categorize.tap();
  const walk = categorizeWalk(page);
  await walk.categories.getByRole('button', {name: 'Groceries'}).tap();
  await expect(toasts(page)).toContainText('Too many requests');
  await swipeToastAway(page);

  await walk.skip.press('Enter');
  await expect(walk.progress).toHaveText('2 of 3');
});
