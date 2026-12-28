import {API_URL, addDataPage, expect, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {atLargeText, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';

test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

const PAGES = [
  ['/', 'Home', 'No data yet'],
  ['/transactions', 'Transactions', 'No transactions yet'],
  ['/trends', 'Trends', 'No data yet'],
  ['/upcoming', 'Upcoming', 'No bills found yet'],
  ['/accounts', 'Accounts', 'No accounts yet'],
] as const;

for (const width of [320, 390, 1000, 1440])
  test(`at ${width}px, a page of somebody without data has its title, one message at the same place and two buttons`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width, height: 844});
    const main = page.getByRole('main');
    const tops: Record<string, number> = {};
    for (const [path, name, title] of PAGES) {
      const release = await holdRequests(page, `${API_URL}/bank-connections`);
      try {
        await page.goto(path);
        await expect(main).toBeVisible();
        await expect(page.getByRole('button', {name: 'Add data'})).toHaveCount(0);
      } finally {
        release();
      }
      await expect(main.getByRole('heading', {level: 1, name, exact: true})).toBeVisible();
      const message = main.getByRole('region', {name: title});
      await expect(message.getByRole('button', {name: 'Add a statement'})).toBeVisible();
      await expect(message.getByRole('button', {name: 'Connect a bank'})).toBeVisible();
      await expect(main.getByRole('heading')).toHaveCount(2);
      await expect(page.getByRole('button', {name: 'Add data'})).toHaveCount(0);
      await expect(main.getByRole('tab').or(main.getByRole('searchbox'))).toHaveCount(0);
      await expect(main.locator('[data-bone-row], [data-outline]')).toHaveCount(0);
      await expect(page.getByRole('complementary')).toHaveCount(0);
      tops[name] = (await boxOf(message)).y;
      await expectNoHorizontalOverflow(page);
      await atLargeText(page, () => expectNoHorizontalOverflow(page));
    }
    const places = Object.values(tops);
    expect(Math.max(...places) - Math.min(...places), JSON.stringify(tops)).toBeLessThanOrEqual(1);
    await main.getByRole('button', {name: 'Connect a bank'}).click();
    await expect(addDataPage(page).heading('Find your bank')).toBeVisible();
  });
