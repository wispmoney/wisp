import {
  HOME_NOW,
  OCTOBER_NOW,
  cashFlowBankData,
  lateSavingsHome,
  paid,
} from '../../data/home-bank-data.data';
import {withRows} from '../../data/spending-bank-data.data';
import {expect, test} from '../../fixtures';
import {failLaterPages, rateLimited, slowReplies} from '../../utils/api-mocks';
import {
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  layoutShifts,
  wheelPage,
} from '../../utils/layout';
import {
  categoryPeriods,
  categoryRows,
  categorySpent,
  chosenAddress,
  openTrends,
  shownPeriod,
  spent,
} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const GROCERIES = '/trends/categories/GROCERIES';

const manyMarkets = () =>
  withRows(
    cashFlowBankData(),
    ...Array.from({length: 120}, (_, index) =>
      paid(
        `2026-0${(index % 9) + 1}-15`,
        `-${index + 1}.00`,
        `Example Market ${String(index + 1).padStart(3, '0')}`,
        'GROCERIES',
      ),
    ),
  );

for (const width of [390, 1440])
  test(`at ${width}px every period has its total and its months, with the chosen one in view`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openTrends(page, bankData, cashFlowBankData(), `${GROCERIES}?span=month`);
    const {amount, average, bars, label, region} = categorySpent(page);
    const tabs = categoryPeriods(page).getByRole('tab');
    const chosen = categoryPeriods(page).getByRole('tab', {selected: true});
    await expect(tabs).toHaveText([
      'This month',
      '6 months',
      '12 months',
      '2026',
      '2025',
      '2024',
      'All',
    ]);
    await expect(label).toHaveText('Spent so far, to 5 Nov');
    await expect(amount).toHaveText('€0.00');
    await expect(bars).toHaveCount(0);
    await expect(average).toHaveCount(0);

    await tabs.filter({hasText: 'All'}).click();
    await expect(page).toHaveURL(`${GROCERIES}?span=all`);
    await expect(amount).toHaveText('€11,500.00');
    await expect(average).toHaveText('Average month €500.00');
    await expect(page.getByRole('main')).toContainText('December 2024 – November 2026');
    await expect(chosen).toBeInViewport({ratio: 1});
    await expect(bars).toHaveAttribute(
      'aria-valuetext',
      'November 2026, so far, Spent €0.00, Average month €500.00',
    );
    const before = await boxOf(region);
    await tabs.filter({hasText: '6 months'}).click();
    await expect(amount).toHaveText('€2,500.00');
    await expect(chosen).toHaveText('6 months');
    expect((await boxOf(region)).y).toBe(before.y);
  });

test('an opened quarter comes first in the strip, a broken period opens 12 months, and Back returns through the periods', async ({
  page,
  bankData,
}) => {
  await openTrends(
    page,
    bankData,
    cashFlowBankData(),
    `${GROCERIES}?interval=quarter&period=2026-07-01`,
  );
  const {amount} = categorySpent(page);
  const tabs = categoryPeriods(page).getByRole('tab');
  const chosen = categoryPeriods(page).getByRole('tab', {selected: true});
  await expect(tabs.first()).toHaveText('1 Jul – 30 Sep');
  await expect(chosen).toHaveText('1 Jul – 30 Sep');
  await expect(amount).toHaveText('€1,500.00');

  await page.goto(`${GROCERIES}?span=9m`);
  await expect(chosen).toHaveText('12 months');
  await expect(amount).toHaveText('€5,500.00');
  await tabs.filter({hasText: '2025'}).click();
  await expect(amount).toHaveText('€6,000.00');
  await page.goBack();
  await expect(chosen).toHaveText('12 months');
  await expect(amount).toHaveText('€5,500.00');
});

test('more than two years of months are drawn as years, and a year opens on the page', async ({
  page,
  bankData,
}) => {
  await openTrends(
    page,
    bankData,
    cashFlowBankData({firstMonth: '2023-07'}),
    `${GROCERIES}?span=all`,
  );
  const {amount, bars, region} = categorySpent(page);
  await expect(amount).toHaveText('€20,000.00');
  await bars.focus();
  await expect(bars).toHaveAttribute('aria-valuetext', '2026, so far, Spent €5,000.00');
  await page.keyboard.press('Home');
  await expect(bars).toHaveAttribute('aria-valuetext', /^1 Jul – 31 Dec 2023.*Spent €3,000\.00$/);
  await page.keyboard.press('ArrowRight');
  await expect(bars).toHaveAttribute('aria-valuetext', '2024, Spent €6,000.00');
  await region.getByRole('link', {name: /^Open year/}).click();
  await expect(page).toHaveURL(`${GROCERIES}?interval=year&period=2024-01-01`);
  await expect(amount).toHaveText('€6,000.00');
});

