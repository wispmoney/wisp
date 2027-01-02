import type {Page} from '@playwright/test';
import type {TestBankAccountInput} from '@wisp/contracts';

import {monthsBetween, paid} from '../../data/home-bank-data.data';
import {API_URL, accountsPage, expect, test} from '../../fixtures';
import {holdRequests, mockBankRefresh, rateLimited} from '../../utils/api-mocks';
import {
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  layoutShifts,
  setTextSize,
} from '../../utils/layout';
import {
  camt053,
  importStatements,
  nameNewAccounts,
  statementFile,
} from '../../utils/statement-files';
import {type BankData, lackRateOn, reportPlaces, viewed} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const ADDED = '2026-12-28';
const SAVINGS = {
  alias: 'Savings',
  balance: '900.00',
  syncCoveredFrom: '2026-12-21',
  syncCoveredThrough: ADDED,
};

const everyday = (): TestBankAccountInput => ({
  alias: 'Everyday',
  balance: '100.00',
  transactionsFetchedThrough: ADDED,
  transactions: monthsBetween('2024-12', '2026-12').flatMap((month) => [
    paid(`${month}-01`, '40.00', 'Example Employer', 'INCOME'),
    paid(`${month}-15`, '-38.00', 'Example Market', 'GROCERIES'),
  ]),
});

async function addTo(page: Page, bankData: BankData, ...added: TestBankAccountInput[]) {
  await mockBankRefresh(page);
  await page.clock.setFixedTime(new Date(`${ADDED}T12:00:00.000Z`));
  await bankData({bankName: 'Example Bank', accounts: [everyday()]});
  await bankData({bankName: 'Example Savings Bank', accounts: added});
}

const note = 'Savings counts from 28 Dec';

async function whileLoading<Places>(page: Page, address: string, places: () => Promise<Places>) {
  const release = await holdRequests(page, `${API_URL}/bank-transactions/balance-trend?**`);
  try {
    await page.goto(address);
    await expect(accountsPage(page).bank('Example Bank')).toBeVisible();
    return await places();
  } finally {
    release();
  }
}

for (const width of [390, 1440])
  test(`at ${width}px savings added to two years of history keep the line before them on Accounts, which says from when they count and never that money came in`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await addTo(page, bankData, SAVINGS);
    const {total, balanceLine, balanceRange, balanceNote, readLabel, totalFigure, ...accounts} =
      accountsPage(page);

    const places = () => Promise.all([boxOf(total), boxOf(accounts.bank('Example Bank'))]);
    const loading = await whileLoading(page, '/accounts?range=3m', places);
    await expect(total.getByText(note).filter({visible: true})).toBeVisible();
    await expectLoaded(page);
    expect(layoutShifts(loading, await places())).toEqual([]);
    await balanceLine(total).press('ArrowLeft');
    await expect(readLabel(total)).toHaveText('Total balance on 27 Dec');
    await expect(totalFigure).toHaveText('€100.00');
    await accounts.openTable(total).click();
    const row = (name: RegExp) => accounts.balanceTable.getByRole('row', {name});
    await expect(row(/^28 Dec so far/)).toHaveText(/€1,000\.00$/);
    await expect(row(/^27 Dec/)).toHaveText(/€100\.00€0\.00$/);
    await expect(accounts.balanceTable).not.toContainText('900');
    await page.keyboard.press('Escape');
    await balanceRange(total).getByRole('tab', {name: 'All time'}).click();
    await expect(total.getByText(note).filter({visible: true})).toBeVisible();
    await expect(balanceNote(total)).toHaveCount(0);
  });

const LONG_NAME = 'Voorbeeldhuishoudspaarrekeningzonderenkelespatieofkoppelteken';

for (const {what, added, noted} of [
  {
    what: 'an account added eleven months ago is named in the longer ranges only',
    added: {
      alias: LONG_NAME,
      balance: '300.00',
      transactionsFetchedThrough: ADDED,
      transactions: [paid('2026-01-20', '50.00', 'Example Transfer', 'TRANSFER_IN')],
    },
    noted: {'3M, 3 months': 0, '1Y, 1 year': 1, 'All time': 1},
  },
  {
    what: 'an account that started at zero is named in none',
    added: {...SAVINGS, alias: LONG_NAME, balance: '0.00'},
    noted: {'3M, 3 months': 0, '1Y, 1 year': 0, 'All time': 0},
  },
])
  for (const {width, text} of [
    {width: 320, text: '150%'},
    {width: 390, text: '100%'},
    {width: 1440, text: '100%'},
  ])
    test(`at ${width}px with ${text} text ${what}, and the accounts stay in place while the line loads and in every range`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 900});
      await addTo(page, bankData, added);
      const {total, balanceRange, ...accounts} = accountsPage(page);
      await setTextSize(page, text);
      const place = () => boxOf(accounts.bank('Example Bank'));
      const loading = await whileLoading(page, '/accounts', place);
      for (const [name, count] of Object.entries(noted)) {
        await balanceRange(total).getByRole('tab', {name}).click();
        await expect(accounts.openTable(total)).toBeVisible();
        await expect(
          total.getByText(`${LONG_NAME} counts from`).filter({visible: true}),
        ).toHaveCount(count);
        await expectLoaded(page);
        expect.soft(layoutShifts(loading, await place()), name).toEqual([]);
        await expectNoHorizontalOverflow(page);
      }
    });

