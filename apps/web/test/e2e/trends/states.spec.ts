import type {Account, ReportingCurrency, TestBankDataRequest} from '@wisp/contracts';

import {HOME_NOW, homeBankData, paid} from '../../data/home-bank-data.data';
import {addDataSheet, expect, test} from '../../fixtures';
import {
  fulfillJson,
  holdRequests,
  stackSetting,
  transformBankConnections,
} from '../../utils/api-mocks';
import {expectNoHorizontalOverflow} from '../../utils/layout';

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

  await expect(
    page.getByRole('heading', {name: 'See where your money goes, from one bank statement'}),
  ).toBeVisible();
  await expect(page.getByText(/sync|Connect/)).toHaveCount(0);
  const fillsIn = page.getByRole('region', {name: 'What fills in here'}).getByRole('listitem');
  await expect(fillsIn).toHaveCount(3);
  await expect(fillsIn.first()).toHaveText('Spending by categoryFor any period you choose');
  await expectNoHorizontalOverflow(page);
  await page.getByRole('main').getByRole('button', {name: 'Choose your bank'}).click();
  await expect(
    addDataSheet(page).root.getByRole('heading', {name: 'Which bank is the file from?'}),
  ).toBeVisible();
});

test('a bank’s first fetch shows a message over still rows until its transactions arrive', async ({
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
  await expect(page.getByRole('region', {name: 'Your data is on its way'})).toContainText(
    'Example Bank is sending your transactions.',
  );
  await expect(page.getByRole('region', {name: 'By category'})).toBeVisible();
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
    await expect(page.getByRole('main')).not.toContainText(/€\d/);
  });
