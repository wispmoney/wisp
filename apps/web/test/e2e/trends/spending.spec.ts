import type {Locator} from '@playwright/test';
import type {ErrorResponse} from '@wisp/contracts';

import {
  HOME_NOW,
  cashFlowBankData,
  cashFlowRows,
  paid,
  startingOn,
} from '../../data/home-bank-data.data';
import {withRows, withTripInMarch} from '../../data/spending-bank-data.data';
import {expect, test} from '../../fixtures';
import {
  TOO_MANY_REQUESTS,
  errorReply,
  fulfillJson,
  holdRequests,
  rateLimited,
  staggerHome,
} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  setTextSize,
  wordsUnder,
} from '../../utils/layout';
import {movedPlaces, recordPlaces} from '../../utils/placed';
import {countAfterToasts} from '../../utils/toasts';
import {
  byCategory,
  byMerchant,
  byTag,
  categoryPeriods,
  categorySpent,
  chooseDays,
  choosePeriod,
  compareWith,
  expectSpent,
  spentFigure as figure,
  groupBy,
  listedDates,
  openTrends,
  pickComparison,
  categoryRows as rows,
  showTab,
  shownPeriod,
  spent,
  startMonthOn,
} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

test('stepping back month by month puts each month in the address with its spending and categories', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openTrends(page, bankData, cashFlowBankData(), '/trends');

  await expect(showTab(page, 'Spending')).toHaveAttribute('aria-selected', 'true');
  await expectSpent(page, 'Spent so far, to 5 Nov', '€1,200.00', 'Same as usual Usual €1,200.00');
  await expect(page.getByRole('button', {name: 'Next month'})).toBeDisabled();

  const previous = page.getByRole('button', {name: 'Previous month'});
  await previous.click();
  await expect(page).toHaveURL('/trends?period=2026-10-01');
  await expectSpent(page, 'Spent', '€2,000.00', 'Same as usual Usual €2,000.00');
  for (let step = 0; step < 7; step++) await previous.click();
  await expect(page).toHaveURL('/trends?period=2026-03-01');
  await expectSpent(page, 'Spent', '€3,500.00', '€1,500.00 more than usual Usual €2,000.00');
  await expect(rows(page)).toHaveText([
    'Travel43%€1,500.00New',
    'Housing and utilities34%€1,200.00',
    'Groceries14%€500.00',
    'Shopping6%€200.00',
    'Transportation2%€60.00',
    'Entertainment1%€30.00',
    'Health and fitness<1%€10.00',
  ]);
});

test('the next month, a changed comparison and an opened category each stay in the address, and Back returns through them', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openTrends(page, bankData, cashFlowBankData(), '/trends?period=2026-03-01');

  const {delta} = spent(page);
  await page.getByRole('button', {name: 'Next month'}).click();
  await expect(shownPeriod(page, 'April 2026')).toBeVisible();
  await pickComparison(page, 'Previous month');
  await expect(delta).toHaveText('€1,500.00 less than March March €3,500.00');
  await pickComparison(page, 'Same month last year');
  await expect(page).toHaveURL('/trends?period=2026-04-01&compare=lastYear');
  await expect(delta).toHaveText('Same as April 2025 April 2025 €2,000.00');

  await rows(page).filter({hasText: 'Groceries'}).getByRole('link').click();
  await expect(page).toHaveURL('/trends/categories/GROCERIES?period=2026-04-01&compare=lastYear');
  await expect(categoryPeriods(page).getByRole('tab').first()).toHaveText('April 2026');
  await expect(categoryPeriods(page).getByRole('tab', {selected: true})).toHaveText('April 2026');
  await expect(categorySpent(page).amount).toHaveText('€500.00');

  await page.goBack();
  await expect(delta).toContainText('Same as April 2025');
  await expect(rows(page).filter({hasText: 'Groceries'}).getByRole('link')).toBeFocused();
  await page.goBack();
  await expect(compareWith(page)).toHaveText('March');
  await page.goBack();
  await expect(compareWith(page)).toHaveText('usual');
  for (const text of [atUsualText, atLargeText])
    await text(page, async () => expect(await wordsUnder(compareWith(page))).toEqual([]));
  await page.goBack();
  await expect(page).toHaveURL('/trends?period=2026-03-01');
  await expect(delta).toContainText('€1,500.00 more than usual');
});

