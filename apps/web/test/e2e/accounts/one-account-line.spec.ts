import type {TestBankAccountInput} from '@wisp/contracts';
import {format, parseISO, subDays} from 'date-fns';

import {API_URL, APP_ORIGIN_HEADERS, accountsPage, expect, test} from '../../fixtures';
import {mockBankRefresh} from '../../utils/api-mocks';
import {animationsSettled, boxOf} from '../../utils/layout';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';

const daysAgo = (days: number) => format(subDays(new Date(), days), 'yyyy-MM-dd');
const label = (date: string) =>
  format(parseISO(date), date.startsWith(daysAgo(0).slice(0, 4)) ? 'd MMM' : 'd MMM yyyy');

const SHOWN: TestBankAccountInput = {
  name: 'Example Checking',
  balance: '1000.00',
  transactionsFetchedThrough: daysAgo(20),
  transactions: [{amount: '-10.00', bookingDate: daysAgo(60)}],
};
const PAYMENTS = [
  {amount: '500.00', bookingDate: daysAgo(70)},
  {amount: '-200.00', bookingDate: daysAgo(5)},
];
const HIDDEN: TestBankAccountInput = {
  name: 'Example Savings',
  balance: '300.00',
  hidden: true,
  transactionsFetchedThrough: daysAgo(2),
  transactions: PAYMENTS,
};

test.use({serviceWorkers: 'block', viewport: {width: 1440, height: 900}});

test.beforeEach(async ({page}) => {
  await mockBankRefresh(page);
});

for (const [name, accounts, lastDay] of [
  ['a hidden account whose data goes on longer than the shown ones', [SHOWN, HIDDEN], daysAgo(2)],
  ['a hidden account when every account is hidden', [HIDDEN], daysAgo(2)],
  [
    'an account whose transactions were never fetched completely',
    [SHOWN, {name: 'Example Savings', balance: '300.00', transactions: PAYMENTS}],
    daysAgo(0),
  ],
] satisfies [string, TestBankAccountInput[], string][])
  test(`the details of ${name} draw its own line through its own last known day`, async ({
    page,
    bankData,
  }) => {
    const {bankAccounts} = await bankData({bankName: 'Example Bank', accounts});
    const {panel, ...parts} = accountsPage(page);
    await page.goto(`/accounts?accountId=${bankAccounts[bankAccounts.length - 1].id}`);
    const chart = parts.balanceLine(panel);
    await parts.balanceRange(panel).getByRole('tab', {name: '3 months'}).click();
    await expect(chart).toHaveAccessibleName('Balance at the end of each day');
    await chart.focus();
    await page.keyboard.press('End');
    await expect(parts.readLabel(panel)).toHaveText(`Balance on ${label(lastDay)}`);
    await expect(parts.panelBalance).toHaveText('€300.00');
    await expect(panel.getByText(/ha(s|ve) no data after/)).toHaveCount(0);
  });

test('the details of a hidden account that is far out of date run on faint to today, and its read points name the last covered day', async ({
  page,
  bankData,
}) => {
  const lastDay = daysAgo(50);
  const {bankAccounts} = await bankData({
    bankName: 'Example Bank',
    accounts: [
      {...HIDDEN, transactionsFetchedThrough: lastDay, transactions: PAYMENTS.slice(0, 1)},
    ],
  });
  const {panel, ...parts} = accountsPage(page);
  await page.goto(`/accounts?accountId=${bankAccounts[0].id}`);
  const chart = parts.balanceLine(panel);
  await parts.balanceRange(panel).getByRole('tab', {name: '3 months'}).click();
  await expect(chart).toHaveAccessibleName('Balance at the end of each day');
  await expect(chart.locator('[data-chart-carried]')).toHaveCount(1);
  await chart.focus();
  await page.keyboard.press('End');
  await expect(parts.readLabel(panel)).toHaveText(`Balance on ${label(lastDay)}`);
  await expect(parts.balanceNote(panel)).toHaveText(`No data after ${label(lastDay)}`);
  await expect(parts.panelBalance).toHaveText('€300.00');
});

test('the details of a hidden account show the days missing between two statements when the range starts among them', async ({
  page,
  freshAccount: _account,
}) => {
  const file = (name: string, opening: string, closing: string, days: number[]) =>
    statementFile(
      name,
      camt053({
        opening,
        closing,
        entries: days.map((day) => ({amount: '-10.00', day: daysAgo(day), info: 'Example Shop'})),
      }),
    );
  const {accounts: imported} = await importStatements(page.request, [
    file('before.xml', '920.00', '900.00', [100, 110]),
    file('after.xml', '2420.00', '2400.00', [2, 12]),
  ]);
  const [{id}] = imported;
  const connections = (await (await page.request.get(`${API_URL}/bank-connections`)).json()) as {
    id: string;
    bankAccounts: {id: string}[];
  }[];
  const connection = connections.find(({bankAccounts}) =>
    bankAccounts.some((one) => one.id === id),
  )!;
  const hidden = await page.request.patch(
    `${API_URL}/bank-connections/${connection.id}/accounts/${id}`,
    {data: {isHidden: true}, headers: APP_ORIGIN_HEADERS},
  );
  expect(hidden.status()).toBe(200);

  const {panel, ...parts} = accountsPage(page);
  await page.goto(`/accounts?accountId=${id}`);
  await parts.balanceRange(panel).getByRole('tab', {name: '3 months'}).click();
  const chart = parts.balanceLine(panel);
  await expect(chart).toHaveAccessibleName('Balance at the end of each day');
  await animationsSettled(chart);
  await expect(chart.locator('[data-chart-missing]')).toHaveCount(1);
  const box = await boxOf(chart);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(parts.balanceNote(panel)).toHaveText(/^No balance known for \d/);
  await parts.openTable(panel).click();
  await expect(parts.balanceTable.getByText('Not known').first()).toBeVisible();
});
