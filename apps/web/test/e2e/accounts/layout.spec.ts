import type {Locator, Page, TestInfo} from '@playwright/test';
import type {
  BankConnection,
  BankImportList,
  BankImportSummary,
  TestBankDataRequest,
  TestBankDataResponse,
  UpdateBankAccountRequest,
} from '@wisp/contracts';
import {format, subDays, subMonths} from 'date-fns';

import {bankImport} from '../../data/bank-import.data';
import {API_URL, APP_ORIGIN_HEADERS, accountsPage, addDataPage, expect, test} from '../../fixtures';
import {mockApi, mockBankRefresh} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  brokenAmounts,
  expectNoHorizontalOverflow,
  expectPanelBesidePage,
  expectTheme,
  fieldTextStart,
  pageScroller,
  storeTheme,
  wheelPage,
} from '../../utils/layout';

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;

const day = (daysAgo: number) => format(subDays(new Date(), daysAgo), 'yyyy-MM-dd');
const ago = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
const LONG_BANK = 'CoöperatieveVoorbeeldbankNoordHollandZuidEnOmstrekenParticulieren';
const HUGE_TOTAL = '€1,975,308,643.96';

const CASES = [
  {width: 1440, theme: 'light'},
  {width: 1440, theme: 'dark'},
  {width: 1024, theme: 'light'},
  {width: 390, theme: 'light'},
  {width: 390, theme: 'dark'},
  {width: 320, theme: 'light'},
  {width: 320, theme: 'dark'},
] as const;

async function nameBank(page: Page, connectionId: string, accountId: string, bankName: string) {
  const named = await page.request.patch(
    `${API_URL}/bank-connections/${connectionId}/accounts/${accountId}`,
    {data: {bankName} satisfies UpdateBankAccountRequest, headers: APP_ORIGIN_HEADERS},
  );
  expect(named.ok()).toBe(true);
}

async function removeAllBanks(page: Page) {
  const connections = (await (
    await page.request.get(`${API_URL}/bank-connections`)
  ).json()) as BankConnection[];
  for (const {id} of connections) {
    const removed = await page.request.delete(`${API_URL}/bank-connections/${id}`, {
      data: {confirmation: 'DELETE'},
      headers: APP_ORIGIN_HEADERS,
    });
    expect(removed.ok()).toBe(true);
  }
}

async function demo(page: Page, bankData: BankData) {
  const synced = await bankData({
    bankName: 'Example Bank',
    syncedAt: ago(0.1),
    accounts: [
      {
        name: 'Example Checking',
        cashAccountType: 'CACC',
        maskedIdentifier: 'NL** **** **** 1234',
        balance: '1234.56',
        transactions: [
          {
            amount: '-1234567.89',
            bookingDate: day(1),
            counterpartyName: 'Openbaar Vervoer Reisproducten Nederland Noord-Holland en Utrecht',
          },
          {amount: '-12.50', bookingDate: day(200)},
        ],
      },
      {
        name: 'Example Savings',
        cashAccountType: 'SVGS',
        maskedIdentifier: 'NL** **** **** 5678',
        balance: '100.44',
      },
    ],
  });
  const files = await bankData({
    statementFiles: true,
    accounts: [
      {
        name: 'Travel wallet',
        balance: '45.00',
        transactionsFetchedThrough: day(3),
        importedAt: ago(3),
        transactions: [{amount: '-5.00', bookingDate: day(10)}],
      },
    ],
  });
  await nameBank(page, files.connectionId, files.bankAccounts[0].id, 'Example Bank');
  return {open: synced.bankAccounts[0].id, fromFile: files.bankAccounts[0].id, accounts: 3};
}