const MANY = {
  HOUSING_AND_UTILITIES: 1200,
  GROCERIES: 500,
  SHOPPING: 200,
  EATING_OUT: 100,
  PERSONAL_CARE: 15,
};
const manyCategories = (month: string) => {
  if (month === '2026-11') return {HOUSING_AND_UTILITIES: 1200};
  return month === '2026-10'
    ? {HOUSING_AND_UTILITIES: 1300, GROCERIES: 800, EATING_OUT: 60, PERSONAL_CARE: 23, REFUND: -40}
    : {...MANY};
};

test('categories stand by amount with a share and any change worth naming, without those nothing was spent in', async ({
  page,
  bankData,
}) => {
  await openTrends(
    page,
    bankData,
    cashFlowBankData({spending: manyCategories}),
    '/trends?period=2026-10-01',
  );
  await expect(rows(page)).toHaveText([
    'Housing and utilities60%€1,300.00',
    'Groceries37%€800.00€300.00 more than usual',
    'Eating out3%€60.00€40.00 less than usual',
    'Personal care1%€23.00',
    'Refund-€40.00',
  ]);
});

test('the period chooser opens a week, a quarter and own days, each with the comparisons it has', async ({
  page,
  bankData,
}) => {
  await openTrends(page, bankData, cashFlowBankData(), '/trends?period=2026-03-01');
  await expect(spent(page).amount).toHaveText('€3,500.00');

  await choosePeriod(page, 'Quarter');
  await expect(page).toHaveURL('/trends?period=2026-01-01&interval=quarter');
  await expectSpent(page, 'Spent', '€7,500.00', '€1,500.00 more than usual Usual €6,000.00');
  await compareWith(page).click();
  await expect(page.getByRole('menuitemradio')).toHaveText([
    'Usual quarter',
    'Previous quarter',
    'Same quarter last year',
  ]);
  await page.getByRole('menuitemradio', {name: 'Previous quarter'}).click();
  await expect(spent(page).delta).toContainText('€1,500.00 more than 1 Oct – 31 Dec 2025');
  await page.getByRole('button', {name: 'Previous quarter'}).click();
  await expect(shownPeriod(page, '1 Oct – 31 Dec 2025')).toBeVisible();
  await expect(spent(page).amount).toHaveText('€6,000.00');

  await chooseDays(page, '2026-03-05', '2026-03-20');
  await expect(page).toHaveURL(
    '/trends?period=2026-03-05&interval=custom&compare=previous&to=2026-03-20',
  );
  await expectSpent(
    page,
    'Spent',
    '€2,290.00',
    '€1,050.00 more than 17 Feb – 4 Mar 17 Feb – 4 Mar €1,240.00',
  );
  await expect(compareWith(page)).toHaveCount(0);
  await expect(rows(page).filter({hasText: 'Groceries'})).toHaveText(
    'Groceries22%€500.00€500.00 more than 17 Feb – 4 Mar',
  );
  const range = page.getByRole('link', {name: 'Every transaction, 5 – 20 Mar'});
  expect(await listedDates(page, () => range.click())).toEqual(['2026-03-05', '2026-03-20']);
  await page.goBack();
  await expect(range).toBeFocused();
  const groceries = rows(page).filter({hasText: 'Groceries'}).getByRole('link');
  expect(await listedDates(page, () => groceries.click())).toEqual(['2026-03-05', '2026-03-20']);
});

