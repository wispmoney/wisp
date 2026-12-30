import {
  expect,
  filterPanel,
  sidebar,
  test,
  transactionDetails,
  transactionRow,
} from '../../fixtures';
import {filterChip} from '../../utils/transaction-filters';

test('the Income type keeps money in and opens a kept row in its details', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        transactions: [
          {amount: '-12.50', bookingDate: '2026-08-24', description: 'Example Shop'},
          {amount: '2000.00', bookingDate: '2026-08-21', description: 'Example Employer'},
        ],
      },
    ],
  });
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/');

  await sidebar(page).link('Transactions').click();
  const shop = transactionRow(page, 'Example Shop');
  const salary = transactionRow(page, 'Example Employer');
  await expect(shop.root).toBeVisible();
  await expect(salary.root).toBeVisible();

  const filters = filterPanel(page);
  await filters.open('Type');
  await filters.choice('Income').click();
  await expect(filters.show).toHaveText('Show 1 transaction');
  await filters.close();
  await expect(page).toHaveURL(/INCOME/);
  await expect(shop.root).toBeHidden();
  await expect(filterChip(page, 'Income')).toBeVisible();

  await salary.open.click();
  const details = transactionDetails(page);
  await expect(details.heading('Example Employer')).toBeVisible();
  await expect(details.root).toContainText('+€2,000.00');
  await details.close.click();
  await expect(details.root).toBeHidden();
});
