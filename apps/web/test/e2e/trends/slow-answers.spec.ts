import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest} from '@wisp/contracts';

import {
  HOME_NOW,
  OCTOBER_NOW,
  cashFlowBankData,
  lateSavingsHome,
  paid,
} from '../../data/home-bank-data.data';
import {TRIP, tagged, withRows} from '../../data/spending-bank-data.data';
import {expect, test} from '../../fixtures';
import {errorReply, holdRequests, rateLimited} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {pauseInstalledClock, runClock} from '../../utils/clock';
import {
  animationsSettled,
  boxOf,
  expectLoaded,
  layoutShifts,
  setTextSize,
} from '../../utils/layout';
import {movedPlaces, recordPlaces} from '../../utils/placed';
import {SAVED_DATA_KEY, flushPersistence} from '../../utils/saved-data';
import {
  EXAMPLE_IBAN,
  OTHER_IBAN,
  camt053,
  importStatements,
  nameNewAccounts,
  statementFile,
} from '../../utils/statement-files';
import {
  categorySpent,
  chosenAddress,
  openReport,
  openTrends,
  spent,
  viewed,
} from '../../utils/trends';

test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

const TOTAL = /\/bank-transactions\/spending-pace\?/;
const COVERAGE = /\/bank-connections\/coverage\?/;
const EARLIER_DAY = /\/balance-trend\?.*2026-10-06/;
const EVERY_ACCOUNT = /\/coverage\?|\/spending-pace\?(?!.*bankAccountIds)/;
const NAMES = /\/bank-connections$/;
const DATES = /\/bank-connections(\/coverage\?.*)?$/;
const REST = /\/bank-transactions\/(?!spending-pace)/;

const LONG_NAME = 'Example Household Account for Rent, Groceries and Energy';
const OLD_CARD = {
  statementFiles: true,
  accounts: [
    {
      alias: 'Example Old Card',
      transactionsFetchedThrough: '2026-08-31',
      importedAt: '2026-08-31T09:00:00.000Z',
      transactions: [paid('2026-08-31', '-10.00', 'Example Cinema', 'ENTERTAINMENT')],
    },
  ],
} satisfies TestBankDataRequest;

const withTripThisMonth = () =>
  withRows(
    cashFlowBankData(),
    tagged(paid('2026-11-03', '-40.00', 'Example Taxi', 'TRAVEL'), TRIP),
  );

type Places = {heading: number; row: number; start: number};

async function arriveAfter(page: Page, url: RegExp, letGo: () => void) {
  const answered = page.waitForResponse(url);
  letGo();
  await (await answered).finished();
  await nextFrames(page);
}