test('a difference names its comparison, shortens as a whole, and takes a line of its own before anything is cut', async ({
  page,
  bankData,
}) => {
  const data = withRows(
    cashFlowBankData(),
    paid('2025-12-20', '-50.00', 'Example Clinic', 'HEALTH'),
    paid('2026-01-20', '-550.00', 'Example Clinic', 'HEALTH'),
    paid('2025-12-20', '-10.00', 'Example Airline', 'TRAVEL'),
    paid('2026-01-20', '-123456799.01', 'Example Airline', 'TRAVEL'),
    paid('2025-12-20', '-10.00', 'Example Furniture', 'SHOPPING'),
    paid('2026-01-20', '-98765432319.87', 'Example Furniture', 'SHOPPING'),
  );
  await page.setViewportSize({width: 1440, height: 900});
  await openTrends(
    page,
    bankData,
    data,
    '/trends?period=2026-01-13&interval=custom&compare=previous&to=2026-02-08',
  );
  const usual = rows(page).filter({hasText: 'Health'});
  const large = rows(page).filter({hasText: 'Travel'});
  const largest = rows(page).filter({hasText: 'Shopping'});
  const words = (row: Locator) => row.locator('[data-shown]');
  const isBelowShare = async (row: Locator) => {
    const share = await boxOf(row.getByText(/^(<1|\d+)%$/));
    return (await boxOf(words(row))).y >= share.y + share.height;
  };
  const expectShort = async () => {
    await expect(words(usual)).toHaveText('€500.00 more');
    await expect(words(large)).toHaveText('€123,456,789.01 more');
    await expect(words(largest)).toHaveText('€98,765,432,109.87 more');
    expect(await isBelowShare(usual)).toBe(false);
  };
  await expect(words(usual)).toHaveText('€500.00 more than 17 Dec 2025 – 12 Jan 2026');
  for (const width of [390, 320]) {
    await page.setViewportSize({width, height: 900});
    await expectLoaded(page);
    await expectShort();
    await expect(usual.getByRole('link')).toHaveAccessibleName(
      /€560\.00 €500\.00 more than 17 Dec 2025 – 12 Jan 2026$/,
    );
  }
  await atLargeText(page, async () => {
    await expectShort();
    expect(await isBelowShare(largest)).toBe(true);
    const {height} = await boxOf(words(usual));
    for (const row of [large, largest]) {
      expect((await boxOf(words(row))).height).toBe(height);
      expect(await words(row).evaluate((line) => line.scrollWidth - line.clientWidth)).toBe(0);
    }
  });
});

test('a day is read on the line and in the table, and Back from its transactions returns to it', async ({
  page,
  bankData,
}) => {
  await openTrends(page, bankData, cashFlowBankData(), '/trends?period=2026-03-01');
  const {amount, chart, delta, label} = spent(page);
  await expect(amount).toHaveText('€3,500.00');
  await chart.focus();
  await page.keyboard.press('Home');
  for (let day = 1; day < 12; day++) await page.keyboard.press('ArrowRight');
  await expect(label).toHaveText('Spent, to 12 Mar');
  await expect(amount).toHaveText('€3,460.00');
  await expect(delta).toHaveText('€1,500.00 more than usual Usual €1,960.00');
  expect(await listedDates(page, () => page.keyboard.press('Enter'))).toEqual([
    '2026-03-01',
    '2026-03-12',
  ]);
  await page.goBack();
  await expect(label).toHaveText('Spent, to 12 Mar');
  await expect(chart).toBeFocused();
  await page.getByRole('button', {name: 'Day by day'}).click();
  const row = page.getByRole('row', {name: /^12 Mar/});
  await expect(row).toContainText('€3,460.00');
  const other = page.getByRole('row', {name: /^10 Mar/});
  await other.getByRole('link').last().click();
  await expect(page).toHaveURL(/\/transactions\?/);
  await page.goBack();
  await expect(label).toHaveText('Spent, to 10 Mar');
  await expect(page.getByRole('button', {name: 'Day by day'})).toBeFocused();
  await page.getByRole('button', {name: 'Day by day'}).click();
  await page
    .getByRole('row', {name: /^31 Mar/})
    .getByRole('link')
    .last()
    .click();
  await expect(page).toHaveURL(/\/transactions\?/);
  await page.goBack();
  await expect(label).toHaveText('Spent');
  await expect(page).not.toHaveURL(/[?&]day=/);
});

