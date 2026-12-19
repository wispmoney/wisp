import type {Locator, Page} from '@playwright/test';
import {
  BANK_TRANSACTION_MAX_TAGS,
  type BankTransactionReviewCounts,
  type BankTransactionsResponse,
  TAG_COLORS,
  type Tag,
  type TestBankDataRequest,
  type TestBankDataResponse,
  type UpdateBankAccountRequest,
} from '@wisp/contracts';

import {TODAY, shopRow} from '../../data/test-bank-data.data';
import {
  CAFE,
  CLOSED_NAME,
  PAYROLL_REFERENCE,
  SAVINGS_IBAN,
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
import {
  animationsSettled,
  boxOf,
  brokenAmounts,
  expectNoHorizontalOverflow,
  expectTheme,
  storeTheme,
  visibleText,
} from '../../utils/layout';
import {holdRequests} from '../../utils/requests';

test.use({timezoneId: 'Europe/Amsterdam'});

const headers = APP_ORIGIN_HEADERS;

async function seedWorstCase(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
  request: TestBankDataRequest = worstCaseBank(),
) {
  const {connectionId, bankAccounts} = await bankData(request);
  const [current, , closed] = bankAccounts;
  if (closed) {
    const hide = await page.request.patch(
      `${API_URL}/bank-connections/${connectionId}/accounts/${closed.id}`,
      {headers, data: {isHidden: true} satisfies UpdateBankAccountRequest},
    );
    expect(hide.status()).toBe(200);
  }
  const tagIds: string[] = [];
  for (let index = 0; index < BANK_TRANSACTION_MAX_TAGS; index++) {
    const created = await page.request.post(`${API_URL}/tags`, {
      headers,
      data: {
        name: `Verbouwing-en-onderhoud-woonkamer-26-${String(index).padStart(2, '0')}`,
        color: TAG_COLORS[index % TAG_COLORS.length],
      },
    });
    tagIds.push(((await created.json()) as Tag).id);
  }
  for (const [id, count] of [
    [current.transactionIds[0], BANK_TRANSACTION_MAX_TAGS],
    [closed?.transactionIds[0], 3],
  ] as const) {
    if (!id) continue;
    const tagged = await page.request.put(`${API_URL}/bank-transactions/${id}/tags`, {
      headers,
      data: {tagIds: tagIds.slice(0, count)},
    });
    expect(tagged.status()).toBe(200);
  }
}

async function signInAsNewUser(page: Page) {
  const account = await createVerifiedAccount(page.request);
  const login = await page.request.post(`${API_URL}/auth/login`, {
    headers,
    data: {email: account.email, password: account.password},
  });
  expect(login.status()).toBe(200);
  await page.request.patch(`${API_URL}/accounts/me`, {headers, data: {name: 'Example Person'}});
}

async function overWaitingLimit(page: Page) {
  await page.route('**/bank-transactions/review-counts', async (route) => {
    const counts = (await (await route.fetch()).json()) as BankTransactionReviewCounts;
    await route.fulfill({
      json: {
        ...counts,
        waiting: 52840,
        waitingUntil: '2027-10-28',
      } satisfies BankTransactionReviewCounts,
    });
  });
}

async function ownTransferWaiting(page: Page) {
  await page.route(/\/bank-transactions\?/, async (route) => {
    const reply = (await (await route.fetch()).json()) as BankTransactionsResponse;
    await route.fulfill({
      json: {
        ...reply,
        transactions: reply.transactions.map((transaction) =>
          transaction.ownTransfer
            ? {...transaction, categoryWaitingUntil: '2027-10-28'}
            : transaction,
        ),
      } satisfies BankTransactionsResponse,
    });
  });
}

const amountCell = (row: Locator) => rowParts(row).amount.locator('xpath=..');

const WAITING_NOTE =
  '52,840 transactions are over the AI limit and will be categorized from 28 Oct 2027. You can choose their categories yourself now. AI allowance';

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
          counterpartyIban: SAVINGS_IBAN,
          category: null,
          categoryStatus: 'PENDING',
        },
      ],
      closed: [],
    }),
  );
  await overWaitingLimit(page);
  await ownTransferWaiting(page);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width, height: 900});
  await page.goto('/transactions');
  const list = transactionList(page);
  await expect(list.rows).toHaveCount(4);
  await page.addStyleTag({content: 'html { font-size: 150%; }'});
  await animationsSettled(page.locator('body'));
  const note = list.waitingNote;
  await expect(note).toContainText(WAITING_NOTE);
  const row = transactionRow(page, CAFE);
  await expect(row.line).toHaveText('Own transfer · Waiting');
  const [line, label, main, noteBox, close, show, linkLines] = await Promise.all([
    boxOf(row.line),
    boxOf(row.waiting),
    boxOf(page.getByRole('main')),
    boxOf(note),
    boxOf(note.getByRole('button', {name: 'Close'})),
    boxOf(note.getByRole('button', {name: 'Show'})),
    note.getByRole('link', {name: 'AI allowance'}).evaluate((element) => {
      const lineHeight = parseFloat(getComputedStyle(element.parentElement!).lineHeight);
      return [...element.getClientRects()].map((part) => part.height - lineHeight);
    }),
  ]);
  expect(label.y + label.height, 'Waiting on its line').toBeLessThanOrEqual(
    line.y + line.height + 1,
  );
  expect(noteBox.x + noteBox.width).toBeLessThanOrEqual(main.x + main.width + 1);
  expect(await note.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(
    linkLines.every((over) => over <= 1),
    'The link keeps its sentence’s line height',
  ).toBe(true);
  expect(close.x + close.width, 'Close at the right end').toBeGreaterThanOrEqual(
    noteBox.x + noteBox.width - 16,
  );
  await expect(note, 'The note is a filled card').not.toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  );
  return {row, line, label, noteBox, close, show};
}

