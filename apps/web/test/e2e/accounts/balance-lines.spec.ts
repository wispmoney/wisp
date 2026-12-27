import type {Page} from '@playwright/test';
import type {
  BankBalanceTrend,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';
import {addDays, addMonths, format, parseISO, startOfMonth, subDays, subMonths} from 'date-fns';

import {API_URL, APP_ORIGIN_HEADERS, accountsPage, expect, test} from '../../fixtures';
import {mockBankRefresh} from '../../utils/api-mocks';
import {boxOf} from '../../utils/layout';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';

const BANK = 'Example Bank';

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;
const iso = (date: Date) => format(date, 'yyyy-MM-dd');
const euros = (amount: number) =>
  new Intl.NumberFormat('en-US', {style: 'currency', currency: 'EUR'}).format(amount);
const shortLabel = (date: string, now: Date) => {
  const day = parseISO(date);
  return format(day, day.getFullYear() === now.getFullYear() ? 'd MMM' : 'd MMM yyyy');
};

const monthStarts = (count: number, amount: string): TestBankTransactionInput[] =>
  Array.from({length: count}, (_, index) => ({
    amount,
    bookingDate: iso(startOfMonth(subMonths(new Date(), count - 1 - index))),
  }));

function trendReplies(page: Page) {
  const replies: {interval: string; from: string; trend: BankBalanceTrend}[] = [];
  page.on('response', async (response) => {
    const url = new URL(response.url());
    if (url.origin !== API_URL || url.pathname !== '/bank-transactions/balance-trend') return;
    replies.push({
      interval: url.searchParams.get('interval')!,
      from: url.searchParams.get('from')!,
      trend: (await response.json()) as BankBalanceTrend,
    });
  });
  return replies;
}

test.use({serviceWorkers: 'block'});

test.beforeEach(async ({page}) => {
  await mockBankRefresh(page);
});

async function totalBalanceLine(page: Page, bankData: BankData) {
  await page.setViewportSize({width: 1280, height: 900});
  await bankData({
    bankName: BANK,
    accounts: [
      {
        name: 'Example Checking',
        balance: '12110.00',
        transactionsFetchedThrough: iso(new Date()),
        transactions: monthStarts(21, '10.00'),
      },
    ],
  });
  const replies = trendReplies(page);
  const now = new Date();
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  const {total} = accounts;
  const headline = accounts.totalFigure;
  const note = accounts.balanceNote(total);
  const chart = accounts.balanceLine(total);
  const rows = total.getByRole('table').getByRole('row');
  const range = accounts.balanceRange(total);
  const latest = () => replies[replies.length - 1];
  return {headline, note, chart, rows, range, replies, latest, now};
}

test('the total balance line spans a year on a fitted scale, and pointing at it shows that balance in the headline until the pointer leaves', async ({
  page,
  bankData,
}) => {
  const {headline, note, chart, rows, range, replies, latest, now} = await totalBalanceLine(
    page,
    bankData,
  );

  await expect(range.getByRole('radio', {name: '1 year'})).toBeChecked();
  await expect(rows).toHaveCount(13);
  await expect.poll(() => replies.length).toBeGreaterThan(0);
  expect(latest().interval).toBe('month');
  const {periods} = latest().trend;
  await expect(note).toHaveText(`+€110 since ${shortLabel(periods[0].end, now)}`);
  await expect(chart.getByText('€12,000', {exact: true})).toBeVisible();
  await expect(chart.getByText('€0', {exact: true})).toHaveCount(0);

  await expect(headline).toHaveText('€12,110.00');
  const box = await boxOf(chart);
  await page.mouse.move(box.x + box.width - 18, box.y + box.height / 2);
  await expect(headline).toHaveText(euros(Number(periods[periods.length - 1].total)));
  await expect(note).toHaveText('So far today');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(note).toHaveText(/^On /);
  const when = (await note.textContent())!.replace(/^On /, '');
  const pointed = periods.find(({end}) => shortLabel(end, now) === when);
  expect(pointed).toBeDefined();
  await expect(headline).toHaveText(euros(Number(pointed!.total)));
  await page.mouse.move(0, 0);
  await expect(headline).toHaveText('€12,110.00');
  await expect(note).toContainText('since');
});

test('a picked range goes in the address and draws the line by day for 3 months and by month for All time, and 1 year clears it', async ({
  page,
  bankData,
}) => {
  const {note, rows, range, replies, latest, now} = await totalBalanceLine(page, bankData);
  await expect(rows).toHaveCount(13);
  await expect.poll(() => replies.length).toBeGreaterThan(0);

  await range.getByRole('radio', {name: '3 months'}).click();
  await expect(page).toHaveURL(/\/accounts\?range=3m$/);
  await expect.poll(() => latest().interval).toBe('day');
  await expect(rows).toHaveCount(latest().trend.periods.length + 1);
  expect(latest().trend.periods.length).toBeGreaterThan(88);
  await expect(note).toContainText(`since ${shortLabel(latest().from, now)}`);

  await range.getByRole('radio', {name: 'All time'}).click();
  await expect(page).toHaveURL(/\/accounts\?range=all$/);
  await expect(rows).toHaveCount(22);
  await expect.poll(() => latest().interval).toBe('month');
  await expect(note).toHaveText(`+€200 since ${shortLabel(latest().trend.periods[0].end, now)}`);

  await range.getByRole('radio', {name: '1 year'}).click();
  await expect(page).toHaveURL(/\/accounts$/);
  await expect(rows).toHaveCount(13);
});

test.describe('in a fixed time zone', () => {
  test.use({timezoneId: 'Europe/Amsterdam'});

  test('the total counts its change from the first point that holds every account’s money, while its line keeps the earlier points', async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(new Date('2026-12-13T10:00:00Z'));
    const checking = await bankData({
      bankName: BANK,
      accounts: [
        {
          name: 'Example Checking',
          balance: '5200.00',
          transactionsFetchedThrough: '2026-12-13',
          transactions: [
            {amount: '5000.00', bookingDate: '2026-01-15'},
            {amount: '200.00', bookingDate: '2026-12-01'},
          ],
        },
      ],
    });
    const savings = (opening: string) =>
      bankData({
        bankName: 'Example Savings Bank',
        accounts: [
          {
            name: 'Example Savings',
            balance: '10000.00',
            transactionsFetchedThrough: '2026-12-13',
            transactions: [{amount: opening, bookingDate: '2026-09-15'}],
          },
        ],
      });
    const fromStart = await savings('10000.00');
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    const {total} = accounts;
    const note = accounts.balanceNote(total);
    const rows = total.getByRole('table').getByRole('row');
    const range = accounts.balanceRange(total);
    await expect(note).toHaveText('+€10,200 since 31 Jan');

    const removed = await page.request.delete(
      `${API_URL}/bank-connections/${fromStart.connectionId}`,
      {data: {confirmation: 'DELETE'}, headers: APP_ORIGIN_HEADERS},
    );
    expect(removed.ok()).toBe(true);
    await savings('50.00');
    await page.reload();
    await expect(note).toHaveText('+€200 since 30 Sep');
    await expect(rows).toHaveCount(13);
    await expect(rows.nth(1)).toContainText('€5,000');

    await range.getByRole('radio', {name: '3 months'}).click();
    await expect(note).toHaveText('+€200 since 15 Sep');
    await range.getByRole('radio', {name: '1 year'}).click();
    await expect(note).toHaveText('+€200 since 30 Sep');

    await page.goto(`/accounts?accountId=${checking.bankAccounts[0].id}`);
    await expect(accounts.balanceNote(accounts.panel)).toHaveText('+€200 since 31 Jan');

    await bankData({
      bankName: 'Example Third Bank',
      accounts: [
        {
          name: 'Example Pocket',
          balance: '100.00',
          transactionsFetchedThrough: '2026-12-13',
          transactions: [{amount: '50.00', bookingDate: '2026-12-13'}],
        },
      ],
    });
    await page.goto('/accounts');
    await expect(rows).toHaveCount(13);
    await expect(accounts.totalFigure).toHaveText('€15,300.00');
    await expect(note).toHaveCount(0);
  });

  test("an account's panel draws and reads out its balance line in the account's own currency, over a range of its own", async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 1280, height: 900});
    const {bankAccounts} = await bankData({
      bankName: BANK,
      accounts: [
        {
          name: 'Example Pound Account',
          currency: 'GBP',
          balance: '2550.00',
          transactionsFetchedThrough: iso(new Date()),
          transactions: monthStarts(12, '50.00'),
        },
      ],
    });
    const dayRequests: {from: string; to: string}[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname.endsWith('/balance-trend') && url.searchParams.get('interval') === 'day')
        dayRequests.push({from: url.searchParams.get('from')!, to: url.searchParams.get('to')!});
    });
    await page.clock.setFixedTime(new Date());
    await page.goto(`/accounts?accountId=${bankAccounts[0].id}`);
    const accounts = accountsPage(page);
    const {panel} = accounts;
    const headline = accounts.panelBalance;
    const note = accounts.balanceNote(panel);
    const chart = accounts.balanceLine(panel);
    await expect(headline).toHaveText('£2,550.00');
    await expect(note).toHaveText(/^\+£550 since /);
    await expect(chart).toHaveAccessibleName('Balance at each month end, from £2,000 to £2,550.');
    await expect(panel.getByRole('table')).toHaveAccessibleName(
      'Balance at each month end, from £2,000 to £2,550.',
    );
    await expect(chart.getByText(/^£/).first()).toBeVisible();
    await expect(chart.getByText(/^€/)).toHaveCount(0);

    const box = await boxOf(chart);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(note).toHaveText(/^On /);
    await expect(headline).toHaveText(/^£2,[0-9]{3}\.00$/);
    await expect(headline).not.toHaveText('£2,550.00');
    await page.mouse.move(0, 0);
    await expect(headline).toHaveText('£2,550.00');

    const panelThreeMonths = accounts.balanceRange(panel).getByRole('radio', {name: '3 months'});
    await panelThreeMonths.click();
    await expect(panelThreeMonths).toBeChecked();
    await expect(
      accounts.balanceRange(accounts.total).getByRole('radio', {name: '1 year'}),
    ).toBeChecked();
    await expect(page).toHaveURL(new RegExp(`/accounts\\?accountId=${bankAccounts[0].id}$`));
    await expect(chart).toHaveAccessibleName(
      /^Balance at each day end, from £2,[0-9]{3} to £2,550\.$/,
    );
    const today = await page.evaluate(() => new Date().toLocaleDateString('sv'));
    expect(dayRequests).toEqual([
      {from: format(addDays(addMonths(parseISO(today), -3), 1), 'yyyy-MM-dd'), to: today},
    ]);
  });
});