for (const {width, text} of [
  {width: 320, text: '150%'},
  {width: 390, text: '100%'},
  {width: 1000, text: '150%'},
  {width: 1440, text: '100%'},
])
  for (const {last, order} of [
    {last: 'the total', order: [REST, DATES, TOTAL]},
    {last: 'the dates of the data', order: [REST, TOTAL, DATES]},
    {last: 'the rest', order: [TOTAL, DATES, REST]},
  ])
    for (const {kept, others, placed} of [
      {
        kept: 'with one account the heading, the first row and the words of a tag stay where the grey ones were',
        others: [],
        placed: (places: Places) => places,
      },
      {
        kept: 'with an older account too the first row is as far under its heading as its grey one',
        others: [OLD_CARD],
        placed: ({heading, row, start}: Places) => ({underHeading: row - heading, start}),
      },
    ])
      test(`at ${width}px and ${text} text, answers that take longer than the notes are waited for move nothing in Trends, and ${kept}, when ${last} comes last`, async ({
        page,
        bankData,
      }) => {
        test.setTimeout(40_000);
        await page.setViewportSize({width, height: 1000});
        await openTrends(page, bankData, withTripThisMonth(), '/trends?compare=previous');
        for (const other of others) await bankData(other);
        await setTextSize(page, text);
        await page.addInitScript(() => localStorage.clear());
        await recordPlaces(page, {outsideRegions: true});
        await page.clock.install({time: HOME_NOW});
        const main = page.getByRole('main');
        const breakdown = page.getByRole('region', {
          name: /^(By category|By tag|From whom|In and out|By account)$/,
        });
        const greyRow = main.locator('[data-bone-row]').first();
        const firstRow = breakdown.locator('li, p').first();
        const tagRow = breakdown.getByRole('listitem').first();
        const reports = [
          ...['', '&interval=year&period=2026-01-01'].flatMap((span) =>
            ['', '&view=income', '&view=left-over', '&view=balance'].map((view) => ({
              address: `/trends?compare=previous${span}${view}`,
              grey: {row: greyRow, start: greyRow},
              real: {row: firstRow, start: firstRow},
            })),
          ),
          {
            address: '/trends?compare=previous&by=tag',
            grey: {row: greyRow, start: greyRow.locator('.word-bone').first()},
            real: {row: tagRow, start: tagRow.locator('bdi').first()},
          },
        ];
        const answered = async (
          {address, shown}: {address: string; shown: Locator},
          whileWaiting?: () => Promise<unknown>,
        ) => {
          const answers = await Promise.all(
            order.map(async (url) => ({url, release: await holdRequests(page, url)})),
          );
          try {
            await page.goto(address);
            await expect
              .poll(() => answers.every(({release}) => release.held.length > 0))
              .toBe(true);
            await page.clock.runFor(2_500);
            await whileWaiting?.();
            for (const {url, release} of answers) await arriveAfter(page, url, release);
          } finally {
            for (const {release} of answers) release();
          }
          await expect(shown).toBeVisible();
          await expectLoaded(main);
          expect.soft(await movedPlaces(page), address).toEqual([]);
        };
        const placesOf = async ({row, start}: {row: Locator; start: Locator}) => ({
          heading: (await boxOf(main.locator('h2').last())).y,
          row: (await boxOf(row)).y,
          start: (await boxOf(start)).x,
        });
        for (const {address, grey, real} of reports) {
          const before = {heading: 0, row: 0, start: 0};
          await answered({address, shown: breakdown}, async () =>
            Object.assign(before, await placesOf(grey)),
          );
          expect
            .soft(
              layoutShifts(placed(before), placed(await placesOf(real))),
              `${address}: first row`,
            )
            .toEqual([]);
        }
        await answered({
          address: '/trends/categories/GROCERIES',
          shown: categorySpent(page).amount,
        });
      });

for (const {width, text} of [
  {width: 320, text: '150%'},
  {width: 390, text: '100%'},
  {width: 1440, text: '100%'},
])
  test(`at ${width}px and ${text} text, a first visit to Trends by tag keeps its grey rows as they are while the total, the list of tags and their totals come one by one, and the first tag takes the place of the first`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 1000});
    await openTrends(page, bankData, withTripThisMonth(), '/trends');
    await setTextSize(page, text);
    await page.addInitScript(() => localStorage.clear());
    await page.clock.install({time: HOME_NOW});
    await pauseInstalledClock(page);
    const main = page.getByRole('main');
    const section = (name: string) => main.getByRole('region', {name, exact: true});
    const greyRows = main.locator('[data-bone-row]');
    const firstTag = section('By tag').getByRole('listitem').first();
    const shows = (part: Locator) =>
      expect
        .poll(async () => {
          await page.clock.runFor(20);
          return part.count();
        })
        .toBeGreaterThan(0);
    const placeOf = async (row: Locator, words: Locator) => ({
      top: (await boxOf(row)).y,
      start: (await boxOf(words)).x,
    });
    const grey = async () => ({
      ...(await placeOf(greyRows.first(), greyRows.first().locator('.word-bone').first())),
      rows: await greyRows.count(),
    });
    const [total, tags, tagTotals] = await Promise.all(
      [TOTAL, /\/tags$/, /\/tags\/spending\?/].map((url) => holdRequests(page, url)),
    );
    try {
      await page.goto('/trends?by=tag');
      await shows(greyRows);
      await expect.poll(() => total.held.length).toBeGreaterThan(0);
      const first = await grey();
      total();
      await shows(spent(page).amount);
      await shows(section('Your spending'));
      expect.soft(layoutShifts(first, await grey()), 'the total is in').toEqual([]);
      tags();
      await shows(section('By tag'));
      expect.soft(layoutShifts(first, await grey()), 'the list of tags is in').toEqual([]);
      tagTotals();
      await shows(firstTag);
      const {top, start} = first;
      expect
        .soft(layoutShifts({top, start}, await placeOf(firstTag, firstTag.locator('bdi').first())))
        .toEqual([]);
    } finally {
      for (const release of [total, tags, tagTotals]) release();
    }
  });