test('fits the waiting note and keeps a row’s Waiting label inside its line at 150% text at 1440px', async ({
  page,
  bankData,
}) => {
  test.slow();
  const {line, label, close, show} = await openWaitingNote(page, bankData, 1440);
  expect(label.x + label.width, 'Waiting inside its line').toBeLessThanOrEqual(
    line.x + line.width + 1,
  );
  expect(
    Math.abs(close.y + close.height / 2 - (show.y + show.height / 2)),
    'Close beside Show',
  ).toBeLessThanOrEqual(1);
  await expectNoHorizontalOverflow(page);
});

test('fits the waiting note and gives a row’s Waiting label the name’s room at 150% text at 320px', async ({
  page,
  bankData,
}) => {
  test.slow();
  const {row, noteBox, close} = await openWaitingNote(page, bankData, 320);
  expect(
    await row.waiting
      .locator('xpath=preceding-sibling::span[1]')
      .evaluate((name) => name.getBoundingClientRect().width),
  ).toBe(0);
  expect(close.y - noteBox.y, 'Close in the top corner').toBeLessThanOrEqual(4);
});

async function expectColumnsAligned(page: Page, accounts: string) {
  const list = transactionList(page);
  for (const [what, cell] of [
    ['Category', (row: Locator) => rowParts(row).line],
    ['Amount', amountCell],
  ] as const) {
    const xs = await Promise.all(
      (await list.rows.all()).map(async (row) => Math.round((await boxOf(cell(row))).x)),
    );
    expect(new Set(xs).size, `${what} column with ${accounts} accounts`).toBe(1);
  }
  for (const row of await list.rows.all()) {
    const {line} = rowParts(row);
    const [cell, name] = await Promise.all([boxOf(line), boxOf(line.locator('span').last())]);
    expect(name.x + name.width).toBeLessThanOrEqual(cell.x + cell.width + 1);
  }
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

const layoutOf = async (root: Locator, totals: Locator, wide: boolean) => {
  const footer = await boxOf(totals);
  const layout = await root.evaluate((element, wideList) => {
    const left = (part: Element) => Math.round(part.getBoundingClientRect().left);
    const first = element.querySelector('li')!;
    const [, category, account, amount] = Array.from(first.lastElementChild!.children);
    const heading = element.querySelector('ul')!.previousElementSibling!;
    const headingBox = heading.getBoundingClientRect();
    return {
      row: first.getBoundingClientRect().height,
      tile: first.querySelector('[aria-hidden="true"], .rounded-full')!.getBoundingClientRect()
        .width,
      columns: wideList ? [left(category), left(account), left(amount)] : null,
      heading: headingBox.height,
      dayTotalFromRight: Math.round(
        headingBox.right - heading.children[1].getBoundingClientRect().right,
      ),
    };
  }, wide);
  return {...layout, summary: {top: Math.round(footer.y), height: Math.round(footer.height)}};
};

const WIDTHS = [
  {
    width: 1440,
    wide: true,
    placeholderCells: [true, true, true, true],
    summary: 'Spent €12,345,678.90',
    sizes: {row: 44, tile: 24},
  },
  {
    width: 390,
    wide: false,
    placeholderCells: [true, false, false, true],
    summary: '4 transactions Net +€86,419,753.20',
    sizes: {row: 60, tile: 36},
  },
  {
    width: 320,
    wide: false,
    placeholderCells: [true, false, false, true],
    summary: '4 transactions Net +€86,419,753.20',
    sizes: {row: 60, tile: 36},
  },
];

async function openWorstCase(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
  {width, theme, path = '/transactions'}: {width: number; theme: 'light' | 'dark'; path?: string},
) {
  await storeTheme(page, theme);
  await seedWorstCase(page, bankData);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width, height: 900});
  await page.goto(path);
  await expectTheme(page, theme);
  const list = transactionList(page);
  await expect(list.rows).toHaveCount(4);
  return list;
}

