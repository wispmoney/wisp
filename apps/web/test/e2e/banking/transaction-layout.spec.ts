import type {Locator, Page} from '@playwright/test';
import type {
  BankTransactionsResponse,
  ReportingCurrencyUpdateRequest,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {TODAY, shopRow} from '../../data/test-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  filterPanel,
  rowParts,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {expectGreyRowsInPlace} from '../../utils/grey-rows';
import {
  allOf,
  animationsSettled,
  atLargeText,
  atUsualText,
  bandAcross,
  boxOf,
  brokenAmounts,
  cellStarts,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectTheme,
  layoutShifts,
  storeTheme,
  wheelIntoView,
  wheelPage,
} from '../../utils/layout';

// Playwright: page.route misses requests a service worker answers.
test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const BY_AMOUNT = `/transactions?sort=${encodeURIComponent('{"by":"amount","order":"ASC"}')}`;

const placesOf = async (page: Page) => {
  const places = await Promise.all(
    (await allOf(transactionList(page).rows)).map(async (row) => {
      const {open, tile} = rowParts(row);
      const [icon, name] = await Promise.all([
        boxOf(tile),
        boxOf(open.locator('.truncate').filter({hasText: 'Example Shop'}).first()),
      ]);
      return {
        icon: Math.round(icon.x),
        iconWidth: Math.round(icon.width),
        name: Math.round(name.x),
      };
    }),
  );
  return [...new Set(places.map((place) => JSON.stringify(place)))];
};

for (const width of [1000, 1440])
  for (const {accounts, cells} of [
    {accounts: ['Example Current'], cells: 3},
    {accounts: ['Example Current', 'Example Savings'], cells: 4},
  ])
    test(`at ${width}px, a list sorted by amount has the ${cells} columns before the amount that ${accounts.length === 1 ? 'one account has' : 'two accounts have'}, and its grey rows stand in them`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 900});
      await bankData({
        accounts: accounts.map((alias) => ({alias, transactions: [shopRow(0, '2026-11-10')]})),
      });
      await page.goto(BY_AMOUNT);
      await expectGreyRowsInPlace(page, page.getByRole('main'), cells);
    });

for (const {width, sorted, path} of [
  {width: 1000, sorted: 'amount', path: BY_AMOUNT},
  {width: 1440, sorted: 'amount', path: BY_AMOUNT},
  {width: 1440, sorted: 'date', path: '/transactions'},
])
  test(`at ${width}px, more rows loading under a list sorted by ${sorted} stand in the columns its longest amount sets`, async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(TODAY);
    await page.setViewportSize({width, height: 900});
    await bankData({
      accounts: [
        {
          transactions: Array.from({length: 60}, (_, index) =>
            shopRow(index, '2026-11-09', {amount: `-${1234567 - index}.89`}),
          ),
        },
      ],
    });
    const release = await holdRequests(page, /bank-transactions\?.*pageIndex%5D=1(&|$)/);
    try {
      await page.goto(path);
      const row = page.locator('[data-transaction-row]').first();
      await expect(row).toContainText('-€1,234,567.89');
      await expectLoaded(page.getByRole('main'));
      await wheelIntoView(page, page.locator('[data-list-end]'));
      const line = page.locator('[data-list-end] [data-bone-row] > div').first();
      await expect(line).toBeVisible();
      expect(layoutShifts(await cellStarts(row), await cellStarts(line))).toEqual([]);
    } finally {
      release();
    }
    await expect(page.locator('[data-transaction-row]')).toHaveCount(60);
  });