async function worstCase(page: Page, bankData: BankData) {
  const long = await bankData({
    bankName: `  ${LONG_BANK} `,
    syncedAt: ago(0.04),
    consentValidUntil: ago(-3),
    accounts: [
      {
        name: 'K. Example',
        alias: 'Gezamenlijke huishoudrekening voor vaste lasten, boodschappen en vakanties',
        cashAccountType: 'CACC',
        balance: '-1234567890.12',
        transactions: [
          {
            amount: '-1234567.89',
            bookingDate: day(1),
            counterpartyName: 'Openbaar Vervoer Reisproducten Nederland Noord-Holland en Utrecht',
          },
          {amount: '-12.50', bookingDate: day(200)},
        ],
      },
      {
        name: 'Spaarrekening',
        cashAccountType: 'SVGS',
        currency: 'CHF',
        balance: '98765432.10',
        maskedIdentifier: 'NL91ABNA0417164300',
      },
      {
        name: 'NL91ABNA0417164300NL91ABNA0417164300GB82WEST12345698765432',
        cashAccountType: 'CARD',
        balance: '0',
      },
    ],
  });
  await bankData({
    bankName: 'Jo',
    syncStatus: 'RATE_LIMITED',
    syncedAt: '2025-01-01T12:00:00.000Z',
    accounts: [{name: 'K. Example', alias: 'J', balance: '1.00'}],
  });
  await bankData({
    bankName: 'Example Bank 🏦',
    status: 'EXPIRED',
    syncedAt: ago(40),
    accounts: [
      {
        name: 'Кредитная карта',
        cashAccountType: 'CARD',
        currency: 'JPY',
        balance: '123456789012',
      },
    ],
  });
  await bankData({
    bankName: 'Банк Пример Северо-Западного федерального округа',
    accounts: [{name: 'K. Example', balance: '1.00'}],
  });
  const files = await bankData({
    statementFiles: true,
    accounts: [
      {
        name: 'K. Example',
        alias: 'Rekening courant Aleksandra Wiśniewska-Kowalczyk en Bartholomew Fitzgerald',
        maskedIdentifier: 'GB82WEST12345698765432',
        transactionsFetchedThrough: day(400),
        transactions: [{amount: '-5.00', bookingDate: day(420)}],
      },
      {
        name: 'Oude spaarrekening',
        cashAccountType: 'SVGS',
        balance: '1.00',
        transactionsFetchedThrough: day(60),
        transactions: [{amount: '1.00', bookingDate: day(70)}],
      },
      {
        name: 'Gedeelde rekening',
        balance: '12.00',
        transactionsFetchedThrough: day(2),
        transactions: [{amount: '12.00', bookingDate: day(30)}],
      },
    ],
  });
  const [unnamed, old, shared] = files.bankAccounts.map(({id}) => id);
  await nameBank(
    page,
    files.connectionId,
    old,
    'Raiffeisenlandesbank Niederösterreich-Wien Aktiengesellschaft Filiale',
  );
  await nameBank(page, files.connectionId, shared, LONG_BANK);
  const [current, , card] = long.bankAccounts.map(({id}) => id);
  const imports: BankImportSummary[] = [
    bankImport(unnamed, {
      dateTo: day(400),
      createdAt: ago(390),
      filesCount: 20,
      rowsAdded: 12_345,
      rowsDoubtful: 1_284,
    }),
    bankImport(current, {
      createdAt: ago(2),
      rowsAdded: 0,
      rowsAlreadyPresent: 1_234_567,
      rowsDoubtful: 1,
      accounts: [
        ...[current, card, unnamed].map((id) => ({
          id,
          name: null,
          currency: 'EUR',
          created: false,
          removedWithImport: false,
        })),
        {
          id: '00000000-0000-4000-8000-0000000000f9',
          name: 'Removed since: Rekening courant voor de vereniging van eigenaars Noord',
          currency: 'GBP',
          created: true,
          removedWithImport: false,
        },
      ],
      statementGaps: [
        {
          bankAccountId: current,
          from: '2025-12-30',
          to: '2026-01-02',
          amount: '-1234567.89',
          currency: 'EUR',
        },
        {
          bankAccountId: unnamed,
          from: '2026-02-01',
          to: '2026-02-01',
          amount: '0.01',
          currency: 'EUR',
        },
      ],
    }),
  ];
  await mockApi<BankImportList>(page, `${API_URL}/bank-imports`, {imports, mapper: false});
  return {open: current, fromFile: shared, accounts: 9, imports: imports.length};
}