test('Back from every link on the page returns to the picked day, and a day put away stays away', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  const data = withRows(cashFlowBankData(), {
    ...paid('2026-03-14', '-30.00', 'Example Travel Shop', 'SHOPPING'),
    currency: 'CHF',
  });
  await openTrends(page, bankData, data, '/trends?period=2026-03-01');
  const {chart, label} = spent(page);
  const pick = async (key: 'Home' | 'ArrowRight') => {
    await chart.focus();
    await page.keyboard.press(key);
  };
  await expect(label).toHaveText('Spent');
  await pick('Home');
  await expect(label).toHaveText('Spent, to 1 Mar');
  for (const link of [
    rows(page).filter({hasText: 'Groceries'}).getByRole('link'),
    page.getByRole('link', {name: "1 transaction isn't included in EUR totals"}),
    page.getByRole('link', {name: 'Every transaction in March'}),
  ]) {
    await link.click();
    await expect(shownPeriod(page, 'March 2026')).toHaveCount(0);
    await page.goBack();
    await expect(label).toHaveText('Spent, to 1 Mar');
    await expect(link).toBeFocused();
  }

  await pick('ArrowRight');
  await expect(label).toHaveText('Spent, to 2 Mar');
  await expect(page).toHaveURL('/trends?period=2026-03-01&day=2026-03-02');
  await page.getByRole('link', {name: 'Every transaction in March'}).click();
  await page.goBack();
  await expect(label).toHaveText('Spent, to 2 Mar');
  await page.getByRole('button', {name: 'Reset'}).click();
  await expect(label).toHaveText('Spent');
  await expect(page).toHaveURL('/trends?period=2026-03-01');
  await page.getByRole('link', {name: 'Every transaction in March'}).click();
  await page.goBack();
  await expect(shownPeriod(page, 'March 2026')).toBeVisible();
  await expect(label).toHaveText('Spent');
});

test('Back from another period, other accounts and the other tab returns to the picked day', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  const data = cashFlowBankData();
  data.accounts.push({
    alias: 'Example Savings',
    transactionsFetchedThrough: '2026-11-05',
    transactions: [paid('2025-01-02', '-1.00', 'Example Kiosk', 'EATING_OUT')],
  });
  await openTrends(page, bankData, data, '/trends?period=2026-03-01');
  const {chart, label} = spent(page);
  await expect(label).toHaveText('Spent');
  const box = await boxOf(chart);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x, box.y + box.height / 2, {steps: 5});
  await page.mouse.up();
  await expect(label).toHaveText('Spent, to 1 Mar');

  await page.getByRole('button', {name: 'Next month'}).click();
  await expect(label).toHaveText('Spent');
  await page.goBack();
  await expect(label).toHaveText('Spent, to 1 Mar');

  await page.getByRole('button', {name: 'Accounts, all'}).click();
  const accounts = page.getByRole('dialog', {name: 'Accounts'});
  await accounts.getByRole('button', {name: /^Example Savings/}).click();
  await accounts.getByRole('button', {name: /^Show/}).click();
  await expect(page.getByRole('button', {name: 'Accounts, 1 chosen'})).toBeVisible();
  await expect(label).toHaveText('Spent');
  await page.goBack();
  await expect(label).toHaveText('Spent, to 1 Mar');
});

test('a finished month is compared with the whole of the month before, whichever is longer, and an earlier day with the same day', async ({
  page,
  bankData,
}) => {
  const data = withRows(
    cashFlowBankData(),
    paid('2026-03-31', '-100.00', 'Example Store', 'SHOPPING'),
    paid('2026-04-30', '-30.00', 'Example Store', 'SHOPPING'),
  );
  await openTrends(page, bankData, data, '/trends?period=2026-04-01&compare=previous');
  const {amount, chart, delta} = spent(page);
  await expect(amount).toHaveText('€2,030.00');
  await expect(delta).toHaveText('€1,570.00 less than March March €3,600.00');
  await expect(rows(page).filter({hasText: 'Shopping'})).toHaveText(
    /^Shopping.*€230\.00€70\.00 less than March$/,
  );
  await chart.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(amount).toHaveText('€2,000.00');
  await expect(delta).toHaveText('€1,500.00 less than March March €3,500.00');

  await page.getByRole('button', {name: 'Previous month'}).click();
  await expect(delta).toHaveText('€1,600.00 more than February February €2,000.00');
  await expect(amount).toHaveText('€3,600.00');
});