for (const width of [1440, 390])
  test(`at ${width}px a search and every filter keep the day headings and each row’s icon and name in place, and so does removing them`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    await bankData({
      accounts: [
        {
          transactions: [
            shopRow(0, '2026-11-10', {tags: [{name: 'Example trip', color: 'blue'}]}),
            shopRow(1, '2026-11-10', {category: 'NEEDS_REVIEW'}),
            shopRow(2, '2026-11-09', {
              category: null,
              categoryStatus: 'PENDING',
              categorySource: null,
              categoryWaitingUntil: '2027-10-28',
            }),
          ],
        },
      ],
    });
    const reply = await page.request.get(`${API_URL}/bank-transactions`);
    const {transactions} = (await reply.json()) as BankTransactionsResponse;
    const first = transactions.find(({tags}) => tags.length > 0)!;
    const list = transactionList(page);
    await page.clock.setFixedTime(TODAY);
    await page.setViewportSize({width, height: 900});
    await page.goto('/transactions');
    await expect(list.dayHeadings).toHaveText(['Today', 'Yesterday']);
    await expect(rowParts(list.rows.first()).open, 'the tag is said once').toHaveAccessibleName(
      /^(?!.*Example trip.*Example trip).*tagged Example trip/,
    );
    const places = await placesOf(page);
    expect(places).toHaveLength(1);

    await list.search.fill('Example Shop 1');
    await expect(list.dayHeadings).toHaveText(['Today']);
    await expect(list.rows).toHaveCount(1);
    expect(await placesOf(page), 'searched').toEqual(places);
    await list.search.press('Escape');
    await expect(list.rows).toHaveCount(3);
    expect(await placesOf(page), 'search cleared').toEqual(places);

    for (const [filter, day] of [
      ['categories=["GROCERIES"]', 'Today'],
      [`tagIds=["${first.tags[0].id}"]`, 'Today'],
      [`merchantGroup=${first.merchantGroupId}`, 'Today'],
      ['uncategorized=true', 'Today'],
      ['waiting=true', 'Yesterday'],
    ]) {
      const [key, value] = filter.split('=');
      await page.goto(`/transactions?${key}=${encodeURIComponent(value)}`);
      await expect(list.dayHeadings, filter).toHaveText([day]);
      await expect(list.rows, filter).toHaveCount(1);
      expect(await placesOf(page), filter).toEqual(places);
      await list.chips.getByRole('button', {name: /^Remove /}).click();
      await expect(list.dayHeadings, filter).toHaveText(['Today', 'Yesterday']);
      await expect(list.rows, filter).toHaveCount(3);
      expect(await placesOf(page), `${filter} removed`).toEqual(places);
    }
  });

test('a row names its account before the accounts have loaded, so its tag stays in place when they do', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: ['Example Current', 'Example Savings'].map((name, index) => ({
      name,
      transactions: [
        shopRow(index, `2026-11-0${9 - index}`, {
          tags: [{name: 'Example trip', color: 'blue' as const}],
        }),
      ],
    })),
  });
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 390, height: 844});
  const {rows} = transactionList(page);
  const lines = rowParts(rows).line;
  const named = [/^Groceries\s· Example Current$/, /^Groceries\s· Example Savings$/];
  const tags = lines.locator('[data-sign=tags]');
  const tagPlaces = async () => Promise.all((await allOf(tags)).map(boxOf));
  let loading;
  const release = await holdRequests(page, /\/bank-connections$/);
  try {
    await page.goto('/transactions');
    await expect(lines).toHaveCount(2);
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    await expect(lines).toHaveText(named);
    await expect(tags).toHaveCount(2);
    loading = await tagPlaces();
  } finally {
    release();
  }
  await expect(filterPanel(page).trigger).toBeVisible();
  await expect(lines).toHaveText(named);
  expect(layoutShifts(loading, await tagPlaces())).toEqual([]);
});

test('while it is unknown whether there are more accounts, the only account in the list keeps a grey place, and its tag stays when the name comes', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        name: 'Example Current',
        transactions: [shopRow(0, '2026-11-09', {tags: [{name: 'Example trip', color: 'blue'}]})],
      },
      {name: 'Example Savings', transactions: []},
    ],
  });
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 390, height: 844});
  const {line} = rowParts(transactionList(page).rows.first());
  const account = line.getByText('Example Current');
  const tag = line.locator('[data-sign=tags]');
  const release = await holdRequests(page, /\/bank-connections$/);
  let loading;
  try {
    await page.goto('/transactions');
    await expect(tag).toBeVisible();
    await expect(account).toBeHidden();
    loading = await boxOf(tag);
  } finally {
    release();
  }
  await expect(account).toBeVisible();
  expect(layoutShifts(loading, await boxOf(tag))).toEqual([]);
});

test('when the accounts fail to load on a first visit, the row names its account and its tag stays', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        name: 'Example Current',
        transactions: [shopRow(0, '2026-11-09', {tags: [{name: 'Example trip', color: 'blue'}]})],
      },
    ],
  });
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 390, height: 844});
  const {line} = rowParts(transactionList(page).rows.first());
  const tag = line.locator('[data-sign=tags]');
  const release = await holdRequests(page, /\/bank-connections$/, {
    then: (route) => fulfillError(route, 500),
  });
  let loading;
  try {
    await page.goto('/transactions');
    await expect(tag).toBeVisible();
    loading = await boxOf(tag);
  } finally {
    release();
  }
  await expect(line.getByText('Example Current')).toBeVisible();
  expect(layoutShifts(loading, await boxOf(tag))).toEqual([]);
});