test('pressing or dragging a bar reads its month, and only the link beside it opens Trends, also in a new tab', async ({
  page,
  context,
  bankData,
}) => {
  await page.setViewportSize({width: 1024, height: 1200});
  await openTrends(page, bankData, cashFlowBankData(), GROCERIES);
  const {bars, region} = categorySpent(page);
  await expect(bars).toBeVisible();
  await expectLoaded(page);
  const box = await boxOf(bars);
  const july = {x: box.x + box.width * (7.5 / 12), y: box.y + box.height / 2};
  await page.mouse.move(july.x, july.y);
  await page.mouse.down();
  await page.mouse.move(july.x - 6, july.y + 20, {steps: 8});
  await page.mouse.up();
  await expect(bars).toHaveAttribute('aria-valuetext', /^July 2026, Spent €500\.00/);
  await expect(page).toHaveURL(GROCERIES);

  const open = region.getByRole('link', {name: /^Open in Trends/});
  const popup = context.waitForEvent('page');
  await open.click({button: 'middle'});
  await expect(await popup).toHaveURL('/trends?period=2026-07-01');
  await expect(page).toHaveURL(GROCERIES);
  await region.getByRole('button', {name: 'Month by month'}).click();
  await page
    .getByRole('dialog', {name: 'Month by month'})
    .getByRole('row', {name: /^June 2026/})
    .getByRole('link')
    .click();
  await expect(shownPeriod(page, 'June 2026')).toBeVisible();
});

test('scrolling loads every transaction once, a failed page keeps the rows, and Back from one returns to its place', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await bankData(manyMarkets());
  await page.clock.setFixedTime(HOME_NOW);
  const later = await failLaterPages(page, '**/bank-transactions?**', (params) =>
    params.get('pagination[pageIndex]') === '1' ? '1' : null,
  );
  await page.goto(`${GROCERIES}?interval=year&period=2026-01-01`);
  const list = page.getByRole('region', {name: 'Transactions'});
  const rows = list.getByRole('listitem');
  await expect(rows).toHaveCount(50);
  await wheelPage(page.getByRole('main'), 3000);
  await expect(list.getByRole('alert')).toContainText('Try again');
  await expect(rows).toHaveCount(50);
  later.failing = false;
  await list.getByRole('button', {name: 'Try again'}).click();
  await expect(rows).toHaveCount(100);
  await rows.last().getByRole('link').focus();
  await page.keyboard.press('End');
  await expect(rows).toHaveCount(130);
  const names = await rows.getByText(/^Example Market \d{3}$/).allTextContents();
  expect(new Set(names).size).toBe(120);

  const row = rows.nth(80).getByRole('link');
  await row.focus();
  const before = await boxOf(row);
  await row.click();
  await expect(page).toHaveURL(/\/transactions\?.*transactionId=/);
  await page.goBack();
  await expect(row).toBeFocused();
  expect((await boxOf(row)).y).toBeCloseTo(before.y, 0);

  await categoryPeriods(page).getByRole('tab', {name: '2025'}).click();
  await expect(rows).toHaveCount(12);
});

