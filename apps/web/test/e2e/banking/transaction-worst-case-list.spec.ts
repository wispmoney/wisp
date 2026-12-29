import type {Locator, Page} from '@playwright/test';
import type {TagWithCount, TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {TODAY, shopRow} from '../../data/test-bank-data.data';
import {
  CAFE,
  CLOSED_NAME,
  PAYROLL_REFERENCE,
  SAVINGS_NAME,
  STUDIO,
  UNCONVERTED,
  WORST_ALIAS,
  WORST_TITLES,
  worstCaseBank,
  worstRows,
} from '../../data/transaction-worst-case.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  createVerifiedAccount,
  expect,
  rowParts,
  test,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {
  allOf,
  animationsSettled,
  atLargeText,
  boxOf,
  brokenAmounts,
  brokenWords,
  expectNoHorizontalOverflow,
  expectTheme,
  layoutShifts,
  storeTheme,
  visibleText,
} from '../../utils/layout';
import {categoryWhole, overWaitingLimit, seedWorstCase} from '../../utils/worst-case';

test.use({timezoneId: 'Europe/Amsterdam'});

async function signInAsNewUser(page: Page) {
  const account = await createVerifiedAccount(page.request);
  const login = await page.request.post(`${API_URL}/auth/login`, {
    headers: APP_ORIGIN_HEADERS,
    data: {email: account.email, password: account.password},
  });
  expect(login.status()).toBe(200);
  await page.request.patch(`${API_URL}/accounts/me`, {
    headers: APP_ORIGIN_HEADERS,
    data: {name: 'Example Person'},
  });
}

const WAITING_NOTE =
  '52,840 transactions are over the AI limit and will be categorized from 28 Oct 2027.';
const WAITING_NOTE_BODY = 'You can choose their categories yourself now. AI allowance';

const endsInEllipsis = (line: Locator) =>
  line.evaluate((element) =>
    [element, element.parentElement!].some(
      (box) => getComputedStyle(box).textOverflow === 'ellipsis',
    ),
  );

async function openWaitingNote(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
  width: number,
) {
  await seedWorstCase(
    page,
    bankData,
    worstCaseBank({
      current: [
        worstRows.studio,
        worstRows.unconverted,
        {
          ...worstRows.cafe,
          amount: '-12.50',
          currency: 'EUR',
          instructedAmount: undefined,
          instructedCurrency: undefined,
          category: null,
          categoryStatus: 'PENDING',
          categoryWaitingUntil: '2027-10-28',
        },
      ],
      closed: [],
    }),
  );
  await overWaitingLimit(page);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width, height: 900});
  await page.goto('/transactions');
  const list = transactionList(page);
  await expect(list.rows).toHaveCount(4);
  await page.addStyleTag({content: 'html { font-size: 150%; }'});
  await animationsSettled(page.locator('body'));
  const note = list.waitingNote;
  await expect(note.getByRole('heading')).toHaveText(WAITING_NOTE);
  await expect(note).toContainText(WAITING_NOTE_BODY);
  const row = transactionRow(page, CAFE);
  await expect(row.line).toHaveText(/^Waiting( · |$)/);
  const [line, rowBox, main, noteBox, close, show, linkLines] = await Promise.all([
    boxOf(row.line.locator('xpath=ancestor-or-self::*[contains(@class, "truncate")][1]')),
    boxOf(row.root),
    boxOf(page.getByRole('main')),
    boxOf(note),
    boxOf(note.getByRole('button', {name: 'Close'})),
    boxOf(note.getByRole('button', {name: 'Show'})),
    note.getByRole('link', {name: 'AI allowance'}).evaluate((element) => {
      const lineHeight = parseFloat(getComputedStyle(element.parentElement!).lineHeight);
      return [...element.getClientRects()].map((part) => part.height - lineHeight);
    }),
  ]);
  expect(line.x + line.width, 'the line inside its row').toBeLessThanOrEqual(
    rowBox.x + rowBox.width + 1,
  );
  expect(await endsInEllipsis(row.line), 'a long line ends in an ellipsis').toBe(true);
  expect(noteBox.x + noteBox.width).toBeLessThanOrEqual(main.x + main.width + 1);
  expect(await note.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await brokenWords(note)).toEqual([]);
  expect(
    linkLines.every((over) => over <= 1),
    'The link keeps its sentence’s line height',
  ).toBe(true);
  expect(close.x + close.width, 'Close at the right end').toBeGreaterThanOrEqual(
    noteBox.x + noteBox.width - 24,
  );
  return {closeOffShow: Math.abs(close.y + close.height / 2 - (show.y + show.height / 2))};
}