test('in Trends an account added after a gap in another is listed with it, and stays named on a day in the gap, on one without an exchange rate and when the earlier balance cannot load, with the chart in place', async ({
  page,
  bankData,
  freshAccount: _account,
}) => {
  const [before, after] = [
    {opening: '4000.00', closing: '3960.00', first: '2026-10-01', last: '2026-11-28'},
    {opening: '936.00', closing: '896.00', first: '2026-12-02', last: ADDED},
  ].map(({first, last, ...balances}) =>
    camt053({
      ...balances,
      entries: [
        {day: last, amount: '-41.00', info: 'Example Market'},
        {day: first, amount: '1.00', info: 'Example Interest'},
      ],
    }),
  );
  await importStatements(page.request, [
    statementFile('before.xml', before),
    statementFile('after.xml', after),
  ]);
  await nameNewAccounts(page.request, ['Everyday']);
  const transactions = [paid('2026-12-10', '5.00', 'Example Interest', 'INCOME')];
  await bankData({
    accounts: [
      {alias: 'Savings', balance: '900.00', transactionsFetchedThrough: ADDED, transactions},
    ],
  });
  const lacking = new Set<string>();
  await lackRateOn(page, (day) => lacking.has(day));
  let failing = false;
  await rateLimited(page, '**/bank-transactions/balance-trend?**', {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: (request) =>
      failing && new URL(request.url()).searchParams.get('scope[period]') === '2026-11-30',
  });
  await page.setViewportSize({width: 390, height: 1000});
  await page.clock.setFixedTime(new Date(`${ADDED}T12:00:00.000Z`));
  const {region, chart, delta, label} = viewed(page, 'balance');

  await page.goto('/trends?view=balance');
  const words = '2 accounts start later or have days missing';
  await delta.getByRole('button', {name: words}).click();
  const list = page.getByRole('dialog', {name: words});
  await expect(list).toContainText(
    'Data starts laterSavingsFrom 10 DecNo data for some daysEveryday',
  );
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  const named = region.getByText('Savings counts from 10 Dec').filter({visible: true});
  const loaded = await reportPlaces(page);
  failing = true;
  await page.reload();
  await expect(region).toContainText('Not compared with 30 Nov');
  await expect(region).toContainText("Couldn't load the earlier amounts.");
  await expect(named).toHaveCount(1);
  expect(layoutShifts(loaded, await reportPlaces(page))).toEqual([]);

  const days = '/trends?view=balance&interval=custom&period=2026-11-20&to=2026-12-12';
  await page.goto(days);
  await expect(named).toHaveCount(1);
  const placed = await reportPlaces(page);
  for (let day = 12; day > 0; day--) await chart.press('ArrowLeft');
  await expect(region).toContainText('No balance known for 30 November');
  await expect(named).toHaveCount(1);
  expect(layoutShifts(placed, await reportPlaces(page))).toEqual([]);

  lacking.add('2026-12-12');
  await page.goto(days);
  await expect(label).toHaveText('Balance on 12 Dec');
  await expect(region.getByText(/^No total, because/).filter({visible: true})).toHaveCount(1);
  await expect(named).toHaveCount(1);
  expect(layoutShifts(placed, await reportPlaces(page))).toEqual([]);
});

test.describe('on a touch screen', () => {
  test.use({hasTouch: true, isMobile: true});

  test('several added accounts are listed with their first days from one line on Accounts and in Trends, without one that started at zero, and nothing moves as they arrive', async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 320, height: 700});
    await addTo(
      page,
      bankData,
      SAVINGS,
      {
        alias: 'Holiday',
        balance: '300.00',
        transactionsFetchedThrough: ADDED,
        transactions: [paid('2026-12-10', '50.00', 'Example Transfer', 'TRANSFER_IN')],
      },
      {
        alias: 'New card',
        balance: '-20.00',
        transactionsFetchedThrough: ADDED,
        transactions: [paid('2026-12-12', '-20.00', 'Example Market', 'GROCERIES')],
      },
    );
    const words = '2 accounts count from a later date';
    const places = () => boxOf(accountsPage(page).bank('Example Bank'));
    const loading = await whileLoading(page, '/accounts', places);
    await expect(page.getByRole('button', {name: words})).toBeVisible();
    await expectLoaded(page);
    expect(layoutShifts(loading, await places())).toEqual([]);
    for (const address of ['/accounts', '/trends?view=balance']) {
      await page.goto(address);
      await page.getByRole('button', {name: words}).click();
      const list = page.getByRole('dialog', {name: words});
      await expect(list.getByRole('listitem')).toHaveText([
        'HolidayFrom 10 Dec',
        'SavingsFrom 28 Dec',
      ]);
      await page.keyboard.press('Escape');
      await expect(list).toBeHidden();
      await expectNoHorizontalOverflow(page);
    }
  });
});