test('Trends by tag waits with as many grey rows as the device last showed tags', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 1000});
  await bankData(OLD_CARD);
  await openTrends(page, bankData, withTripThisMonth(), '/trends?by=tag');
  const main = page.getByRole('main');
  await expect(main.getByRole('region', {name: 'By tag'}).getByRole('listitem')).toHaveCount(1);
  await page.addInitScript((key) => localStorage.removeItem(key), SAVED_DATA_KEY);
  const release = await holdRequests(page, TOTAL);
  try {
    await page.reload();
    await expect(main.getByText('Loading the rest of Trends')).toBeAttached();
    await expect(main.locator('[data-bone-row]')).toHaveCount(1);
  } finally {
    release();
  }
  await expect(main.getByRole('region', {name: 'By tag'}).getByRole('listitem')).toHaveCount(1);
});

for (const {name, width, address, words} of [
  {
    name: 'Trends',
    width: 390,
    address: '/trends?compare=previous',
    words: "Couldn't load your spending",
  },
  ...[390, 1440].map((width) => ({
    name: `a category's page at ${width}px`,
    width,
    address: '/trends/categories/GROCERIES',
    words: "Couldn't load this category",
  })),
])
  test(`in ${name}, a total that fails says so before the dates of the data are in, which then move nothing, and Try again fills it in with its notes`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 1000});
    await bankData(OLD_CARD);
    await openReport(page, bankData, 'compare=previous');
    await page.addInitScript(() => localStorage.clear());
    await recordPlaces(page, {outsideRegions: true});
    let failing = true;
    await rateLimited(page, '**/bank-transactions/spending-pace?**', {when: () => failing});
    const release = await holdRequests(page, DATES);
    const spending = page.getByRole('region', {name: /^(Spent in|Spending)/});
    try {
      await page.goto(address);
      await expect(spending.getByRole('alert')).toContainText(words);
      expect(release.held.length).toBeGreaterThan(0);
      await arriveAfter(page, DATES, release);
    } finally {
      release();
    }
    await expectLoaded(page.getByRole('main'));
    expect(await movedPlaces(page)).toEqual([]);
    failing = false;
    await spending.getByRole('button', {name: 'Try again'}).click();
    await expect(
      page.getByRole('paragraph').filter({hasText: /^Example Old Card has no data after/}),
    ).toBeVisible();
    await expect(spending.getByRole('alert')).toHaveCount(0);
    await expectLoaded(page.getByRole('main'));
  });

test('in Balance, the balance shows when the total of spending fails, before the dates of the data are in, which then move nothing', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 320, height: 1000});
  await bankData({
    statementFiles: true,
    accounts: [
      {
        alias: LONG_NAME,
        transactionsFetchedThrough: '2026-11-01',
        importedAt: '2026-11-01T09:00:00.000Z',
        transactions: [paid('2026-10-20', '-10.00', 'Example Cinema', 'ENTERTAINMENT')],
      },
    ],
  });
  await openReport(page, bankData, 'compare=previous');
  await setTextSize(page, '150%');
  await page.addInitScript(() => localStorage.clear());
  await recordPlaces(page, {outsideRegions: true});
  await rateLimited(page, '**/bank-transactions/spending-pace?**');
  const release = await holdRequests(page, DATES);
  try {
    await page.goto('/trends?view=balance');
    await expect(viewed(page, 'balance').amount).toBeVisible();
    expect(release.held.length).toBeGreaterThan(0);
    await arriveAfter(page, DATES, release);
  } finally {
    release();
  }
  await expectLoaded(page.getByRole('main'));
  expect(await movedPlaces(page)).toEqual([]);
});

const TRENDS = {name: 'Trends', address: '/trends?compare=previous'};
const CATEGORY = {name: "a category's page", address: '/trends/categories/GROCERIES'};
const LATE_NAMES = {late: NAMES, width: 320, text: '150%', visited: [], currencies: ['EUR']};
const LATE_DATES = {...LATE_NAMES, what: 'dates', late: COVERAGE, width: 390, text: '100%'};