test('a day has a total from two payments on, also when the list has loaded only the first of them', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        transactions: [
          shopRow(0, '2026-11-10'),
          ...Array.from({length: 48}, (_, index) => shopRow(index + 1, '2026-11-09')),
          shopRow(49, '2026-11-08'),
          shopRow(50, '2026-11-08'),
          shopRow(51, '2026-11-07'),
        ],
      },
    ],
  });
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions?search=Example');
  const list = transactionList(page);
  await expect(list.rows).toHaveCount(50);
  await expect(list.dayHeadings).toHaveText(['Today', 'Yesterday', 'Sun 8 Nov']);
  const totals = ['Day total -€480.00', 'Day total -€20.00'];
  await expect(list.dayTotals).toHaveText(totals);
  await list.loadRows(52);
  await expect(list.rows).toHaveCount(52);
  await expect(list.dayHeadings).toHaveText(['Today', 'Yesterday', 'Sun 8 Nov', 'Sat 7 Nov']);
  await expect(list.dayTotals).toHaveText(totals);
});

const payment = (
  description: string,
  fields: Partial<TestBankTransactionInput>,
): TestBankTransactionInput => ({
  ...shopRow(0, '2026-11-09'),
  description,
  ...fields,
});

const ABROAD = 'Example Abroad Shop';
const POUNDS = 'Example Pound Shop';
const LARGE = 'Example Large Purchase';
const YEAR_AGO = 'Example Year Ago Shop';
const REFUND = 'Example Abroad Refund';
const UNCONVERTED = 'Example Franc Shop';
const PLAIN = 'Example Plain Shop';
const SECOND_AMOUNTS = {
  [ABROAD]: ['-€23.10', '-$25.00'],
  [POUNDS]: ['-£20.00', '-€23.40'],
  [LARGE]: ['-£1,234,567.89', '-€1,444,444.43'],
  [YEAR_AGO]: ['-£1,234,567.89', '-€1,444,444.43'],
  [REFUND]: ['+€9.00', '+$10.00'],
  [UNCONVERTED]: ['-CHF 5.00'],
  [PLAIN]: ['-€10.00'],
};