test('fits the waiting note and keeps a row’s Waiting label inside its row at 150% text at 1440px', async ({
  page,
  bankData,
}) => {
  test.slow();
  const {closeOffShow} = await openWaitingNote(page, bankData, 1440);
  expect(closeOffShow, 'Close beside Show').toBeLessThanOrEqual(1);
  await expectNoHorizontalOverflow(page);
});

test('fits the waiting note and keeps a row’s Waiting label inside its row at 150% text at 320px', async ({
  page,
  bankData,
}) => {
  test.slow();
  const {closeOffShow} = await openWaitingNote(page, bankData, 320);
  expect(closeOffShow, 'Close beside Show').toBeLessThanOrEqual(1);
  await expectNoHorizontalOverflow(page);
});

async function expectColumnsAligned(page: Page, accounts: string) {
  const list = transactionList(page);
  const boxes = await Promise.all(
    (await allOf(list.rows)).map(async (row) => {
      const {line, amount} = rowParts(row);
      const [category, figure] = await Promise.all([boxOf(line), boxOf(amount)]);
      return {category, figure};
    }),
  );
  expect(
    new Set(boxes.map(({category}) => Math.round(category.x))).size,
    `Category column with ${accounts} accounts`,
  ).toBe(1);
  expect(
    new Set(boxes.map(({figure}) => Math.round(figure.x + figure.width))).size,
    `Amount column with ${accounts} accounts`,
  ).toBe(1);
  for (const {category, figure} of boxes)
    expect(category.x + category.width).toBeLessThanOrEqual(figure.x);
  await expectNoHorizontalOverflow(page);
  return Math.round((await boxOf(rowParts(list.rows.first()).line)).x);
}

test('keeps rows, tiles and the Category column in place with worst-case values', async ({
  page,
  bankData,
}) => {
  test.slow();
  await page.setViewportSize({width: 1440, height: 900});
  await page.clock.setFixedTime(TODAY);
  const list = transactionList(page);
  const account = (title: string) => transactionRow(page, title).account;
  await seedWorstCase(page, bankData, {
    bankName: worstCaseBank().bankName,
    accounts: [
      {
        alias: WORST_ALIAS,
        transactions: [worstRows.studio, worstRows.unconverted, worstRows.payroll, worstRows.cafe],
      },
    ],
  });
  await page.goto('/transactions');
  await expect(list.rows).toHaveCount(4);
  await expect(account(PAYROLL_REFERENCE)).toHaveCount(0);
  const oneAccount = await expectColumnsAligned(page, 'one');

  await signInAsNewUser(page);
  await seedWorstCase(page, bankData);
  await page.goto('/transactions');
  await expect(list.rows).toHaveCount(4);
  await expect(account(PAYROLL_REFERENCE)).toHaveText(SAVINGS_NAME);
  await expect(account(UNCONVERTED)).toHaveText(WORST_ALIAS);
  await expect(account(CAFE)).toHaveText(CLOSED_NAME);
  expect(await expectColumnsAligned(page, 'several'), 'Category column').toBe(oneAccount);
});

const PHONE_LINES = [/^Waiting · /, /^Categorizing… · /, /^Left out · /, /^Hidden account · /];

const WIDTHS = [
  {
    width: 1440,
    totals: 'Spending €12,345,678.90',
    lines: ['Waiting', 'Categorizing…', 'Left out', 'Hidden account'],
    sizes: {row: 51, tile: 32},
  },
  {width: 390, totals: '', lines: PHONE_LINES, sizes: {row: 64, tile: 39}},
  {width: 320, totals: '', lines: PHONE_LINES, sizes: {row: 64, tile: 39}},
];