for (const {name, address, what, late, width, text, visited, currencies} of [
  {...TRENDS, ...LATE_DATES},
  {...CATEGORY, ...LATE_DATES},
  {...TRENDS, ...LATE_NAMES, what: 'account names'},
  {...CATEGORY, ...LATE_NAMES, what: 'account names'},
  {
    ...TRENDS,
    ...LATE_NAMES,
    what: 'names of accounts added since the last visit',
    visited: ['/accounts'],
  },
  {
    ...TRENDS,
    ...LATE_NAMES,
    what: 'account currencies',
    currencies: ['AUD', 'CAD', 'CHF', 'GBP', 'SEK'],
  },
])
  test(`in ${name}, the total and its notes show 2 seconds after the total, and ${what} that come later move nothing`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 1000});
    await setTextSize(page, text);
    const [current, savings] = lateSavingsHome();
    current.accounts[0].alias = LONG_NAME;
    savings.accounts[0].alias = `${LONG_NAME} 2`;
    await page.clock.install({time: OCTOBER_NOW});
    await bankData(current);
    for (const path of visited) {
      await page.goto(path);
      await expect
        .poll(() => page.evaluate((key) => localStorage.getItem(key), SAVED_DATA_KEY))
        .toContain(LONG_NAME);
    }
    await bankData(savings);
    await bankData({
      bankName: 'Example Second Bank',
      accounts: currencies.map((currency) => ({name: `Example ${currency} Account`, currency})),
    });
    await recordPlaces(page, {outsideRegions: true});
    const release = await holdRequests(page, late);
    const figure = page
      .getByRole('region', {name: /^(Spent in|Spending)/})
      .getByText(/^€[\d,.]+$/)
      .first();
    try {
      await page.goto(address);
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
      await page.clock.runFor(5_000);
      await expect(figure).toBeVisible();
      await expect(
        page.getByRole('button', {name: /^\d accounts have no recent data$/}),
      ).toBeVisible();
      await expectLoaded(page.getByRole('main'));
      await arriveAfter(page, late, release);
    } finally {
      release();
    }
    expect(await movedPlaces(page)).toEqual([]);
  });

for (const {width, text} of [
  {width: 320, text: '150%'},
  {width: 390, text: '100%'},
  {width: 1440, text: '100%'},
])
  test(`in Trends at ${width}px and ${text} text, a list opened before the account names are in has only its names, dates and button grey, which then come without moving it`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 1000});
    await setTextSize(page, text);
    await page.clock.install({time: OCTOBER_NOW});
    for (const bank of lateSavingsHome()) await bankData(bank);
    await bankData({bankName: 'Example Second Bank', accounts: [{name: 'New savings'}]});
    const release = await holdRequests(page, NAMES);
    const list = page.getByRole('dialog', {name: '2 accounts have no recent data'});
    const places = async () => {
      await animationsSettled(list);
      return Promise.all(
        [list, list.getByText('No data yet'), list.locator('li').last()].map(boxOf),
      );
    };
    let before: Awaited<ReturnType<typeof places>>;
    try {
      await page.goto('/trends?compare=previous');
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
      await page.clock.runFor(5_000);
      await page.getByRole('button', {name: '2 accounts have no recent data'}).click();
      await expect(list).toHaveText(
        '2 accounts have no recent dataYour totals stop at 2 OctLeave it outNo data yetLoading accounts',
      );
      await expect(list.getByRole('button')).toHaveAccessibleName('Close');
      before = await places();
    } finally {
      release();
    }
    await expect(list.getByRole('listitem')).toHaveText([
      'SavingsNo data after 2 Oct',
      'New savings',
    ]);
    await expect(list.getByRole('button', {name: 'Leave out Savings'})).toBeVisible();
    expect(layoutShifts(before, await places())).toEqual([]);
  });

test('with one account chosen, the total of every account that comes 2 seconds after its own total moves nothing', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 320, height: 1000});
  await setTextSize(page, '150%');
  const [current] = lateSavingsHome();
  const {bankAccounts} = await bankData(current);
  await bankData({
    ...current,
    accounts: [
      {
        ...current.accounts[0],
        alias: LONG_NAME,
        transactions: [paid('2026-10-08', '-10.00', 'Example Cinema', 'ENTERTAINMENT')],
      },
    ],
  });
  await recordPlaces(page, {outsideRegions: true});
  await page.clock.install({time: OCTOBER_NOW});
  const release = await holdRequests(page, EVERY_ACCOUNT);
  const {amount} = spent(page);
  try {
    await page.goto(`/trends?compare=previous&${chosenAddress([bankAccounts[0].id])}`);
    await expect.poll(() => release.held.length).toBeGreaterThan(1);
    await page.clock.runFor(5_000);
    await expect(amount).toBeVisible();
    await expectLoaded(page.getByRole('main'));
    await arriveAfter(page, TOTAL, release);
  } finally {
    release();
  }
  expect(await movedPlaces(page)).toEqual([]);
});

