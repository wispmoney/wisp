import {
  expect,
  selectionDock,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {boxOf, visibleText} from '../../utils/layout';

const payee = (name: string) => ({description: name, counterpartyName: name});

test('leaves a row out from its details and two from the bulk bar, marks them, drops the totals, and counts them again', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        transactions: [
          {
            amount: '-4.50',
            bookingDate: '2026-09-20',
            ...payee('Example Cafe'),
            category: 'EATING_OUT',
          },
          {amount: '-12.00', bookingDate: '2026-09-18', ...payee('Example Bookshop')},
          {
            amount: '-23.40',
            bookingDate: '2026-09-15',
            ...payee('Example Market'),
            category: 'GROCERIES',
          },
          {
            amount: '1500.00',
            bookingDate: '2026-09-01',
            ...payee('Example Employer'),
            category: 'INCOME',
          },
        ],
      },
    ],
  });
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  const list = transactionList(page);
  const cafe = transactionRow(page, 'Example Cafe');
  const bookshop = transactionRow(page, 'Example Bookshop');
  const market = transactionRow(page, 'Example Market');
  await expect.poll(() => visibleText(list.totals)).toContain('Spent €39.90');
  await expect.poll(() => visibleText(list.totals)).toContain('Income +€1,500.00');
  await expect(list.rows.filter({has: page.getByText('Left out', {exact: true})})).toHaveCount(0);

  await cafe.open.click();
  const details = transactionDetails(page);
  const setting = details.leaveOut.locator('xpath=..');
  await expect(details.leaveOut).not.toBeChecked();
  await expect(setting).toHaveText('Leave out of totals');
  const heightBefore = (await boxOf(setting)).height;
  await details.leaveOut.click();
  await expect(details.leaveOut).toBeChecked();
  await expect(setting).toHaveText('Leave out of totals');
  expect((await boxOf(setting)).height).toBe(heightBefore);
  await expect(cafe.leftOut).toHaveText('Left out');
  await expect(cafe.amount.locator('xpath=..')).toHaveCSS('text-decoration-line', 'line-through');
  await details.close.click();
  await expect.poll(() => visibleText(list.totals)).toContain('Spent €35.40');

  await bookshop.select.click();
  await market.select.click();
  const dock = selectionDock(page);
  await expect(dock.summary).toContainText('2 selected');
  await dock.root.getByRole('button', {name: 'Leave out'}).click();
  await expect(page.getByText('2 left out of totals')).toBeVisible();
  await expect(dock.root).toBeHidden();
  await expect(bookshop.leftOut).toBeVisible();
  await expect(market.leftOut).toBeVisible();
  await expect.poll(() => visibleText(list.totals)).toContain('Spent €0.00');
  await expect.poll(() => visibleText(list.totals)).toContain('Income +€1,500.00');

  for (const row of [cafe, bookshop, market]) await row.select.click();
  await dock.root.getByRole('button', {name: 'Count in totals'}).click();
  await expect(page.getByText('3 counted in totals again')).toBeVisible();
  for (const row of [cafe, bookshop, market]) await expect(row.leftOut).toHaveCount(0);
  await expect.poll(() => visibleText(list.totals)).toContain('Spent €39.90');
});

const BOOKSHOP_COUNT = 55;

test('leaves every matching row out from the bulk bar, then offers to count them all again', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        transactions: [
          {amount: '-4.50', bookingDate: '2026-09-20', ...payee('Example Cafe')},
          ...Array.from({length: BOOKSHOP_COUNT}, (_, index) => ({
            amount: '-12.00',
            bookingDate: new Date(Date.UTC(2026, 7, 31 - index)).toISOString().slice(0, 10),
            ...payee('Example Bookshop'),
            category: 'SHOPPING' as const,
          })),
        ],
      },
    ],
  });
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions?search=Example%20Bookshop');
  const list = transactionList(page);
  const leftOut = list.rows.filter({has: page.getByText('Left out', {exact: true})});
  await expect(list.rows).toHaveCount(50);
  await expect(leftOut).toHaveCount(0);
  const dock = selectionDock(page);
  const selectAll = async () => {
    await list.rows.first().getByRole('checkbox').click();
    await dock.root.getByRole('button', {name: 'Select 50 shown'}).click();
    await dock.root.getByRole('button', {name: `Select all ${BOOKSHOP_COUNT}`}).click();
    await expect(dock.summary).toHaveText(`All ${BOOKSHOP_COUNT} selected`);
  };

  await selectAll();
  await dock.root.getByRole('button', {name: 'Leave out'}).click();
  await expect(page.getByText(`${BOOKSHOP_COUNT} left out of totals`)).toBeVisible();
  await expect(dock.root).toBeHidden();
  await expect(leftOut).toHaveCount(50);

  await selectAll();
  await dock.root.getByRole('button', {name: 'Count in totals'}).click();
  await expect(page.getByText(`${BOOKSHOP_COUNT} counted in totals again`)).toBeVisible();
  await expect(leftOut).toHaveCount(0);
});