test('a month whose data stops early counts the same days on a category’s page', async ({
  page,
  bankData,
}) => {
  const data = cashFlowBankData({
    through: '2026-10-20',
    spending: (month) =>
      month === '2026-10' ? {HOUSING_AND_UTILITIES: 1200, GROCERIES: 30} : {GROCERIES: 500},
  });
  await openTrends(
    page,
    bankData,
    withRows(data, paid('2026-10-25', '-10.00', 'Example Market', 'GROCERIES')),
    '/trends?period=2026-10-01',
  );
  const row = rows(page).filter({hasText: 'Groceries'});
  await expect(row).toContainText('€30.00');

  expect(await listedDates(page, () => row.getByRole('link').click())).toEqual([
    '2026-10-01',
    '2026-10-20',
  ]);
  await expect(categorySpent(page).label).toHaveText('Spent so far, to 20 Oct');
  await expect(categorySpent(page).amount).toHaveText('€30.00');
});

test('a category’s page shows no total while the days its period counts are unknown, and says when there are none', async ({
  page,
  bankData,
}) => {
  await bankData(cashFlowBankData({through: '2026-09-20'}));
  await page.clock.setFixedTime(HOME_NOW);
  let failing = true;
  await rateLimited(page, '**/bank-transactions/spending-pace?**', {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: () => failing,
  });
  await page.goto('/trends/categories/GROCERIES?period=2026-10-01');
  const main = page.getByRole('main');
  await expect(main.getByRole('alert')).toContainText("Couldn't load this category");
  expect(await countAfterToasts(page, page.getByText("Couldn't load this category"))).toBe(1);
  await expect(categorySpent(page).amount).toHaveCount(0);

  failing = false;
  await main.getByRole('button', {name: 'Try again'}).click();
  await expect(page.getByRole('region', {name: 'No data for October 2026 yet'})).toContainText(
    'Your data ends on 20 September 2026.',
  );
  await expect(categorySpent(page).amount).toHaveCount(0);
  await categoryPeriods(page).getByRole('tab', {name: '12 months'}).click();
  await expect(categorySpent(page).amount).toContainText('€');
});

test('files imported without a balance keep every month and year of their transactions', async ({
  page,
  bankData,
}) => {
  const {accounts} = cashFlowBankData();
  const data = {
    statementFiles: true,
    syncedAt: '2026-11-05T11:00:00.000Z',
    accounts: accounts.map(({balance: _balance, ...account}) => account),
  };
  await openTrends(page, bankData, data, '/trends?period=2025-01-01');
  const previous = page.getByRole('button', {name: 'Previous month'});
  await previous.click();
  await expect(page).toHaveURL('/trends?period=2024-12-01');
  await expect(previous).toBeDisabled();
  await showTab(page, 'Balance').click();
  await expect(page.getByRole('region', {name: 'Balance in December 2024'})).toContainText(
    'No balance for December 2024 yet',
  );

  await page.goto('/trends/categories/GROCERIES?interval=year&period=2025-01-01');
  await expect(categoryPeriods(page).getByRole('tab', {selected: true})).toHaveText('2025');
  await expect(categorySpent(page).amount).toHaveText('€6,000.00');
  await expect(categorySpent(page).average).toHaveText('Average month €500.00');
});