async function openWorstCase(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
  {
    width,
    theme,
    path = '/transactions',
    now = TODAY,
  }: {width: number; theme: 'light' | 'dark'; path?: string; now?: Date},
) {
  await storeTheme(page, theme);
  await seedWorstCase(page, bankData);
  await page.clock.setFixedTime(now);
  await page.setViewportSize({width, height: 900});
  await page.goto(path);
  await expectTheme(page, theme);
  const list = transactionList(page);
  await expect(list.rows).toHaveCount(4);
  return list;
}

const cutOff = (totals: Element[]) =>
  totals
    .filter((total) => {
      const box = total.getBoundingClientRect();
      const heading = total.closest('[data-group-heading]')!.getBoundingClientRect();
      const title = total.closest('[data-group-heading]')!.querySelector('h2')!;
      const day = title.getBoundingClientRect();
      const over = box.top < day.bottom - 1 && box.left < day.right;
      return box.right > heading.right + 0.5 || over;
    })
    .map((total) => total.textContent);

const cutDates = (days: Element[]) =>
  days.filter((day) => day.scrollWidth > day.clientWidth + 1).map((day) => day.textContent);

const totalsText = async ({totals}: ReturnType<typeof transactionList>) =>
  (await totals.count()) ? visibleText(totals) : '';

const rowSizes = (page: Page) =>
  Promise.all(
    WORST_TITLES.map(async (title) => {
      const row = transactionRow(page, title);
      const [open, tile] = await Promise.all([boxOf(row.open), boxOf(row.tile)]);
      const fits = await row.root.evaluate((item) => {
        const box = item.getBoundingClientRect();
        const spans = [...item.querySelectorAll<HTMLElement>('[data-transaction-row] span')];
        return spans
          .filter(
            (span) =>
              span.textContent &&
              !span.classList.contains('sr-only') &&
              !['inline', 'contents'].includes(getComputedStyle(span).display) &&
              span.getBoundingClientRect().width > 0,
          )
          .every((span) => {
            const text = span.getBoundingClientRect();
            return text.right <= box.right + 1 && text.left >= box.left - 1;
          });
      });
      const amountWhole = await row.amount.evaluate(
        (amount) => amount.scrollWidth <= amount.clientWidth + 1,
      );
      return {row: Math.round(open.height), tile: Math.round(tile.width), fits, amountWhole};
    }),
  );