for (const width of [390, 1440])
  test(`at ${width} px, the total and an account say on a day between two statements that no balance is known`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width, height: 900});
    const daysAgo = (days: number) => iso(subDays(new Date(), days));
    const file = (name: string, opening: string, closing: string, days: number[]) =>
      statementFile(
        name,
        camt053({
          opening,
          closing,
          entries: days.map((day) => ({
            amount: '-10.00',
            day: daysAgo(day),
            info: 'Example Shop',
          })),
        }),
      );
    const {accounts: imported} = await importStatements(page.request, [
      file('before.xml', '920.00', '900.00', [70, 80]),
      file('after.xml', '2420.00', '2400.00', [2, 12]),
    ]);
    const accounts = accountsPage(page);

    for (const [address, part] of [
      ['/accounts', accounts.total],
      [`/accounts?accountId=${imported[0].id}`, accounts.panel],
    ] as const) {
      await page.goto(address);
      await accounts.balanceRange(part).getByRole('radio', {name: '3 months'}).click();
      const box = await boxOf(accounts.balanceLine(part));
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await expect(accounts.balanceNote(part)).toHaveText(/^No balance known for \d/);
      await expect(accounts.balanceLine(part).locator('path.recharts-area-curve')).toHaveAttribute(
        'd',
        /M.+M/,
      );
    }
  });