test('a year adds up its months, compares through the same day, and opens its categories for the year', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openTrends(
    page,
    bankData,
    cashFlowBankData(),
    '/trends?period=2025-08-01&compare=lastYear',
  );
  const {delta} = spent(page);
  await expect(delta).toHaveText('Not enough history to compare with August 2024');
  await expect(rows(page).first()).toHaveText('Housing and utilities60%€1,200.00');

  await choosePeriod(page, 'Year');
  await expect(page).toHaveURL('/trends?period=2025-01-01&compare=lastYear&interval=year');
  await expect(compareWith(page)).toHaveText('usual');
  await page.getByRole('button', {name: 'Next year'}).click();
  await expectSpent(
    page,
    'Spent so far, to 5 Nov',
    '€22,700.00',
    'Not enough history to compare with usual',
  );
  await compareWith(page).click();
  await expect(page.getByRole('menuitemradio')).toHaveText(['Usual year', 'Previous year']);
  await page.getByRole('menuitemradio', {name: 'Previous year'}).click();
  await expect(delta).toHaveText('€1,500.00 more than 2025 2025 €21,200.00');
  await rows(page).filter({hasText: 'Travel'}).getByRole('link').click();
  await expect(page).toHaveURL(
    '/trends/categories/TRAVEL?interval=year&period=2026-01-01&compare=previous',
  );
  await expect(categorySpent(page).amount).toHaveText('€1,500.00');
  await expect(categorySpent(page).average).toHaveText('Average month €150.00');
});

test('months follow the day the owner’s month starts on, in every figure and list', async ({
  page,
  bankData,
}) => {
  await startMonthOn(page, 10);
  await openTrends(page, bankData, cashFlowBankData(), '/trends?period=2026-03-10');
  await expect(shownPeriod(page, '10 Mar – 9 Apr')).toBeVisible();
  const every = page.getByRole('link', {name: 'Every transaction, 10 Mar – 9 Apr'});
  expect(await listedDates(page, () => every.click())).toEqual(['2026-03-10', '2026-04-09']);
  await page.goBack();
  await page.getByRole('button', {name: 'Previous month'}).click();
  await expect(shownPeriod(page, '10 Feb – 9 Mar')).toBeVisible();
});

test('when the owner’s month starts on another day, a category counts, draws and opens those months', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await startMonthOn(page, 25);
  await openTrends(page, bankData, cashFlowBankData(), '/trends?period=2026-03-25');
  const groceries = rows(page).filter({hasText: 'Groceries'});
  await expect(groceries).toContainText('€500.00');
  await groceries.getByRole('link').click();
  await expect(categoryPeriods(page).getByRole('tab', {selected: true})).toHaveText(
    '25 Mar – 24 Apr',
  );
  await expect(categorySpent(page).amount).toHaveText('€500.00');

  await categoryPeriods(page).getByRole('tab', {name: '12 months'}).click();
  await expect(categorySpent(page).average).toHaveText('Average month €500.00');
  const {bars} = categorySpent(page);
  await bars.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(bars).toHaveAttribute('aria-valuetext', /^25 Sep – 24 Oct, Spent €500\.00/);
  await page.getByRole('link', {name: /^Open in Trends/}).click();
  await expect(shownPeriod(page, '25 Sep – 24 Oct')).toBeVisible();
  await expect(groceries).toContainText('€500.00');
});

test('a period before the data says when the data starts', async ({page, bankData}) => {
  await openTrends(page, bankData, cashFlowBankData(), '/trends?period=2024-11-01');
  await expect(page.getByRole('region', {name: 'No data for November 2024'})).toContainText(
    'Your data starts on 1 December 2024.',
  );
  await expect(page.getByRole('button', {name: 'Previous month'})).toBeDisabled();
  await expect(byCategory(page)).toHaveCount(0);
  await page.getByRole('button', {name: 'Next month'}).click();
  await expect(shownPeriod(page, 'December 2024')).toBeVisible();
  await expect(figure(page)).toContainText('€');
  await expect(page.getByRole('button', {name: 'Previous month'})).toBeDisabled();
});

function withoutAugust() {
  const rows = cashFlowRows({through: '2026-10-28'});
  return {
    syncedAt: '2026-10-28T11:00:00.000Z',
    accounts: [
      {
        transactionsFetchedThrough: '2026-07-31',
        transactions: rows.filter(({bookingDate}) => bookingDate! < '2026-08-01'),
      },
      {transactionsFetchedThrough: '2026-10-28', transactions: startingOn('2026-09-02', rows)},
    ],
  };
}

test('a period after the data or in a gap between accounts says the data doesn’t cover it', async ({
  page,
  bankData,
}) => {
  await bankData(withoutAugust());
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/trends');
  await expect(page.getByRole('region', {name: 'No data for November 2026 yet'})).toContainText(
    'Your data ends on 28 October 2026.',
  );
  await page.goto('/trends?period=2026-08-01');
  await expect(page.getByRole('region', {name: 'No data for August 2026'})).toContainText(
    "Your data doesn't cover these days.",
  );
});