for (const theme of ['light', 'dark'] as const) {
  for (const {width, totals, lines, sizes} of WIDTHS) {
    test(`shows placeholder rows as high as the worst-case rows at ${width}px in ${theme}`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      await storeTheme(page, theme);
      await seedWorstCase(
        page,
        bankData,
        worstCaseBank({
          current: [
            worstRows.studio,
            worstRows.unconverted,
            ...Array.from({length: 30}, (_, index) => shopRow(20 + index, '2026-11-09')),
          ],
        }),
      );
      const list = transactionList(page);
      const placeholders = page.getByRole('main').locator('[aria-busy="true"] [data-bone-row]');
      const releaseList = await holdRequests(page, /\/bank-transactions\?/);
      const loading = page.getByRole('main').locator('[aria-busy="true"] [data-group-heading]');
      let placeholder: number;
      let heading;
      try {
        await page.clock.setFixedTime(TODAY);
        await page.setViewportSize({width, height: 900});
        await page.goto('/transactions');
        await expectTheme(page, theme);
        await expect(placeholders.first()).toBeVisible();
        await expect(list.waitingNote).toBeVisible();
        await expect(page.getByRole('heading', {name: 'No transactions yet'})).toHaveCount(0);
        await expectNoHorizontalOverflow(page);
        placeholder = Math.round((await boxOf(placeholders.first())).height);
        heading = await boxOf(loading.first());
        await atLargeText(page, async () => {
          const strayMarks = await placeholders.evaluateAll(
            (rows) =>
              rows.filter((row) => {
                const [own, mark] = [row, row.querySelector('.size-mark')!].map((part) =>
                  part.getBoundingClientRect(),
                );
                return mark.top < own.top || mark.bottom > own.bottom;
              }).length,
          );
          expect(strayMarks).toBe(0);
        });
      } finally {
        releaseList();
      }
      await expect(list.rows).toHaveCount(34);
      await expect(list.dayTotals).toHaveCount(2);
      const row = await boxOf(rowParts(list.rows.nth(5)).open);
      expect(placeholder, `${width}px placeholder`).toBe(Math.round(row.height));
      const arrived = await boxOf(list.dayHeadings.first().locator('xpath=..'));
      expect(layoutShifts(heading, arrived), "the first day's heading").toEqual([]);
    });

    test(`fits the worst-case rows, day totals and side totals at ${width}px in ${theme}`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      const list = await openWorstCase(page, bankData, {width, theme});
      await expect(list.waitingNote.getByRole('heading')).toHaveText(
        '1 transaction is over the AI limit and will be categorized from 28 Oct 2027.',
      );
      await expect(list.dayTotals).toHaveText(['Day total +€86,419,753.20', 'Day total €0.00']);
      await expect.poll(() => totalsText(list)).toContain(totals);
      for (const [index, title] of WORST_TITLES.entries())
        await expect(transactionRow(page, title).line).toHaveText(lines[index]);
      expect(await rowSizes(page), `${width}px`).toEqual(
        Array(4).fill({...sizes, fits: true, amountWhole: true}),
      );
      const leftOutRow = transactionRow(page, UNCONVERTED);
      await expect(leftOutRow.leftOut).toHaveCount(1);
      await expect(leftOutRow.amount).toHaveCSS('text-decoration-line', 'line-through');
      await expect(transactionRow(page, STUDIO).amount).toHaveText('-€12,345,678.90');
      await expect(leftOutRow.amount).toHaveText('-CHF 12,345,678.90');
      expect(await brokenAmounts(page.getByRole('main'))).toEqual([]);
      await expectNoHorizontalOverflow(page);
    });
  }

  for (const width of [390, 320]) {
    test(`at ${width}px in ${theme} a worst-case row's category stays whole at the start of its line`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      await openWorstCase(page, bankData, {width, theme});
      const categories = ['Waiting', 'Categorizing…', 'Left out', 'Hidden account'];
      const whole = await Promise.all(
        WORST_TITLES.map((title, index) =>
          categoryWhole(transactionRow(page, title).line, categories[index]),
        ),
      );
      expect(whole, `${width}px categories`).toEqual(Array(4).fill(true));
    });

    test(`at ${width}px in ${theme} the worst-case rows ordered by amount keep their dates and amounts whole, and end a long line in an ellipsis`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      const path = `/transactions?sort=${encodeURIComponent('{"by":"amount","order":"DESC"}')}`;
      const {sorted} = await openWorstCase(page, bankData, {width, theme, path});
      await expect(sorted).toBeVisible();
      for (const {tile, fits, amountWhole} of await rowSizes(page))
        expect({tile, fits, amountWhole}).toEqual({tile: 39, fits: true, amountWhole: true});
      for (const [title, day] of [
        [STUDIO, '10 Nov 2026'],
        [PAYROLL_REFERENCE, '10 Nov 2026'],
        [UNCONVERTED, '9 Nov 2026'],
        [CAFE, '9 Nov 2026'],
      ]) {
        const {open, line} = transactionRow(page, title);
        await expect(open.getByText(day, {exact: true})).toBeVisible();
        expect(await endsInEllipsis(line), title).toBe(true);
      }
      expect(await brokenAmounts(page.getByRole('main'))).toEqual([]);
      await expectNoHorizontalOverflow(page);
      await atLargeText(page, async () => {
        for (const {fits, amountWhole} of await rowSizes(page))
          expect({fits, amountWhole}, '150% text').toEqual({fits: true, amountWhole: true});
        expect(await brokenAmounts(page.getByRole('main')), '150% text').toEqual([]);
        await expectNoHorizontalOverflow(page);
      });
    });
  }
}

for (const width of [390, 320])
  test(`at ${width}px and 150% text the worst-case rows, their amounts, the days and their totals stay whole`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    const list = await openWorstCase(page, bankData, {
      width,
      theme: 'light',
      now: new Date('2026-11-20T12:00:00.000Z'),
    });
    await expect(list.dayTotals).toHaveText(['Day total +€86,419,753.20', 'Day total €0.00']);
    await expect(list.dayHeadings).toHaveText([/10 Nov$/, /9 Nov$/]);
    await atLargeText(page, async () => {
      await expectNoHorizontalOverflow(page);
      expect(await list.dayTotals.evaluateAll(cutOff)).toEqual([]);
      expect(await list.dayHeadings.evaluateAll(cutDates)).toEqual([]);
      for (const {fits, amountWhole} of await rowSizes(page))
        expect({fits, amountWhole}).toEqual({fits: true, amountWhole: true});
    });
  });

