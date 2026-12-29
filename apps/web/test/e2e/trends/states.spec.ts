import type {Account, ReportingCurrency, TestBankDataRequest} from '@wisp/contracts';

import {HOME_NOW, homeBankData, paid} from '../../data/home-bank-data.data';
import {addDataPage, expect, test} from '../../fixtures';
import {
  fulfillJson,
  holdRequests,
  stackSetting,
  transformBankConnections,
} from '../../utils/api-mocks';
import {expectNoHorizontalOverflow, visibleText} from '../../utils/layout';

test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

test('Trends asks for a statement file before there is any data, at 320px', async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 320, height: 700});
  await stackSetting(page, '**/accounts/me', async (route) => {
    const response = await route.fetch();
    const account = (await response.json()) as Account;
    await fulfillJson<Account>(route, {...account, bankSyncEnabled: false}, response);
  });
  await page.goto('/trends');

  await expect(page.getByRole('heading', {name: 'No data yet'})).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.locator('[data-outline]')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await page.getByRole('main').getByRole('button', {name: 'Add a statement'}).click();
  await expect(addDataPage(page).root.getByRole('heading', {name: 'Find your bank'})).toBeVisible();
});

test('a bank’s first fetch shows a message over a sweeping outline until its transactions arrive', async ({
  page,
  bankData,
}) => {
  await bankData({bankName: 'Example Bank', accounts: [{}]});
  let fetched = false;
  await transformBankConnections(page, (connections) =>
    fetched
      ? connections
      : connections.map((connection) => ({
          ...connection,
          lastSyncedAt: null,
          lastSuccessfulSyncAt: null,
          syncStatus: 'RUNNING',
        })),
  );
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/trends');
  await expect(
    page.getByRole('region', {name: 'Example Bank is sending your transactions'}),
  ).toBeVisible();
  await expect(page.locator('[data-outline]').filter({hasText: 'By category'})).toBeVisible();
  await expect(page.getByRole('region', {name: 'Spent in November 2026'})).toHaveCount(0);

  await bankData(homeBankData());
  fetched = true;
  await page.reload();
  await expect(page.getByRole('region', {name: 'Spent in November 2026'})).toContainText('€1,200');
});

for (const {state, data, answer, says} of [
  {
    state: 'a main currency has to be chosen',
    data: {
      accounts: [
        {
          transactions: [
            paid('2026-11-02', '-1200.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
          ],
        },
        {currency: 'USD', transactions: [paid('2026-11-03', '-20.00', 'Example Shop', 'SHOPPING')]},
      ],
    },
    answer: (settings: ReportingCurrency) => settings,
    says: 'Which currency should totals use?',
  },
  {
    state: 'amounts are being converted',
    data: homeBankData(),
    answer: (settings: ReportingCurrency) => ({...settings, recalculating: true}),
    says: 'Recalculating totals in EUR',
  },
] satisfies {
  state: string;
  data: TestBankDataRequest;
  answer: (settings: ReportingCurrency) => ReportingCurrency;
  says: string;
}[])
  test(`while ${state}, Trends says so and shows no figure`, async ({page, bankData}) => {
    await bankData(data);
    const release = await holdRequests(page, '**/reporting-currency', {
      then: async (route) => {
        const response = await route.fetch();
        const settings = (await response.json()) as ReportingCurrency;
        await fulfillJson<ReportingCurrency>(route, answer(settings), response);
      },
    });
    await page.clock.setFixedTime(HOME_NOW);
    try {
      const answered = page.waitForResponse('**/bank-transactions/period-spending?**');
      await page.goto('/trends');
      await (await answered).finished();
      await expect(page.getByRole('region', {name: 'By category'})).toBeVisible();
      await expect(page.getByRole('main')).not.toContainText('1,200');
    } finally {
      release();
    }
    await expect(page.getByRole('heading', {name: says})).toBeVisible();
    expect(await visibleText(page.getByRole('main'))).not.toMatch(/€\d/);
  });

test('accounts without payments and accounts without recent ones get one line each on Home and every Trends view, which open the list of them', async ({
  page,
  bankData,
}) => {
  await bankData(homeBankData());
  await bankData({
    bankName: 'Example Second Bank',
    accounts: ['Savings', 'Holiday', 'Shared'].map((name) => ({name: `Example ${name}`})),
  });
  await bankData({
    statementFiles: true,
    accounts: [
      ['Example Old Card', '2026-08-31'],
      ['Example Joint', '2025-08-20'],
    ].map(([alias, day]) => ({
      alias,
      transactionsFetchedThrough: day,
      importedAt: `${day}T09:00:00.000Z`,
      transactions: [paid(day, '-10.00', 'Example Cinema', 'ENTERTAINMENT')],
    })),
  });
  await page.clock.setFixedTime(HOME_NOW);
  const line = page.getByRole('button', {name: '3 accounts have no data yet.'});
  const oldLine = page.getByRole('button', {name: '2 accounts have no recent data.'});
  for (const path of [
    '/',
    '/trends',
    '/trends?view=income',
    '/trends?view=left-over',
    '/trends?view=balance',
  ]) {
    await page.goto(path);
    await expect(line).toBeVisible();
    await expect(
      page.getByText(/recent data\. Their transactions still count\.$/).filter({visible: true}),
    ).toHaveCount(1);
    await expect(page.getByText(/^Example .+ has no data/).filter({visible: true})).toHaveCount(0);
  }
  await oldLine.click();
  await expect(
    page.getByRole('dialog', {name: '2 accounts have no recent data'}).getByRole('listitem'),
  ).toHaveText(['Example JointNo data after 20 Aug 2025', 'Example Old CardNo data after 31 Aug']);
  await page.keyboard.press('Escape');
  await expect(oldLine).toBeFocused();
  await line.click();
  const list = page.getByRole('dialog', {name: '3 accounts have no data yet'});
  await expect(list.getByRole('listitem')).toHaveText([
    'Example Holiday',
    'Example Savings',
    'Example Shared',
  ]);
  await page.keyboard.press('Escape');
  await expect(line).toBeFocused();
});