for (const {width, text} of [
  {width: 390, text: '100%'},
  {width: 390, text: '150%'},
  {width: 1440, text: '100%'},
])
  test(`at ${width}px and ${text} text a first visit to a month without data shows its message once, below the note on an old account`, async ({
    page,
    bankData,
  }) => {
    await bankData(withoutAugust());
    await setTextSize(page, text);
    await page.setViewportSize({width, height: 900});
    await page.clock.install({time: HOME_NOW});
    await recordPlaces(page);
    (
      await staggerHome(page, [
        ['**/bank-transactions/period-spending?**', 100],
        ['**/bank-connections/coverage?**', 600],
        ['**/bank-transactions/spending-pace?**', 900],
      ])
    ).release();
    await page.goto('/trends?period=2026-08-01');
    await expect(page.getByRole('main')).toContainText('no data after 31 Jul');
    await expect(page.getByRole('region', {name: 'No data for August 2026'})).toBeVisible();
    await expectLoaded(page);
    expect(await movedPlaces(page)).toEqual([]);
  });

for (const {address, shows} of [
  {address: '?period=6m', shows: 'November 2026'},
  {address: '?period=2026-03', shows: 'November 2026'},
  {address: '?period=2025', shows: 'November 2026'},
  {address: '?period=12m&view=table', shows: 'November 2026'},
  {address: '?period=all&merchants=all', shows: 'November 2026'},
  {address: '?period=2027-02-01', shows: 'November 2026'},
  {address: '?interval=year&period=2025-01-01', shows: '2025'},
])
  test(`the address ${address} opens ${shows}`, async ({page, bankData}) => {
    await openTrends(page, bankData, cashFlowBankData(), `/trends${address}`);
    await expect(shownPeriod(page, shows)).toBeVisible();
    await expect(page.getByRole('region', {name: `Spent in ${shows}`})).toContainText('€');
    await expect(rows(page).first()).toContainText('Housing and utilities');
  });

for (const {width, period} of [
  {width: 1440, period: 'span=12m'},
  {width: 390, period: 'span=12m'},
  {width: 390, period: 'period=2026-03-01'},
])
  test(`at ${width}px nothing above a category’s lists moves while its page with ${period} loads`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await bankData(cashFlowBankData());
    await page.clock.setFixedTime(HOME_NOW);
    const transactions = page.getByRole('region', {name: 'Transactions'});
    const places = async () => {
      const {y, height} = await boxOf(categorySpent(page).region);
      return [y, y + height].map(Math.round);
    };
    const release = await holdRequests(
      page,
      /\/bank-transactions(\/(spending-pace|balance-trend|breakdown))?\?/,
    );
    try {
      await page.goto(`/trends/categories/GROCERIES?${period}`);
      await expect(categorySpent(page).region).toContainText('Spent');
      await expect(categorySpent(page).amount).toHaveCount(0);
      const loading = await places();
      release();
      await expect(transactions.getByRole('listitem').first()).toBeVisible();
      await expectLoaded(page);
      expect(await places()).toEqual(loading);
    } finally {
      release();
    }
  });

test('spending that fails to load leaves the controls, merchants and tags, and Try again fills it in', async ({
  page,
  bankData,
}) => {
  await bankData(withTripInMarch());
  await page.clock.setFixedTime(HOME_NOW);
  let failing = true;
  for (const read of ['spending-pace', 'period-spending'])
    await rateLimited(page, `**/bank-transactions/${read}?**`, {
      body: {statusCode: 429, message: 'Too Many Requests'},
      when: () => failing,
    });
  await page.goto('/trends?period=2026-10-01');
  await expect(page.getByRole('alert')).toContainText("Couldn't load your spending");
  expect(await countAfterToasts(page, page.getByText("Couldn't load your spending"))).toBe(1);
  await expect(page.getByRole('button', {name: 'Next month'})).toBeEnabled();
  await expect(byCategory(page)).toContainText('Your categories appear once your spending loads.');
  await groupBy(page, 'Merchant').click();
  await expect(byMerchant(page)).toContainText('Example Landlord');
  await groupBy(page, 'Tag').click();
  await expect(byTag(page)).toContainText('No tagged spending in this period.');
  await groupBy(page, 'Category').click();
  failing = false;
  await page.getByRole('button', {name: 'Try again'}).click();
  await expect(figure(page)).toContainText('€2,000');
});