test.describe('on a touch phone', () => {
  test.use({hasTouch: true, isMobile: true, viewport: {width: 390, height: 844}});

  test("an imported card's balance line keeps zero in view and runs faint past its last covered day, and a tap pins a point in the headline with a link to its transactions", async ({
    page,
    bankData,
  }) => {
    const now = new Date();
    const coveredDay = iso(subDays(now, 70));
    await bankData({
      bankName: BANK,
      accounts: [
        {
          name: 'Example Checking',
          balance: '100.00',
          transactionsFetchedThrough: iso(now),
          transactions: [{amount: '100.00', bookingDate: iso(subMonths(now, 12))}],
        },
      ],
    });
    const {bankAccounts} = await bankData({
      statementFiles: true,
      accounts: [
        {
          name: 'Example Pocket',
          balance: '-600.00',
          transactionsFetchedThrough: coveredDay,
          transactions: monthStarts(12, '400.00').filter(
            ({bookingDate}) => bookingDate! <= coveredDay,
          ),
        },
      ],
    });
    const accountId = bankAccounts[0].id;
    const replies = trendReplies(page);
    await page.goto(`/accounts?accountId=${accountId}`);
    const accounts = accountsPage(page);
    const {panel} = accounts;
    const chart = accounts.balanceLine(panel);

    const curves = chart.locator('path.recharts-area-curve:not([stroke="none"])');
    await expect(curves).toHaveCount(2);
    const lines = await curves.evaluateAll((paths) =>
      paths.map((path) => ({
        d: path.getAttribute('d'),
        dashed: path.getAttribute('stroke-dasharray') !== null,
        opacity: path.getAttribute('stroke-opacity'),
      })),
    );
    expect(lines.map(({dashed, opacity}) => ({dashed, opacity}))).toEqual([
      {dashed: false, opacity: null},
      {dashed: true, opacity: '0.4'},
    ]);
    expect(lines[0].d).toBe(lines[1].d);
    const periods = replies.find(({interval}) => interval === 'month')!.trend.periods;
    const ends = (lines[0].d ?? '').match(/-?[\d.]+/g)!.map(Number);
    const step = (ends[ends.length - 2] - ends[0]) / (periods.length - 1);
    const dayOf = (date: string) => new Date(`${date}T00:00:00Z`).getTime();
    const periodEnds = periods.map(({end}) => dayOf(end));
    const after = periodEnds.findIndex((end) => end > dayOf(coveredDay));
    const position =
      after -
      1 +
      (dayOf(coveredDay) - periodEnds[after - 1]) / (periodEnds[after] - periodEnds[after - 1]);
    const cut = Number(await panel.locator('clipPath[id$="-settled"] rect').getAttribute('width'));
    expect(Math.abs(cut - (ends[0] + position * step))).toBeLessThan(1);
    const coveredLabel = shortLabel(coveredDay, now);
    const rows = panel.getByRole('table').getByRole('row');
    await expect(rows.nth(1)).not.toContainText('no data');
    await expect(rows.last()).toContainText(`, no data after ${coveredLabel}`);
    await expect(chart.getByText('€0', {exact: true})).toBeVisible();

    const url = page.url();
    const headline = accounts.panelBalance;
    const note = accounts.balanceNote(panel);
    const today = await headline.textContent();
    const box = await boxOf(chart);
    await page.touchscreen.tap(box.x + box.width - 20, box.y + box.height / 2);
    await expect(headline).toHaveText(euros(-600));
    await expect(note).toContainText(`No data after ${coveredLabel}`);
    await expect(page).toHaveURL(url);
    await panel.getByRole('heading', {name: 'Example Pocket'}).tap();
    await expect(headline).toHaveText(today!);
    await expect(note).toContainText('since');

    await page.touchscreen.tap(box.x + box.width - 20, box.y + box.height / 2);
    await note.getByRole('button', {name: 'Open in Transactions'}).tap();
    await expect(page).toHaveURL(/\/transactions\?/);
    expect(new URL(page.url()).searchParams.get('bankAccountIds')).toBe(
      JSON.stringify([accountId]),
    );
  });
});