async function visitAMinuteAgo(page: Page, address: string, amount = spent(page).amount) {
  await page.goto(address);
  await expect(amount).toBeVisible();
  await expectLoaded(page.getByRole('main'));
  await flushPersistence(page);
  await page.goto('about:blank');
  await runClock(page, 60_000);
}

for (const {name, address, late} of [
  {name: 'account names and currencies', address: () => TRENDS.address, late: NAMES},
  {
    name: 'the total of every account, with one chosen,',
    address: (id: string) => `${TRENDS.address}&${chosenAddress([id])}`,
    late: EVERY_ACCOUNT,
  },
])
  test(`on a later visit, ${name} that come after the new total move nothing`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 320, height: 1000});
    await setTextSize(page, '150%');
    await page.clock.install({time: OCTOBER_NOW});
    const [current, savings] = lateSavingsHome();
    const {bankAccounts} = await bankData(current);
    const opened = address(bankAccounts[0].id);
    await visitAMinuteAgo(page, opened);
    savings.accounts[0].alias = LONG_NAME;
    savings.accounts[0].transactions = [
      paid('2026-10-02', '-1515151.15', 'Example Fees', 'SERVICES'),
    ];
    await bankData(savings);
    await bankData({
      bankName: 'Example Second Bank',
      accounts: ['AUD', 'CAD', 'CHF', 'GBP', 'SEK'].map((currency) => ({
        name: `Example ${currency} Account`,
        currency,
      })),
    });
    await recordPlaces(page, {outsideRegions: true});
    const release = await holdRequests(page, late);
    const total = page.waitForResponse(TOTAL);
    try {
      await page.goto(opened);
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
      await (await total).finished();
      await page.clock.runFor(5_000);
      await expect(spent(page).amount).toBeVisible();
      await expectLoaded(page.getByRole('main'));
      await page.evaluate(() => window.__placed.clear());
      await arriveAfter(page, late, release);
      await page.clock.runFor(1_000);
    } finally {
      release();
    }
    expect(await movedPlaces(page)).toEqual([]);
  });

const WIDE_NAME =
  'Mammoth Community Household Maintenance Membership Women Warehouse Commemoration Management Workshop';

async function importWithoutEarlierDay(
  page: Page,
  ibans: string[],
  names = ibans.map(() => WIDE_NAME),
) {
  const entry = (day: string, amount: string) => ({day, amount, info: 'Example Market'});
  await importStatements(
    page.request,
    ibans.flatMap((iban, account) => [
      statementFile(
        `before-${account}.xml`,
        camt053({
          iban,
          opening: '4000.00',
          closing: '3960.00',
          entries: [entry('2026-09-01', '1.00'), entry('2026-10-04', '-41.00')],
        }),
      ),
      statementFile(
        `after-${account}.xml`,
        camt053({
          iban,
          opening: '936.00',
          closing: '906.50',
          entries: [entry('2026-10-07', '0.50'), entry('2026-10-14', '-30.00')],
        }),
      ),
    ]),
  );
  await nameNewAccounts(page.request, names);
}

const EARLIER_WEEK = '/trends?view=balance&interval=custom&period=2026-10-07&to=2026-10-14';

test('on a later visit, an earlier balance that comes late names the account with the longest name added since then and moves nothing', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 1000});
  await page.clock.install({time: HOME_NOW});
  const [current] = lateSavingsHome();
  await bankData(current);
  const {amount, delta} = viewed(page, 'balance');
  await visitAMinuteAgo(page, EARLIER_WEEK, amount);
  await importWithoutEarlierDay(page, [EXAMPLE_IBAN]);
  await recordPlaces(page, {outsideRegions: true});
  const release = await holdRequests(page, EARLIER_DAY);
  const total = page.waitForResponse(TOTAL);
  try {
    await page.goto(EARLIER_WEEK);
    await (await total).finished();
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    await page.clock.runFor(5_000);
    await expect(amount).toBeVisible();
    await page.evaluate(() => window.__placed.clear());
    await arriveAfter(page, EARLIER_DAY, release);
  } finally {
    release();
  }
  await expect(delta).toHaveText(`Not compared with 6 Oct. ${WIDE_NAME} has no data for 6 Oct`);
  await expectLoaded(page.getByRole('main'));
  expect(await movedPlaces(page)).toEqual([]);
});