async function expectRowsWhole(page: Page, width: number, minRowHeight: number) {
  const accounts = accountsPage(page);
  const regions = accounts.main.getByRole('region').filter({has: accounts.accounts});
  for (const region of await regions.all()) {
    const box = await boxOf(region);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    for (const button of await region.getByRole('button').all()) {
      const buttonBox = await boxOf(button);
      expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(width);
    }
    for (const label of await region.locator('h2 ~ span').all()) {
      const labelBox = await boxOf(label);
      expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(width);
      expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  }
  for (const row of await accounts.accounts.all()) {
    const rowBox = await boxOf(row);
    expect(rowBox.height).toBeGreaterThanOrEqual(minRowHeight);
    expect(rowBox.x + rowBox.width).toBeLessThanOrEqual(width);
    for (const amount of await row.locator('.numeric').all())
      expect(await amount.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
}

async function expectTotalHeader(page: Page, width: number) {
  const accounts = accountsPage(page);
  const figure = accounts.totalFigure;
  const label = accounts.total.getByText('Across all accounts');
  const picker = accounts.balanceRange(accounts.total);
  expect(await figure.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const fontSize = await figure.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const figureBox = await boxOf(figure);
  expect(figureBox.height, 'one line').toBeLessThan(fontSize * 1.6);
  const pickerBox = await boxOf(picker);
  expect(pickerBox.x + pickerBox.width, 'picker inside the page').toBeLessThanOrEqual(width);
  const besideFigure = pickerBox.x > figureBox.x + figureBox.width;
  if (besideFigure)
    expect(Math.abs(pickerBox.y - (await boxOf(label)).y), 'picker on the figure row').toBeLessThan(
      1,
    );
  else
    expect(pickerBox.y, 'picker under the figure').toBeGreaterThanOrEqual(
      figureBox.y + figureBox.height,
    );
  for (const range of await picker.getByRole('radio').all()) {
    const box = await boxOf(range);
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(width < 640 ? 44 : 0);
  }
  return besideFigure;
}

async function expectPanelWhole(page: Page, width: number, what: string) {
  const {panel} = accountsPage(page);
  await animationsSettled(panel);
  if (width >= 1024)
    await expectPanelBesidePage(
      page,
      page.getByRole('complementary', {name: 'Account details'}),
      what,
    );
  const panelBox = await boxOf(panel);
  expect(panelBox.x + panelBox.width, what).toBeLessThanOrEqual(width);
  let across = width;
  if (width >= 1280) across = 416;
  else if (width >= 1024) across = 320;
  expect(across - panelBox.width, what).toBeGreaterThanOrEqual(0);
  expect(across - panelBox.width, what).toBeLessThanOrEqual(2);
  for (const part of await panel.locator('dl > div, section, .numeric').all()) {
    const box = await boxOf(part);
    const text = `${what}: ${await part.evaluate((el) => el.textContent?.slice(0, 40))}`;
    expect(box.x + box.width, text).toBeLessThanOrEqual(panelBox.x + panelBox.width + 1);
  }
  for (const figure of await panel.locator('.numeric').all())
    expect(await figure.evaluate((el) => el.scrollWidth <= el.clientWidth), what).toBe(true);
}

async function expectBankWhereItFits(page: Page, width: number) {
  const {panel} = accountsPage(page);
  const bankRow = panel.locator('dl > div').filter({has: page.getByText('Bank', {exact: true})});
  expect(await bankRow.locator('dd').evaluate((el) => el.textContent)).toBe(LONG_BANK);
  const caption = panel.locator('header > p').filter({hasText: LONG_BANK});
  expect(await caption.evaluate((el) => el.textContent)).toMatch(
    new RegExp(`^${LONG_BANK}\u00a0· \\S`),
  );
  if (width !== 320 && width !== 1440) return;
  await atLargeText(page, async () => {
    const [whole, bank, detail] = await caption.evaluate((el) =>
      [
        el,
        el.querySelector('span > span:first-child'),
        el.querySelector('span > span:last-child'),
      ].map((part) => part !== null && part.scrollWidth <= part.clientWidth),
    );
    expect(whole, `${width}px caption inside the panel`).toBe(true);
    expect(bank, `${width}px bank cut short`).toBe(false);
    expect(detail, `${width}px account type whole`).toBe(true);
    const largeBox = await boxOf(panel);
    for (const part of await panel.locator('dl > div, dd').all()) {
      const box = await boxOf(part);
      const what = `150% text: ${await part.evaluate((el) => el.textContent?.slice(0, 40))}`;
      expect(box.x + box.width, what).toBeLessThanOrEqual(largeBox.x + largeBox.width + 1);
    }
    await expectNoHorizontalOverflow(page);
  });
}

async function expectFieldsLinedUp(page: Page, fromFile: string) {
  const {panel} = accountsPage(page);
  const linedUp = async (label: 'Name' | 'Bank', role: 'textbox' | 'combobox') => {
    const type = panel
      .locator('dl > div')
      .filter({has: page.getByRole('term').getByText('Type', {exact: true})});
    await animationsSettled(panel);
    const value = (await boxOf(type.getByRole('definition'))).x;
    const text = await fieldTextStart(panel.getByRole(role, {name: label}));
    expect(Math.abs(text - value), `${label} text`).toBeLessThan(1);
  };
  await linedUp('Name', 'textbox');
  await atLargeText(page, () => linedUp('Name', 'textbox'));
  await page.goto(`/accounts?accountId=${fromFile}`);
  await expect(panel.getByRole('combobox', {name: 'Bank'})).toBeVisible();
  await linedUp('Bank', 'combobox');
  await atLargeText(page, () => linedUp('Bank', 'combobox'));
}

async function expectClearUntilUsed(page: Page, field: Locator, width: number) {
  const clear = 'rgba(0, 0, 0, 0)';
  const grey = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('div'));
    probe.style.backgroundColor = 'var(--muted)';
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  });
  await page.mouse.move(0, 0);
  await expect(field).toHaveCSS('background-color', clear);
  if (width >= 1024) {
    await field.hover();
    await expect(field).toHaveCSS('background-color', grey);
    await page.mouse.move(0, 0);
    await expect(field).toHaveCSS('background-color', clear);
  }
  await page.keyboard.press('Tab');
  await field.focus();
  await expect(field).toHaveCSS('background-color', grey);
  await field.blur();
}

async function expectTextInside(part: Locator) {
  const past = await part.evaluate((element) => {
    const text = document.createRange();
    text.selectNodeContents(element);
    const {right} = element.getBoundingClientRect();
    return Math.max(0, ...[...text.getClientRects()].map((box) => box.right - right));
  });
  expect(past).toBeLessThanOrEqual(0.5);
}

async function expectImportsWhole(page: Page, width: number, count: number) {
  await page.goto('/settings/data');
  const importRows = page
    .getByRole('region', {name: 'Imports'})
    .getByRole('listitem')
    .getByRole('button');
  await expect(importRows).toHaveCount(count);
  for (const row of await importRows.all()) {
    const rowBox = await boxOf(row);
    expect(rowBox.height).toBeGreaterThanOrEqual(44);
    expect(rowBox.x + rowBox.width).toBeLessThanOrEqual(width);
    await expectTextInside(row);
  }
  await expectNoHorizontalOverflow(page);
  await importRows.first().click();
  const summary = addDataPage(page).root;
  await expect(
    summary.getByRole('heading', {name: /^Statements? imported$/, level: 1}),
  ).toBeVisible();
  await animationsSettled(summary);
  const summaryBox = await boxOf(summary);
  for (const part of await summary.locator('dd, li').all()) {
    const box = await boxOf(part);
    expect(box.x + box.width).toBeLessThanOrEqual(summaryBox.x + summaryBox.width + 1);
    await expectTextInside(part);
  }
  await expectNoHorizontalOverflow(page);
}

async function shoot(page: Page, testInfo: TestInfo, file: string, width: number) {
  await page.screenshot({path: testInfo.outputPath(file), fullPage: width > 640});
}

test.use({serviceWorkers: 'block'});

test.beforeEach(async ({page}) => {
  await mockBankRefresh(page);
});

for (const {width, theme} of CASES) {
  test(`Accounts, an account's panel and Settings › Data imports keep rows, figures and actions whole at ${width}px in ${theme}, with demo data and a huge total`, async ({
    page,
    bankData,
  }, testInfo) => {
    test.setTimeout(40_000);
    await page.setViewportSize({width, height: 900});
    await storeTheme(page, theme);
    const data = await demo(page, bankData);
    await page.goto('/accounts');
    await expectTheme(page, theme);
    const accounts = accountsPage(page);
    await expect(accounts.accounts).toHaveCount(data.accounts);
    await expect(accounts.main.getByText(/^Synced /).first()).toBeVisible();
    await expectRowsWhole(page, width, width >= 1024 ? 48 : 60);
    await expect(accounts.totalFigure).toContainText('€');
    expect(await expectTotalHeader(page, width)).toBe(width >= 390);
    await expectNoHorizontalOverflow(page);
    await shoot(page, testInfo, `accounts-demo-${width}-${theme}.png`, width);

    await page.goto(`/accounts?accountId=${data.open}`);
    const {panel} = accounts;
    await expect(panel.getByRole('heading', {level: 2})).toBeVisible();
    await expect(accounts.balanceLine(panel)).toBeVisible();
    await expect(
      panel.getByRole('region', {name: 'Transactions'}).getByRole('listitem').first(),
    ).toBeVisible();
    await expectPanelWhole(page, width, 'demo');
    const rangeBox = await boxOf(accounts.balanceRange(panel));
    const noteBox = await boxOf(accounts.balanceNote(panel));
    expect(rangeBox.x, 'picker right of the note').toBeGreaterThanOrEqual(
      noteBox.x + noteBox.width,
    );
    expect(rangeBox.y, 'picker on the note row').toBeLessThanOrEqual(noteBox.y + noteBox.height);
    expect(rangeBox.y + rangeBox.height, 'picker on the note row').toBeGreaterThanOrEqual(
      noteBox.y,
    );
    const hideRow = panel
      .locator('div')
      .filter({has: page.getByRole('switch', {name: 'Hide from lists and totals'})})
      .filter({has: page.getByText('Hide from lists and totals')})
      .last();
    const rows = [
      ...(await panel.locator('dl > div').all()),
      hideRow,
      panel.getByRole('button', {name: /^Remove /}).locator('..'),
    ];
    const heights = await Promise.all(rows.map(async (row) => (await boxOf(row)).height));
    for (const height of heights)
      expect(Math.abs(height - Math.max(...heights)), `${width}px row height`).toBeLessThan(1);
    for (const row of await panel.locator('dl > div').all()) {
      const label = await boxOf(row.locator('dt'));
      const value = await boxOf(row.locator('dd'));
      expect(
        Math.abs(label.y + label.height / 2 - (value.y + value.height / 2)),
        `${await row.locator('dt').textContent()} centred`,
      ).toBeLessThan(1);
    }
    await expectNoHorizontalOverflow(page);
    await shoot(page, testInfo, `account-demo-${width}-${theme}.png`, width);
    await expectFieldsLinedUp(page, data.fromFile);
    await expectImportsWhole(page, width, 1);

    await removeAllBanks(page);
    await bankData({
      bankName: 'Example Bank',
      accounts: [
        {name: 'Example Checking', balance: '987654321.98'},
        {name: 'Example Savings', balance: '987654321.98'},
      ],
    });
    await page.goto('/accounts');
    await expect(accounts.totalFigure).toHaveText(HUGE_TOTAL);
    expect(await expectTotalHeader(page, width)).toBe(width >= 1024);
    await expectNoHorizontalOverflow(page);
  });

  test(`Accounts, an account's panel and Settings › Data imports keep rows, figures and actions whole at ${width}px in ${theme}, with worst-case data`, async ({
    page,
    bankData,
  }, testInfo) => {
    test.setTimeout(40_000);
    await page.setViewportSize({width, height: 900});
    await storeTheme(page, theme);
    const data = await worstCase(page, bankData);
    await page.goto('/accounts');
    await expectTheme(page, theme);
    const accounts = accountsPage(page);
    await expect(accounts.accounts).toHaveCount(data.accounts);
    await expect(
      accounts.main.getByText(/^You may already import \d+ of these accounts/),
    ).toBeVisible();
    await expect(accounts.bank('Unknown bank')).toBeVisible();
    await expect(accounts.main.getByRole('button', {name: 'Import a newer file'})).toHaveCount(2);
    await expectRowsWhole(page, width, width >= 1024 ? 48 : 60);
    await expect(accounts.totalFigure).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await atLargeText(page, async () => {
      expect.soft(await brokenAmounts(page), '150% text').toEqual([]);
      await expectNoHorizontalOverflow(page);
    });
    await shoot(page, testInfo, `accounts-worst-case-${width}-${theme}.png`, width);

    await page.goto(`/accounts?accountId=${data.open}`);
    const {panel} = accounts;
    await expect(panel.getByRole('heading', {level: 2})).toBeVisible();
    await expect(accounts.balanceLine(panel)).toBeVisible();
    await expect(
      panel.getByRole('region', {name: 'Transactions'}).getByRole('listitem').first(),
    ).toBeVisible();
    await expectPanelWhole(page, width, 'worst case');
    await expectBankWhereItFits(page, width);
    await expectNoHorizontalOverflow(page);
    await shoot(page, testInfo, `account-worst-case-${width}-${theme}.png`, width);
    await expectClearUntilUsed(page, panel.getByRole('textbox', {name: 'Name'}), width);
    await page.goto(`/accounts?accountId=${data.fromFile}`);
    const bank = panel.getByRole('combobox', {name: 'Bank'});
    await expect(bank).toBeVisible();
    await animationsSettled(panel);
    await expectClearUntilUsed(page, bank, width);
    await page.goto(`/accounts?accountId=${data.open}`);
    await expectFieldsLinedUp(page, data.fromFile);
    await expectImportsWhole(page, width, data.imports);
    await shoot(page, testInfo, `import-worst-case-${width}-${theme}.png`, width);
  });
}

test('keeps the row in place when its panel opens and closes on a short window at 1024px', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1024, height: 900});
  await demo(page, bankData);
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  const last = accounts.account('Travel wallet');
  await expect(accounts.accounts).toHaveCount(3);
  await expect(accounts.accounts.last()).toHaveAccessibleName(/^Travel wallet/);
  await expect(accounts.balanceLine(accounts.total)).toBeVisible();
  await page.setViewportSize({width: 1024, height: 300});
  await pageScroller(page).evaluate((element) => element.scrollTo(0, element.scrollHeight));
  const lastTop = (await boxOf(last)).y;
  await last.click();
  await expect(accounts.panel).toBeVisible();
  await animationsSettled(last);
  expect((await boxOf(last)).y).toBeCloseTo(lastTop, 0);
  await wheelPage(last, -50);
  const closeTop = (await boxOf(last)).y;
  await accounts.closePanel.click();
  await expect(accounts.panel).toBeHidden();
  await animationsSettled(last);
  expect((await boxOf(last)).y).toBeCloseTo(closeTop, 0);
});