test('a payment in another currency shows a second amount under its own, and only a narrow row sorted by amount grows for it', async ({
  page,
  bankData,
}) => {
  test.slow();
  const inEuros = (instructedAmount: string) => ({instructedAmount, instructedCurrency: 'EUR'});
  const inDollars = (instructedAmount: string) => ({instructedAmount, instructedCurrency: 'USD'});
  await bankData({
    accounts: [
      {
        transactions: [
          payment(ABROAD, {amount: '-23.10', ...inDollars('25.00')}),
          payment(REFUND, {amount: '9.00', category: 'REFUND', ...inDollars('10.00')}),
          payment(PLAIN, {amount: '-10.00', ...inEuros('10.00')}),
        ],
      },
    ],
  });
  const chosen = await page.request.put(`${API_URL}/reporting-currency`, {
    data: {currency: 'EUR'} satisfies ReportingCurrencyUpdateRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(chosen.ok()).toBe(true);
  await bankData({
    accounts: [
      {
        currency: 'GBP',
        transactions: [
          payment(POUNDS, {amount: '-20.00', ...inEuros('23.40')}),
          payment(LARGE, {amount: '-1234567.89', ...inEuros('1444444.43')}),
          payment(YEAR_AGO, {
            amount: '-1234567.89',
            bookingDate: '2025-06-18',
            ...inEuros('1444444.43'),
          }),
        ],
      },
      {
        currency: 'CHF',
        transactions: [payment(UNCONVERTED, {amount: '-5.00', ...inDollars('6.00')})],
      },
    ],
  });
  await page.clock.setFixedTime(TODAY);
  for (const [width, at, path] of [
    [1440, atUsualText, '/transactions'],
    [1440, atLargeText, '/transactions'],
    [1000, atLargeText, BY_AMOUNT],
    [390, atUsualText, '/transactions'],
    [390, atUsualText, BY_AMOUNT],
    [320, atUsualText, '/transactions'],
    [320, atUsualText, BY_AMOUNT],
    [320, atLargeText, '/transactions'],
    [390, atLargeText, BY_AMOUNT],
    [360, atLargeText, BY_AMOUNT],
    [320, atLargeText, BY_AMOUNT],
    [250, atUsualText, BY_AMOUNT],
  ] as const) {
    await page.setViewportSize({width, height: 900});
    await page.goto(path);
    await expect(transactionList(page).rows).toHaveCount(7);
    for (const [name, amounts] of Object.entries(SECOND_AMOUNTS))
      await expect(transactionRow(page, name).amounts).toHaveText(amounts);
    await at(page, async () => {
      const heightsOf = (names: string[]) =>
        Promise.all(
          names.map(async (name) => (await boxOf(transactionRow(page, name).open)).height),
        );
      const grows = path === BY_AMOUNT && (width === 250 || (width < 1000 && at === atLargeText));
      const others = path === BY_AMOUNT ? [LARGE, YEAR_AGO] : [];
      const second = await heightsOf([ABROAD, POUNDS, REFUND, ...others]);
      const plain = await heightsOf([UNCONVERTED, PLAIN]);
      const heights = grows ? plain : [...plain, ...second];
      const where = `${path} at ${width}px${at === atLargeText ? ', 150% text' : ''}`;
      expect(new Set(heights).size, `${where}: ${heights.join(', ')}`).toBe(1);
      expect(Math.min(...second), where).toBeGreaterThanOrEqual(plain[0]);
      expect(await brokenAmounts(page.getByRole('main')), where).toEqual([]);
      const {open, line, amounts} = transactionRow(page, YEAR_AGO);
      const [row, detail, ...figures] = await Promise.all([
        boxOf(open),
        boxOf(line),
        ...(await allOf(amounts)).map(boxOf),
      ]);
      expect(detail.width, `${where}: the category stays readable`).toBeGreaterThanOrEqual(
        at === atLargeText && path === BY_AMOUNT ? 80 : 30,
      );
      for (const figure of figures) {
        expect(figure.x, where).toBeGreaterThanOrEqual(row.x);
        expect(figure.y + figure.height, where).toBeLessThanOrEqual(row.y + row.height);
        expect(
          figure.x + figure.width - (figures[0].x + figures[0].width),
          `${where}: the amounts end together`,
        ).toBeCloseTo(0, 0);
      }
      await expectNoHorizontalOverflow(page);
    });
  }

  await expect(transactionRow(page, POUNDS).open).toHaveAccessibleName(
    /-£20\.00 In your main currency -€23\.40$/,
  );
  await expect(transactionRow(page, ABROAD).open).toHaveAccessibleName(
    /-€23\.10 Original amount -\$25\.00$/,
  );
});

for (const [width, at] of [
  [1440, atUsualText],
  [1440, atLargeText],
  [390, atUsualText],
  [390, atLargeText],
] as const)
  test(`sorted by amount at ${width}px${at === atLargeText ? ' and 150% text' : ''}, a page that brings a payment of another year leaves the rows already shown as they are`, async ({
    page,
    bankData,
  }) => {
    const thisYear = Array.from({length: 50}, (_, index) =>
      shopRow(index, '2026-10-30', {amount: `-${200 - index}.00`}),
    );
    const older = payment(YEAR_AGO, {amount: '-1.00', bookingDate: '2025-06-18'});
    await bankData({accounts: [{transactions: [...thisYear, older]}]});
    await page.clock.setFixedTime(TODAY);
    await page.setViewportSize({width, height: 900});
    await page.goto(BY_AMOUNT);
    await at(page, async () => {
      const list = transactionList(page);
      await expect(list.rows).toHaveCount(50);
      const shown = () =>
        list.rows.evaluateAll((rows) =>
          rows.slice(0, 50).map((row) => ({
            text: row.textContent,
            parts: [...row.querySelectorAll('span')].map((part) => {
              const {left, width} = part.getBoundingClientRect();
              return {left, width};
            }),
          })),
        );
      const before = await shown();
      await list.loadRows(51);
      await expect(transactionRow(page, YEAR_AGO).open).toContainText('18 Jun 2025');
      const after = await shown();
      expect(after.map(({text}) => text)).toEqual(before.map(({text}) => text));
      expect(layoutShifts(before, after)).toEqual([]);
    });
  });

test('at 390px and 150% text a page that brings the first second amount leaves the rows already shown in place, sorted by amount', async ({
  page,
  bankData,
}) => {
  const abroad = payment(ABROAD, {
    amount: '-23.10',
    instructedAmount: '25.00',
    instructedCurrency: 'USD',
  });
  const plain = Array.from({length: 50}, (_, index) =>
    shopRow(index, '2026-11-09', {amount: `-${200 - index}.00`}),
  );
  await bankData({accounts: [{transactions: [...plain, abroad]}]});
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 390, height: 900});
  await page.goto(BY_AMOUNT);
  await atLargeText(page, async () => {
    const list = transactionList(page);
    await expect(list.rows).toHaveCount(50);
    const places = () =>
      list.rows.evaluateAll((rows) =>
        rows.slice(0, 50).map((row) => {
          const {top, height} = row.getBoundingClientRect();
          return {top: top - rows[0].getBoundingClientRect().top, height};
        }),
      );
    const before = await places();
    await list.loadRows(51);
    await expect(transactionRow(page, ABROAD).amounts).toHaveText(['-€23.10', '-$25.00']);
    expect(layoutShifts(before, await places())).toEqual([]);
    const [grown, last] = await Promise.all(
      [transactionRow(page, ABROAD).open, rowParts(list.rows.nth(49)).open].map(boxOf),
    );
    expect(grown.height).toBeGreaterThan(last.height);
  });
});