const categoryCut = (line: Locator) =>
  line.evaluate((element) => {
    const category = element.lastElementChild!;
    const lineBox = element.getBoundingClientRect();
    const categoryBox = category.getBoundingClientRect();
    const fillsLine = Math.abs(categoryBox.right - lineBox.right) < 1;
    const overflowsLine =
      categoryBox.top < lineBox.top - 0.5 || categoryBox.bottom > lineBox.bottom + 0.5;
    const clipped = Array.from(category.children).some(
      (part) => part.scrollWidth > part.clientWidth,
    );
    return (clipped && !fillsLine) || overflowsLine;
  });

const categoryBesideDate = (line: Locator) =>
  line.evaluate(
    (element) =>
      Math.abs(
        element.lastElementChild!.getBoundingClientRect().top - element.getBoundingClientRect().top,
      ) < 1,
  );

const rowSizes = (page: Page) =>
  Promise.all(
    WORST_TITLES.map(async (title) => {
      const row = transactionRow(page, title);
      const [open, tile] = await Promise.all([boxOf(row.open), boxOf(row.tile)]);
      const amountFits = await amountCell(row.root).evaluate((amount) => {
        const box = amount.closest('li')!.getBoundingClientRect();
        return (
          amount.scrollWidth <= amount.clientWidth + 1 &&
          amount.getBoundingClientRect().right <= box.right + 1
        );
      });
      const marksFit = await row.open
        .getByRole('paragraph')
        .first()
        .evaluate((line) => {
          if (line.children.length < 2) return true;
          const marks = line.lastElementChild!;
          const name = line.firstElementChild!.getBoundingClientRect();
          const cell = line.parentElement!.getBoundingClientRect();
          const rowBox = line.closest('li')!.getBoundingClientRect();
          return (
            [marks, ...marks.querySelectorAll('*')].every((mark) => {
              const box = mark.getBoundingClientRect();
              return (
                box.right <= cell.right + 1 && box.right <= rowBox.right && box.left >= name.right
              );
            }) && name.width > 8
          );
        });
      return {row: Math.round(open.height), tile: Math.round(tile.width), amountFits, marksFit};
    }),
  );