for (const width of [1440, 1024]) {
  test(`fits the scrolled-away total beside the attention count in the title row at ${width}px`, async ({
    page,
    bankData,
  }) => {
    const balance = (name: string, amount: string) => ({name, balance: amount});
    await bankData({
      bankName: 'Example Bank',
      consentValidUntil: ago(1),
      accounts: [
        balance('Example Checking', '987654321.98'),
        balance('Example Savings', '987654321.98'),
      ],
    });
    for (const n of [1, 2, 3, 4])
      await bankData({
        bankName: `Example Bank ${n}`,
        accounts: [balance('Example Checking', '0'), balance('Example Savings', '0')],
      });
    await page.setViewportSize({width, height: 500});
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    await expect(accounts.attention).toBeVisible();
    await pageScroller(page).evaluate((element) => element.scrollTo(0, element.scrollHeight));
    const total = page.getByTestId('accounts-header-total');
    await expect(total).toHaveCSS('opacity', '1');
    await expect(total).toHaveAttribute('data-total', HUGE_TOTAL);
    const [totalBox, attentionBox, rowBox] = await Promise.all([
      boxOf(total),
      boxOf(accounts.attention),
      boxOf(page.getByTestId('page-title-row')),
    ]);
    expect(totalBox.x).toBeGreaterThan(attentionBox.x + attentionBox.width);
    expect(totalBox.x + totalBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
    expect(totalBox.y + totalBox.height).toBeLessThanOrEqual(rowBox.y + rowBox.height);
    await expectNoHorizontalOverflow(page);
  });
}

const monthStarts = (months: number) =>
  Array.from({length: months + 1}, (_, index) => ({
    amount: '37.00',
    bookingDate: format(subMonths(new Date(), months - index), 'yyyy-MM-01'),
  }));

async function expectAxisLabels(total: Locator, range: string, label: RegExp, rows: number) {
  const chart = total.locator('[data-slot="chart"]');
  const labels = chart.locator('.recharts-xAxis-tick-labels text');
  await expect(labels.first()).toHaveText(label);
  await expect
    .poll(() => total.getByRole('table').getByRole('row').count(), range)
    .toBeGreaterThanOrEqual(rows);
  const texts = await labels.allTextContents();
  expect(texts.length, range).toBeGreaterThan(1);
  for (const text of texts) expect(text, range).toMatch(label);
  const chartBox = await boxOf(chart);
  const boxes = await Promise.all((await labels.all()).map((tick) => boxOf(tick)));
  boxes.sort((a, b) => a.x - b.x);
  for (const [at, box] of boxes.entries()) {
    expect(box.x, `${range} label inside`).toBeGreaterThanOrEqual(chartBox.x);
    expect(box.x + box.width, `${range} label inside`).toBeLessThanOrEqual(
      chartBox.x + chartBox.width,
    );
    if (at > 0)
      expect(
        box.x - (boxes[at - 1].x + boxes[at - 1].width),
        `${range} apart`,
      ).toBeGreaterThanOrEqual(7.5);
  }
  return texts;
}

for (const width of [375, 1280]) {
  test(`the balance line labels its x axis without overlap and inside the chart over every range at ${width}px`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width, height: 900});
    await bankData({
      bankName: 'Example Bank',
      accounts: [
        {
          name: 'Example Checking',
          balance: '13517.00',
          transactionsFetchedThrough: format(new Date(), 'yyyy-MM-dd'),
          transactions: monthStarts(40),
        },
      ],
    });
    await page.goto('/accounts');
    const {total, balanceRange} = accountsPage(page);
    const ranges = balanceRange(total);
    const rows = total.getByRole('table').getByRole('row');
    await ranges.getByRole('radio', {name: '3 months'}).click();
    await expectAxisLabels(total, '3 months', /^[A-Z][a-z]{2}$/, 90);
    await ranges.getByRole('radio', {name: '1 year'}).click();
    await expectAxisLabels(total, '1 year', /^[A-Z][a-z]{2}$/, 13);
    await expect(rows).toHaveCount(13);
    await ranges.getByRole('radio', {name: 'All time'}).click();
    await expectAxisLabels(total, 'All time', /^\d{4}$/, 42);
    await expect(rows).toHaveCount(42);

    await removeAllBanks(page);
    await bankData({
      bankName: 'Example Bank',
      accounts: [
        {
          name: 'Example Checking',
          balance: '518.00',
          transactionsFetchedThrough: format(new Date(), 'yyyy-MM-dd'),
          transactions: monthStarts(13),
        },
      ],
    });
    await page.reload();
    const now = new Date();
    const latestMonth = `${now.toLocaleString('en-US', {month: 'short'})} ${String(now.getFullYear()).slice(2)}`;
    const texts = await expectAxisLabels(total, 'All time', /^[A-Z][a-z]{2} \d{2}$/, 15);
    await expect(rows).toHaveCount(15);
    expect(texts[texts.length - 1], 'the latest month is labelled').toBe(latestMonth);
  });
}
