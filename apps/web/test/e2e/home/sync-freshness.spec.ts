import type {BankConnection} from '@wisp/contracts';

import {HOME_NOW, homeBankData, paid, toCategorize} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {transformBankConnections} from '../../utils/api-mocks';

test.use({timezoneId: 'Europe/Amsterdam'});

test('Home refreshes its figures and the review badge when a polled sync completes', async ({
  page,
  bankData,
}) => {
  await bankData(homeBankData());
  let sync: Pick<BankConnection, 'syncStatus' | 'lastSyncedAt'> = {
    syncStatus: 'QUEUED',
    lastSyncedAt: '2026-11-05T11:00:00.000Z',
  };
  let connectionReads = 0;
  await transformBankConnections(page, (connections) => {
    connectionReads++;
    return connections.map((connection) => ({...connection, ...sync}));
  });
  const reads = {pace: 0, lastMonth: 0, review: 0};
  page.on('request', (request) => {
    const {pathname, searchParams} = new URL(request.url());
    if (pathname.endsWith('/bank-transactions/spending-pace'))
      reads[searchParams.get('scope[period]')?.startsWith('2026-10') ? 'lastMonth' : 'pace']++;
    else if (pathname.endsWith('/bank-transactions/review-counts')) reads.review++;
  });
  await page.clock.install({time: HOME_NOW});
  await page.goto('/');
  await expect(home(page).figure).toHaveText('€1,200.00');
  await expect(
    page.getByRole('link', {name: 'Transactions, 3 uncategorized'}).first(),
  ).toBeVisible();
  await expect.poll(() => reads).toEqual({pace: 1, lastMonth: 1, review: 1});

  test.setTimeout(40_000);
  await page.clock.resume();
  sync = {...sync, syncStatus: 'RUNNING'};
  await expect.poll(() => connectionReads, {timeout: 15_000}).toBe(2);
  await bankData({
    syncedAt: '2026-11-05T12:00:30.000Z',
    accounts: [
      {
        transactions: [
          paid('2026-11-03', '-400.00', 'Example Store', 'SHOPPING'),
          toCategorize('2026-11-04', '-6.00', 'Example Kiosk'),
        ],
      },
    ],
  });
  sync = {syncStatus: 'SUCCEEDED', lastSyncedAt: '2026-11-05T12:00:30.000Z'};
  await expect.poll(() => connectionReads, {timeout: 15_000}).toBe(3);
  await expect(home(page).figure).toHaveText('€1,606.00');
  await expect(
    page.getByRole('link', {name: 'Transactions, 4 uncategorized'}).first(),
  ).toBeVisible();
  await expect(page).toHaveURL('/');
});