for (const theme of ['light', 'dark'] as const) {
  for (const {width, wide, placeholderCells, summary, sizes} of WIDTHS) {
    test(`shows a placeholder shaped like the worst-case list at ${width}px in ${theme}`, async ({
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
      const skeleton = page.locator('[aria-busy="true"]');
      const placeholders = skeleton.locator('li');
      const releaseList = await holdRequests(page, /\/bank-transactions\?/);
      let placeholder;
      try {
        await page.clock.setFixedTime(TODAY);
        await page.setViewportSize({width, height: 2160});
        await page.goto('/transactions');
        await expectTheme(page, theme);
        await expect(placeholders.first()).toBeVisible();
        await expect(page.getByRole('heading', {name: 'No transactions yet'})).toHaveCount(0);
        const totalsTop = Math.round((await boxOf(list.totals)).y);
        expect(
          await skeleton.evaluate(
            (root, top) => ({
              rowsReachSummary:
                Math.max(
                  ...Array.from(root.querySelectorAll('li'), (item) =>
                    Math.round(item.getBoundingClientRect().bottom),
                  ),
                ) >= top,
              pageScrolls: [document.documentElement, root.closest('[data-page-scroller]')!].some(
                (scroller) => scroller.scrollHeight > scroller.clientHeight,
              ),
            }),
            totalsTop,
          ),
          `${width}px placeholder in a tall window`,
        ).toEqual({rowsReachSummary: true, pageScrolls: false});
        await page.setViewportSize({width, height: 900});
        await expect
          .poll(() =>
            placeholders
              .first()
              .evaluate((item) =>
                Array.from(item.lastElementChild!.children, (cell) =>
                  Boolean(cell.firstElementChild?.getBoundingClientRect().width),
                ),
              ),
          )
          .toEqual(placeholderCells);
        placeholder = await layoutOf(skeleton, list.totals, wide);
      } finally {
        releaseList();
      }
      await expect(list.rows).toHaveCount(34);
      await expect(list.dayTotals).toHaveCount(2);
      await expect(list.totals).toBeVisible();
      expect(placeholder, `${width}px placeholder`).toEqual(
        await layoutOf(list.day('Today').locator('xpath=..'), list.totals, wide),
      );
    });

    test(`fits the worst-case rows, day totals and summary line at ${width}px in ${theme}`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      const list = await openWorstCase(page, bankData, {width, theme});
      await expect(list.waitingNote).toContainText(
        '1 transaction is over the AI limit and will be categorized from 28 Oct 2027. You can choose their categories yourself now. AI allowance',
      );
      await expect(list.dayTotals).toHaveText(['Day total -€12,345,678.90 · +€98,765,432.10']);
      await expect.poll(() => visibleText(list.totals)).toContain(summary);
      expect(await rowSizes(page), `${width}px`).toEqual(
        Array(4).fill({...sizes, amountFits: true, marksFit: true}),
      );
      const leftOutRow = transactionRow(page, UNCONVERTED);
      await expect(leftOutRow.leftOut).toHaveText('Left out');
      const [amountBox, markerBox] = await Promise.all([
        boxOf(amountCell(leftOutRow.root)),
        boxOf(leftOutRow.leftOut),
      ]);
      expect(markerBox.y, `${width}px marker under the amount`).toBeGreaterThanOrEqual(
        amountBox.y + amountBox.height - 1,
      );
      expect(Math.abs(markerBox.x + markerBox.width - amountBox.x - amountBox.width)).toBeLessThan(
        1,
      );
      expect(markerBox.width).toBeLessThan(amountBox.width / 2);
      await expect(transactionRow(page, STUDIO).amount).toHaveText('-€12,345,678.90');
      await expect(leftOutRow.amount).toHaveText('-CHF 12,345,678.90');
      await expect(leftOutRow.line).toHaveText('Uncategorized');
      expect(await brokenAmounts(page.getByRole('main'))).toEqual([]);
      await expectNoHorizontalOverflow(page);
    });
  }

  for (const width of [390, 320]) {
    test(`at ${width}px in ${theme} a worst-case row's category stays whole on the date line, in either order`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      const list = await openWorstCase(page, bankData, {width, theme});
      const lineOf = (title: string) => transactionRow(page, title).line;
      for (const [title, text] of [
        [STUDIO, 'Waiting'],
        [PAYROLL_REFERENCE, 'Categorizing…'],
        [UNCONVERTED, 'Uncategorized'],
        [CAFE, 'Housing and utilities'],
      ])
        await expect(lineOf(title)).toHaveText(text);
      const cut = await Promise.all(WORST_TITLES.map((title) => categoryCut(lineOf(title))));
      expect(
        WORST_TITLES.filter((_, index) => cut[index]),
        `${width}px categories cut`,
      ).toEqual([]);
      const leftOut = transactionRow(page, UNCONVERTED);
      const [meta, metaCategory] = await Promise.all([
        boxOf(leftOut.line),
        boxOf(leftOut.line.locator('xpath=*[last()]')),
      ]);
      expect(Math.abs(metaCategory.y - meta.y), `${width}px left-out category`).toBeLessThan(1);
      await page.goto(`/transactions?sort=${encodeURIComponent('{"by":"amount","order":"desc"}')}`);
      await expect(list.rows).toHaveCount(4);
      expect(
        await Promise.all(WORST_TITLES.map((title) => categoryBesideDate(lineOf(title)))),
        `${width}px categories beside the date`,
      ).toEqual(Array(4).fill(true));
    });
  }
}
