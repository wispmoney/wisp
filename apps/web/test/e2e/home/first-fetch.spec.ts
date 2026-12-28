import type {Page} from '@playwright/test';

import {HOME_NOW, homeBankData, paid} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {holdRequests, transformBankConnections} from '../../utils/api-mocks';
import {gapBetween} from '../../utils/layout';
import {placedOn, recordPlaces} from '../../utils/placed';
import type {BankData} from '../../utils/trends';

const SECTION_SPACE = 32;
const PHONE_HEADER_LINE = 1;

test.describe('Home while a new bank fetches', () => {
  test.use({timezoneId: 'Europe/Amsterdam', named: false, serviceWorkers: 'block'});

  const fetchSecondBank = async (page: Page, bankData: BankData) => {
    await bankData({bankName: 'Example Second Bank', accounts: [{}]});
    await transformBankConnections(page, (connections) =>
      connections.map((connection) =>
        connection.aspspName === 'Example Second Bank'
          ? {...connection, lastSyncedAt: null, lastSuccessfulSyncAt: null, syncStatus: 'IDLE'}
          : connection,
      ),
    );
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/');
  };

  test('with payments in a hidden account alone, Home lists them and says once that the totals have no data', async ({
    page,
    bankData,
  }) => {
    await bankData({
      accounts: [
        {
          hidden: true,
          transactions: [paid('2026-11-02', '-11.00', 'Example Market', 'GROCERIES')],
        },
      ],
    });
    await fetchSecondBank(page, bankData);
    await expect(home(page).latest.getByRole('listitem')).toContainText('Example Market');
    await expect(home(page).spending).toContainText('No data yet');
    await expect(home(page).section('By category')).toHaveCount(0);
  });

  test('with a year of payments and a second bank on its first fetch, a repeat visit shows Home in every frame', async ({
    page,
    bankData,
  }) => {
    await bankData(homeBankData());
    await fetchSecondBank(page, bankData);
    const {figure, latest} = home(page);
    await expect(figure).toHaveText('€1,200.00');
    await expect(latest.getByRole('listitem').first()).toBeVisible();
    await recordPlaces(page);
    const lists = await holdRequests(page, '**/bank-transactions?**');
    try {
      await page.reload();
      await expect(home(page).balance).toContainText('€');
      await expect(figure).toHaveText('€1,200.00');
    } finally {
      lists();
    }
    await expect(latest.getByRole('listitem').first()).toBeVisible();
    const shown = (await placedOn(page)).map(({what}) => what);
    expect(
      shown.filter((what) => what.startsWith('Example Bank is sending your transactions')),
    ).toEqual([]);
  });

  test('waits for the first fetch over a sweeping outline, then fills in, says so once, and keeps the focus', async ({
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
            syncStatus: 'RATE_LIMITED',
          })),
    );
    const release = await holdRequests(page, '**/bank-transactions/stands-out?**');
    await page.clock.install({time: HOME_NOW});
    await page.goto('/');

    await expect(
      page.getByRole('heading', {name: 'Example Bank is sending your transactions'}),
    ).toBeVisible();
    await expect(home(page).outline).toBeVisible();
    const announced = page.getByRole('main').getByRole('status');
    await expect(announced).toHaveText(['Example Bank is sending your transactions']);
    await expect(home(page).spending).toHaveCount(0);
    await expect(page.getByRole('heading', {level: 1})).toHaveText('Home');
    await expect(home(page).latest.getByRole('listitem')).toHaveCount(0);
    expect(
      await gapBetween(
        home(page).section('Example Bank is sending your transactions'),
        home(page).outline,
      ),
    ).toBeCloseTo(32);

    await page.setViewportSize({width: 390, height: 844});
    await expect
      .poll(() =>
        gapBetween(
          home(page).phoneBalance,
          home(page).section('Example Bank is sending your transactions'),
        ),
      )
      .toBeCloseTo(SECTION_SPACE + PHONE_HEADER_LINE, 0);
    const addData = page.getByRole('main').getByRole('button', {name: 'Add data'});
    await addData.focus();

    await bankData(homeBankData());
    fetched = true;
    try {
      await page.clock.runFor(5_000);
      await expect(home(page).figure).toHaveText('€1,200.00');
      await page.clock.runFor(2_500);
      await expect(home(page).section('Stands out this month')).toBeVisible();
      await expect(announced.first()).toHaveText('');
      await expect(announced.filter({hasText: 'Home has loaded'})).toHaveCount(0);
    } finally {
      release();
    }
    await expect(
      page.getByRole('heading', {name: 'Example Bank is sending your transactions'}),
    ).toHaveCount(0);
    await expect(announced.filter({hasText: 'Home has loaded'})).toHaveCount(1);
    await expect(addData).toBeFocused();
    await expect(home(page).outline).toHaveCount(0);
  });

  test("names a bank that has sent nothing for a day, in Accounts' own words, under Home's title alone", async ({
    page,
    bankData,
  }) => {
    await bankData({bankName: 'Example Bank', accounts: [{}]});
    await transformBankConnections(page, (connections) =>
      connections.map((connection) => ({
        ...connection,
        createdAt: new Date(HOME_NOW.getTime() - 25 * 60 * 60_000).toISOString(),
        lastSyncedAt: null,
        lastSuccessfulSyncAt: null,
        syncStatus: 'RATE_LIMITED',
      })),
    );
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/');
    await expect(
      page.getByRole('region', {name: 'No transactions from Example Bank yet'}),
    ).toContainText('Automatic sync is rate-limited. It retries on its own.');
    await expect(home(page).title).toBeVisible();
    await expect(home(page).outline).toHaveCount(0);
    await expect(home(page).spending).toHaveCount(0);
  });
});