for (const {name, ibans, width, text, words} of [
  {
    name: 'misses two accounts counts them',
    ibans: [EXAMPLE_IBAN, OTHER_IBAN],
    width: 390,
    text: '100%',
    words: '2 accounts have',
  },
  ...[
    {width: 320, text: '150%'},
    {width: 390, text: '100%'},
    {width: 1440, text: '100%'},
  ].map((at) => ({
    name: `misses one account with the longest name names it at ${at.width}px`,
    ibans: [EXAMPLE_IBAN],
    ...at,
    words: `${WIDE_NAME} has`,
  })),
])
  test(`in Balance, an earlier day that comes late and ${name} and moves nothing`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width, height: 1000});
    await setTextSize(page, text);
    await importWithoutEarlierDay(page, ibans);
    await recordPlaces(page, {outsideRegions: true});
    await page.clock.setFixedTime(HOME_NOW);
    const release = await holdRequests(page, EARLIER_DAY);
    const {amount, delta} = viewed(page, 'balance');
    try {
      await page.goto(EARLIER_WEEK);
      await expect(amount).toBeVisible();
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
      await arriveAfter(page, EARLIER_DAY, release);
    } finally {
      release();
    }
    await expect(delta).toHaveText(`Not compared with 6 Oct. ${words} no data for 6 Oct`);
    await expectLoaded(page.getByRole('main'));
    expect(await movedPlaces(page)).toEqual([]);
  });

test.describe('on a touch phone, in Balance, two accounts without the earlier day', () => {
  test.use({viewport: {width: 390, height: 1000}, hasTouch: true, isMobile: true});

  for (const {when, wait, lists} of [
    {
      when: 'come with the balance and open their list',
      wait: (page: Page) => page.clock.runFor(300),
      lists: 1,
    },
    {
      when: 'are only counted when they come 2 seconds after it',
      wait: (page: Page) => page.clock.runFor(5_000),
      lists: 0,
    },
  ])
    test(`${when}, and move nothing`, async ({page, freshAccount: _account}) => {
      await importWithoutEarlierDay(page, [EXAMPLE_IBAN, OTHER_IBAN], ['Savings', 'Daily']);
      await recordPlaces(page, {outsideRegions: true});
      await page.clock.install({time: HOME_NOW});
      await page.clock.pauseAt(HOME_NOW.getTime() + 1_000);
      const release = await holdRequests(page, EARLIER_DAY);
      const {delta} = viewed(page, 'balance');
      const words = '2 accounts have no data for 6 Oct';
      const line = delta.getByRole('button', {name: words});
      try {
        await page.goto(EARLIER_WEEK);
        await expect
          .poll(async () => {
            await page.clock.runFor(20);
            return release.held.length;
          })
          .toBeGreaterThan(0);
        await wait(page);
        const answered = page.waitForResponse(EARLIER_DAY);
        release();
        await (await answered).finished();
      } finally {
        release();
      }
      await page.clock.resume();
      await expect(delta).toHaveText(`Not compared with 6 Oct. ${words}`);
      await expectLoaded(page.getByRole('main'));
      await expect(line).toHaveCount(lists);
      expect(await movedPlaces(page)).toEqual([]);

      await flushPersistence(page);
      await page.reload();
      await line.click();
      await expect(page.getByRole('dialog', {name: words}).getByRole('listitem')).toHaveText([
        'Daily',
        'Savings',
      ]);
      await page.keyboard.press('Escape');
      await expect(line).toBeFocused();
    });
});

test('when the dates of the data fail once, Trends shows the total as soon as it is in', async ({
  page,
  bankData,
}) => {
  for (const bank of lateSavingsHome()) await bankData(bank);
  await page.clock.install({time: OCTOBER_NOW});
  await errorReply(page, COVERAGE);
  const failed = page.waitForResponse(COVERAGE);
  const release = await holdRequests(page, TOTAL);
  const {amount} = spent(page);
  try {
    await page.goto('/trends?compare=previous');
    await (await failed).finished();
    await expect.poll(() => release.held.length).toBe(1);
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2_500));
    await expect(amount).toHaveCount(0);
    const answered = page.waitForResponse(TOTAL);
    release();
    await (await answered).finished();
    for (let step = 0; step < 10; step++) await page.clock.runFor(100);
    await expect(amount).toBeVisible();
  } finally {
    release();
  }
});