for (const width of [390, 1440])
  test(`at ${width}px, when only the total fails, what follows keeps its place until Try again fills it in`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    let failing = true;
    await rateLimited(page, '**/bank-transactions/spending-pace?**', {
      body: {statusCode: 429, message: 'Too Many Requests'},
      when: () => failing,
    });
    const data = withRows(
      cashFlowBankData(),
      paid('2026-03-20', '-900.00', 'Example Desk', 'SHOPPING'),
    );
    await openTrends(page, bankData, data, '/trends?period=2026-03-01');
    await expect(figure(page).getByRole('alert')).toContainText("Couldn't load your spending");
    const below = page.getByRole('link', {name: 'Every transaction in March'});
    await expect(below).toBeVisible();
    await expectLoaded(page);
    const {y} = await boxOf(below);
    failing = false;
    await page.getByRole('button', {name: 'Try again'}).click();
    await expect(spent(page).amount).toBeVisible();
    await expect(figure(page).getByRole('alert')).toHaveCount(0);
    expect((await boxOf(below)).y).toBeCloseTo(y, 0);
  });

test('a category whose months are rate-limited while its period fails says how long to wait', async ({
  page,
  bankData,
}) => {
  test.slow();
  await bankData(cashFlowBankData());
  await page.clock.setFixedTime(HOME_NOW);
  let serverErrors = 0;
  const releaseBreakdown = await holdRequests(page, '**/bank-transactions/breakdown?**', {
    then: (route) => fulfillJson<ErrorResponse>(route, TOO_MANY_REQUESTS, 429),
  });
  page.on('request', (request) => {
    if (request.url().includes('/bank-transactions/spending-pace?') && ++serverErrors === 4)
      releaseBreakdown();
  });
  await errorReply(page, '**/bank-transactions/spending-pace?**', {
    body: {statusCode: 500, message: 'Synthetic server error'},
  });
  await page.goto('/trends/categories/GROCERIES');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    "Couldn't load this categoryToo many requests. Try again in about 30 seconds.",
    {timeout: 15_000},
  );
  expect(await countAfterToasts(page, page.getByText("Couldn't load this category"))).toBe(1);
});

test('an address that groups by tag opens categories for an owner without tags', async ({
  page,
  bankData,
}) => {
  await openTrends(page, bankData, cashFlowBankData(), '/trends?by=tag');
  await expect(rows(page).first()).toContainText('Housing and utilities');
  await expect(groupBy(page, 'Category')).toHaveAttribute('aria-selected', 'true');
  await expect(groupBy(page, 'Tag')).toHaveCount(0);
});

test('Tag is offered while the tags can’t be read, also when there were none before', async ({
  page,
  bankData,
}) => {
  await bankData(cashFlowBankData());
  await page.clock.setFixedTime(HOME_NOW);
  let failing = true;
  await rateLimited(page, '**/tags', {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: () => failing,
  });
  await page.goto('/trends');
  await expect(groupBy(page, 'Tag')).toBeVisible();
  failing = false;
  await page.reload();
  await expect(groupBy(page, 'Category')).toBeVisible();
  await expect(groupBy(page, 'Tag')).toHaveCount(0);
  failing = true;
  await page.goto('/trends?by=tag');
  await expect(groupBy(page, 'Tag')).toBeVisible();
  const askedAgain = await holdRequests(page, '**/tags');
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(() => askedAgain.held.length).toBe(1);
    await nextFrames(page);
    await expect(groupBy(page, 'Tag')).toBeVisible();
    await expect(byTag(page)).toBeVisible();
  } finally {
    askedAgain();
  }
});