test('the chosen accounts come along from Trends, and transactions without an exchange rate are named beside the total, and after the list on a phone', async ({
  page,
  bankData,
}) => {
  await page.clock.setFixedTime(OCTOBER_NOW);
  const [current, savings] = lateSavingsHome();
  const [{bankAccounts}] = await Promise.all([
    bankData(withRows(current, paid('2026-09-10', '-45.00', 'Example Store', 'SHOPPING'))),
    bankData(savings),
  ]);
  await page.setViewportSize({width: 1440, height: 900});
  const chosen = chosenAddress([bankAccounts[0].id]);
  await page.goto(`/trends?${chosen}`);
  const groceries = categoryRows(page).filter({hasText: 'Groceries'});
  const amount = (await groceries.getByText(/^€/).first().textContent())!;
  await groceries.getByRole('link').click();
  await expect(page.getByRole('button', {name: 'Accounts, 1 chosen'})).toBeVisible();
  await expect(categorySpent(page).amount).toHaveText(amount);

  await page.goto(`/trends/categories/SHOPPING?span=month&${chosen}`);
  await expect(page.getByText('No Shopping transactions counted in this period.')).toBeVisible();
  const missing = page.getByRole('link', {name: "1 transaction isn't included in EUR totals"});
  await missing.click();
  await expect(page.getByText('Example Travel Shop')).toBeVisible();
  await page.goBack();
  await expect(missing).toBeFocused();
  const beside = await boxOf(categorySpent(page).label);
  expect((await boxOf(missing)).y).toBeLessThan(beside.y + beside.height);

  await page.setViewportSize({width: 390, height: 900});
  await page.goto(`/trends/categories/SHOPPING?${chosen}`);
  const last = page.getByRole('region', {name: 'Transactions'}).getByRole('listitem').last();
  await expect(last).toBeVisible();
  const above = await boxOf(last);
  expect((await boxOf(missing)).y).toBeGreaterThanOrEqual(above.y + above.height);
});

test('merchants and transactions that cannot load say so on their own, and an unknown category opens Trends', async ({
  page,
  bankData,
}) => {
  await bankData(cashFlowBankData());
  await page.clock.setFixedTime(HOME_NOW);
  let failing = true;
  for (const read of ['**/merchants?**', '**/bank-transactions?**'])
    await rateLimited(page, read, {
      body: {statusCode: 429, message: 'Too Many Requests'},
      when: () => failing,
    });
  await page.goto(GROCERIES);
  const merchants = page.getByRole('region', {name: 'Top merchants'});
  const transactions = page.getByRole('region', {name: 'Transactions'});
  await expect(categorySpent(page).amount).toHaveText('€5,500.00');
  await expect(merchants.getByRole('alert')).toContainText("Couldn't load merchants");
  await expect(transactions.getByRole('alert')).toContainText("Couldn't load transactions");
  failing = false;
  await merchants.getByRole('button', {name: 'Try again'}).click();
  await transactions.getByRole('button', {name: 'Try again'}).click();
  await expect(merchants.getByRole('listitem')).toHaveText([
    'Example Market11 transactions€5,500.00',
  ]);
  await expect(transactions.getByRole('listitem')).toHaveCount(11);

  await page.goto(`${GROCERIES}?span=month`);
  await expect(merchants).toContainText('No merchants in this period.');
  await expect(transactions).toContainText('No Groceries transactions in this period.');

  await page.goto('/trends/categories/NO_SUCH');
  await expect(page.getByRole('heading', {level: 1})).toHaveText('Category not found');
  await expect(page.getByRole('main')).toContainText('No category at this address');
  await page.getByRole('link', {name: 'Open Trends'}).click();
  await expect(spent(page).amount).toBeVisible();
});

for (const {width, text, at} of [
  {width: 390, text: 'usual', at: atUsualText},
  {width: 320, text: '150%', at: atLargeText},
  {width: 1000, text: '150%', at: atLargeText},
])
  test(`at ${width}px with ${text} text nothing readable moves while a category's answers arrive one by one`, async ({
    page,
    bankData,
  }) => {
    for (const bank of lateSavingsHome()) await bankData(bank);
    await page.setViewportSize({width, height: 900});
    await page.clock.setFixedTime(OCTOBER_NOW);
    await page.goto(GROCERIES);
    await expectLoaded(page);
    for (const [read, ms] of [
      ['**/bank-transactions/breakdown?**', 200],
      ['**/bank-transactions/spending-pace?**', 400],
      ['**/bank-connections/coverage?**', 700],
      ['**/merchants?**', 900],
      ['**/bank-transactions?**', 1100],
    ] as const)
      await slowReplies(page, read, ms);
    const {amount, region} = categorySpent(page);
    await at(page, async () => {
      await page.reload();
      await expect(amount).toBeVisible();
      const strip = await boxOf(categoryPeriods(page));
      const total = await boxOf(amount);
      const top = await boxOf(region);
      const heading = page.getByRole('heading', {name: 'Transactions', exact: true});
      const below = await boxOf(heading);
      await expectLoaded(page);
      expect(layoutShifts(strip, await boxOf(categoryPeriods(page)))).toEqual([]);
      expect(layoutShifts(total, await boxOf(amount))).toEqual([]);
      expect((await boxOf(region)).y).toBe(top.y);
      expect((await boxOf(heading)).y).toBe(below.y);
    });
  });