for (const width of [390, 320])
  test(`at ${width}px and 150% text a found row with a nine-digit amount shows its icon, name, category and whole amount apart`, async ({
    page,
    bankData,
  }) => {
    await bankData({
      accounts: [
        {
          transactions: [
            {
              amount: '-123456789.12',
              bookingDate: '2026-11-09',
              description: 'Example Market',
              category: 'GROCERIES',
            },
          ],
        },
      ],
    });
    await page.clock.setFixedTime(TODAY);
    await page.setViewportSize({width, height: 900});
    await page.goto('/transactions?search=Example');
    const {root, open, tile, amount} = transactionRow(page, 'Example Market');
    await expect(amount).toHaveText('-€123,456,789.12');
    await atLargeText(page, async () => {
      const parts = await Promise.all(
        [
          tile,
          open.locator('.truncate').filter({hasText: 'Example Market'}).first(),
          open.getByText('Groceries', {exact: true}).filter({visible: true}).first(),
          amount,
        ].map(boxOf),
      );
      const touching = parts.flatMap((a, index) =>
        parts
          .slice(index + 1)
          .filter(
            (b) =>
              a.x < b.x + b.width &&
              b.x < a.x + a.width &&
              a.y < b.y + b.height - 2 &&
              b.y < a.y + a.height - 2,
          ),
      );
      expect(touching).toEqual([]);
      for (const {width: shown} of parts) expect(shown).toBeGreaterThanOrEqual(30);
      expect(await brokenAmounts(root)).toEqual([]);
      await expectNoHorizontalOverflow(page);
    });
  });

for (const width of [320, 390, 1440])
  test(`at ${width}px the page with every filter in force has no sideways scroll, at 150% text too`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    const tag = {name: 'Example renovation of kitchen', color: 'blue' as const};
    const {bankAccounts} = await seedWorstCase(
      page,
      bankData,
      worstCaseBank({current: [{...worstRows.studio, tags: [tag]}, worstRows.unconverted]}),
    );
    const read = await page.request.get(`${API_URL}/tags`);
    const tags = (await read.json()) as TagWithCount[];
    const list = transactionList(page);
    const address = new URLSearchParams({
      search: 'Example words that a long search holds without a break in it',
      date: JSON.stringify({from: '2026-01-01', to: '2026-11-10'}),
      merchantGroup: `b_${'0'.repeat(32)}`,
      categories: JSON.stringify(['HOUSING_AND_UTILITIES', 'TAXES_AND_GOVERNMENT']),
      amount: JSON.stringify({min: '1234567.89', max: '98765432.10'}),
      bankAccountIds: JSON.stringify([bankAccounts[0].id]),
      cashFlows: JSON.stringify(['CURRENCY_EXCHANGE']),
      tagIds: JSON.stringify([tags[0].id]),
      categorySources: JSON.stringify(['MANUAL', 'AI']),
      categoryStatuses: JSON.stringify(['CATEGORIZING']),
      baseAmount: 'MISSING',
      recurringSeriesKey: '0'.repeat(32),
      incomeSource: 'Example income source with a long name',
      uncategorized: 'true',
      sort: JSON.stringify({by: 'amount', order: 'DESC'}),
    });
    await page.clock.setFixedTime(TODAY);
    await page.setViewportSize({width, height: 900});
    await page.goto(`/transactions?${address.toString()}`);
    const filters = [...address.keys()].filter((key) => key !== 'search');
    const chips = () =>
      list.chips.evaluateAll((all) =>
        all.map((chip) => (chip as HTMLElement).dataset.testid!.replace('filter-chip-', '')),
      );
    await expect.poll(async () => (await chips()).sort()).toEqual(filters.sort());
    await expectNoHorizontalOverflow(page);
    await atLargeText(page, () => expectNoHorizontalOverflow(page));
  });