test('the totals beside the list are grey until they arrive, and stand where the grey ones did', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: [shopRow(0, '2026-11-09')]}]});
  await page.setViewportSize({width: 1440, height: 900});
  const release = await holdRequests(page, /\/bank-transactions\/totals(\?|$)/);
  const {totals, rows} = transactionList(page);
  const grey = totals.locator('.word-bone');
  const places = async () => Promise.all((await allOf(totals.getByRole('listitem'))).map(boxOf));
  let loading;
  try {
    await page.goto('/transactions');
    await expect(rows).toHaveCount(1);
    await expect(grey).toHaveCount(3);
    loading = await places();
  } finally {
    release();
  }
  await expect(totals.getByText('€0.00')).toBeVisible();
  await expect(grey).toHaveCount(0);
  expect(layoutShifts(loading, await places())).toEqual([]);
});

const PHONE_STATES = ['hovered', 'pressed', 'focused'] as const;
const DESK_STATES = [...PHONE_STATES, 'open'] as const;

for (const [width, theme, scale, shown] of [
  [320, 'dark', 1, PHONE_STATES],
  [390, 'light', 1, PHONE_STATES],
  [390, 'dark', 1, PHONE_STATES],
  [412, 'light', 2.625, PHONE_STATES],
  [1000, 'light', 1, DESK_STATES],
  [1000, 'dark', 1, DESK_STATES],
  [1440, 'dark', 1, DESK_STATES],
] as const)
  test.describe(`at ${width}px and ${scale}x in ${theme}`, () => {
    test.use({deviceScaleFactor: scale});

    test(`a ${shown.join(' or ')} row shows nothing beside the day heading or the search line it passes under`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      const transactions = Array.from({length: 40}, (_, index) => shopRow(index, '2026-11-09'));
      await bankData({accounts: [{transactions}]});
      await page.clock.setFixedTime(TODAY);
      await storeTheme(page, theme);
      await page.setViewportSize({width, height: 900});
      await page.goto('/transactions');
      await expectTheme(page, theme);
      const list = transactionList(page);
      const heading = list.dayLabel('Monday 9 November');
      const {open: row} = rowParts(list.rows.nth(12));
      const awayFromRows = () => page.mouse.move(0, 0);
      const pastBar = async (bar: Locator) => {
        const [rowBox, barBox] = await Promise.all([row, bar].map(boxOf));
        return rowBox.y + rowBox.height - barBox.y - barBox.height;
      };
      const passUnder = async (bar: Locator) => {
        await wheelPage(page.getByRole('main'), (await pastBar(bar)) - 14);
        await awayFromRows();
        await animationsSettled(row);
        expect(Math.abs((await pastBar(bar)) - 14)).toBeLessThan(1);
      };
      const shows = async (bar: Locator) => {
        await animationsSettled(row);
        return (await bandAcross(bar)).toString('base64');
      };

      const states = {
        hovered: async () => {
          const box = await boxOf(row);
          await page.mouse.move(box.x + box.width / 2, box.y + box.height - 4);
          await expect(row).toHaveCSS('cursor', 'pointer');
          return awayFromRows;
        },
        pressed: async () => {
          await states.hovered();
          await page.mouse.down();
          return async () => {
            await awayFromRows();
            await page.mouse.up();
            await page.evaluate(() => getSelection()!.removeAllRanges());
          };
        },
        open: async () => {
          const box = await boxOf(row);
          await page.mouse.click(box.x + box.width / 2, box.y + box.height - 4);
          await expect(row).toHaveAttribute('aria-current', 'true');
          await awayFromRows();
          return async () => {
            await transactionDetails(page).close.click();
            await expect(row).not.toHaveAttribute('aria-current');
            await awayFromRows();
          };
        },
        focused: async () => {
          await row.press('Shift');
          await expect(row).toBeFocused();
          return () => row.blur();
        },
      };

      await expect(row).toBeVisible();
      await wheelPage(page.getByRole('main'), 300);
      for (const bar of [heading, list.toolbar]) {
        await passUnder(bar);
        const alone = await shows(bar);
        for (const state of shown) {
          const leave = await states[state]();
          expect(await shows(bar), state).toBe(alone);
          await leave();
        }
      }
    });
  });
