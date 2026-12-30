import type {Locator, Page, Request, TestInfo} from '@playwright/test';
import type {
  BankConnection,
  BankImportList,
  BankImportSummary,
  TestBankDataRequest,
  TestBankDataResponse,
  UpdateBankAccountRequest,
} from '@wisp/contracts';
import {addMonths, differenceInCalendarDays, format, subDays, subMonths} from 'date-fns';

import {bankImport} from '../../data/bank-import.data';
import {API_URL, APP_ORIGIN_HEADERS, accountsPage, addDataPage, expect, test} from '../../fixtures';
import {loseDollarRate} from '../../utils/accounts';
import {holdRequests, mockApi, mockBankRefresh} from '../../utils/api-mocks';
import {
  allOf,
  animationsSettled,
  atLargeText,
  boxOf,
  brokenAmounts,
  expectNoHorizontalOverflow,
  expectTextInside,
  expectTheme,
  pageScroller,
  setTextSize,
  smallTargets,
  storeTheme,
  wheelPage,
} from '../../utils/layout';
import {chooseCurrencyElsewhere} from '../../utils/reporting-currency';
import {readSavedData} from '../../utils/saved-data';

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;

const day = (daysAgo: number) => format(subDays(new Date(), daysAgo), 'yyyy-MM-dd');
const ago = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
const LONG_BANK = 'CoöperatieveVoorbeeldbankNoordHollandZuidEnOmstrekenParticulieren';
const LONG_NAME = 'Voorbeeldhuishoudspaarrekeningzonderenkelespatieofkoppelteken';
const LONG_IBAN = 'MT99EXAM00000000000000000000000001';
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
  return {panels: [synced.bankAccounts[0].id, files.bankAccounts[0].id], accounts: 3};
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
        name: LONG_NAME,
        cashAccountType: 'CARD',
        balance: '123456789012.34',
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
        maskedIdentifier: LONG_IBAN,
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
        cashAccountType: 'CACC',
        maskedIdentifier: LONG_IBAN,
        balance: '123456789012.34',
        transactionsFetchedThrough: day(400),
        transactions: [{amount: '12.00', bookingDate: day(420)}],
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
  return {
    panels: [current, card, unnamed, shared],
    removals: [current, unnamed],
    accounts: 9,
    imports: imports.length,
  };
}

async function expectRowsWhole(page: Page, width: number, bankSums: number) {
  const minRowHeight = width >= 1024 ? 48 : 60;
  const accounts = accountsPage(page);
  const regions = accounts.main
    .getByRole('region')
    .filter({has: page.getByRole('listitem').getByRole('button')});
  const sums = regions.locator('h2 ~ span');
  await expect(sums).toHaveCount(bankSums);
  for (const region of await allOf(regions)) {
    const box = await boxOf(region);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    for (const button of await allOf(region.getByRole('button'))) {
      const buttonBox = await boxOf(button);
      expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(width);
    }
  }
  for (const sum of await sums.all()) {
    const sumBox = await boxOf(sum);
    expect(sumBox.x + sumBox.width).toBeLessThanOrEqual(width);
    expect(await sum.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  for (const row of await allOf(accounts.accounts)) {
    const rowBox = await boxOf(row);
    expect(rowBox.height).toBeGreaterThanOrEqual(minRowHeight);
    expect(rowBox.x + rowBox.width).toBeLessThanOrEqual(width);
    expect(await brokenAmounts(row)).toEqual([]);
  }
}

async function expectTotalWhole(page: Page, width: number) {
  const {total, totalFigure, balanceRange} = accountsPage(page);
  const [figureBox, totalBox] = await Promise.all([boxOf(totalFigure), boxOf(total)]);
  expect(figureBox.x + figureBox.width).toBeLessThanOrEqual(totalBox.x + totalBox.width);
  expect(await brokenAmounts(total)).toEqual([]);
  for (const range of await allOf(balanceRange(total).getByRole('tab'))) {
    const box = await boxOf(range);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
  if (width < 640) expect(await smallTargets(balanceRange(total))).toEqual([]);
}

async function expectPanelWhole(page: Page, width: number, what: string) {
  const {panel, accounts} = accountsPage(page);
  await animationsSettled(panel);
  const panelBox = await boxOf(panel);
  expect(panelBox.x + panelBox.width, what).toBeLessThanOrEqual(width);
  if (width >= 1024) {
    const list = await boxOf(accounts.first());
    const title = await boxOf(page.getByRole('heading', {name: 'Accounts', level: 1}));
    expect(panelBox.x, what).toBeGreaterThan(list.x + list.width);
    expect(panelBox.y, what).toBeCloseTo(title.y, 0);
    expect(panelBox.y + panelBox.height, what).toBeLessThanOrEqual(900);
  } else expect(width - panelBox.width, what).toBeLessThanOrEqual(2);
  const parts = await panel
    .locator('h2, h3, p, dl, button, a, label, input:not([aria-hidden])')
    .evaluateAll((found) =>
      found
        .filter((part) => part.checkVisibility())
        .map((part) => {
          const {left, right} = part.getBoundingClientRect();
          const {paddingLeft, paddingRight} = getComputedStyle(part);
          return {
            text: part.textContent.slice(0, 40),
            left: left + parseFloat(paddingLeft),
            right: right - parseFloat(paddingRight),
          };
        }),
    );
  for (const {text, left, right} of parts) {
    expect(left, `${what}: ${text}`).toBeGreaterThanOrEqual(panelBox.x - 1);
    expect(right, `${what}: ${text}`).toBeLessThanOrEqual(panelBox.x + panelBox.width + 1);
  }
  for (const value of await panel.getByRole('definition').all()) await expectTextInside(value);
  expect(await brokenAmounts(panel), what).toEqual([]);
  await expectNoHorizontalOverflow(page);
}

async function expectPanelsWhole(page: Page, width: number, accountIds: string[]) {
  const accounts = accountsPage(page);
  const transactions = accounts.panel.getByRole('region', {name: 'Transactions'});
  for (const accountId of accountIds) {
    await page.goto(`/accounts?accountId=${accountId}`);
    await expect(accounts.hideSwitch).toBeVisible();
    await expect(
      transactions
        .getByRole('listitem')
        .or(transactions.getByText('No transactions yet', {exact: true}))
        .first(),
    ).toBeVisible();
    await expectPanelWhole(page, width, 'details');
    await atLargeText(page, () => expectPanelWhole(page, width, 'details at 150% text'));
    await accounts.edit('Name').click();
    await expect(accounts.accountName).toBeVisible();
    await expectPanelWhole(page, width, 'name');
    await atLargeText(page, () => expectPanelWhole(page, width, 'name at 150% text'));
  }
  for (const [part, field] of [
    ['Balance', accounts.balanceToday],
    ['Bank', accounts.findBank],
  ] as const) {
    await accounts.back.click();
    await animationsSettled(accounts.panel);
    await accounts.edit(part).click();
    await expect(field).toBeVisible();
    await expectPanelWhole(page, width, part);
    await atLargeText(page, () => expectPanelWhole(page, width, `${part} at 150% text`));
  }
}

async function expectRemovalWhole(page: Page, width: number, accountId: string) {
  const accounts = accountsPage(page);
  const {panel, removal} = accounts;
  await page.goto(`/accounts?accountId=${accountId}`);
  const remove = panel.getByRole('button', {name: /^(Remove|Delete) /});
  const parts = removal.locator('h2, h3, p, dt, dd, label, button, input');
  const whole = async (what: string) => {
    await animationsSettled(removal);
    await expectTextInside(removal.getByRole('heading').first());
    const box = await boxOf(removal);
    for (const part of await allOf(parts)) {
      const {x, width: wide} = await boxOf(part);
      const text = `${width}px ${what}: ${await part.textContent()}`;
      expect(x, text).toBeGreaterThanOrEqual(box.x);
      expect(x + wide, text).toBeLessThanOrEqual(box.x + box.width);
      await expectTextInside(part);
    }
    await expectNoHorizontalOverflow(page);
  };
  await remove.click();
  await whole('question');
  await atLargeText(page, () => whole('question at 150% text'));
}

async function expectImportsWhole(page: Page, width: number, count: number) {
  await page.goto('/settings/data');
  const importRows = page
    .getByRole('region', {name: 'Imports'})
    .getByRole('listitem')
    .getByRole('button');
  await expect(importRows).toHaveCount(count);
  for (const row of await allOf(importRows)) {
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
  for (const part of await allOf(summary.locator('dd, li'))) {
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
  test.describe(`at ${width}px in ${theme}`, () => {
    test.use({hasTouch: width < 640});

    test(`Accounts, an account's panel and Settings › Data imports keep rows, figures and actions whole, with demo data and a huge total`, async ({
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
      await expectRowsWhole(page, width, 1);
      await expect(accounts.totalFigure).toContainText('€');
      await expectTotalWhole(page, width);
      await expectNoHorizontalOverflow(page);
      await shoot(page, testInfo, `accounts-demo-${width}-${theme}.png`, width);

      await expectPanelsWhole(page, width, data.panels);
      await expectImportsWhole(page, width, 1);

      await removeAllBanks(page);
      await bankData({
        bankName: 'Example Bank',
        accounts: [
          {
            name: 'Example Checking',
            balance: '987654321.98',
            transactionsFetchedThrough: day(2),
            transactions: [{amount: '-10.00', bookingDate: day(60)}],
          },
          {name: 'Example Savings', balance: '987654321.98'},
        ],
      });
      await page.goto('/accounts');
      await expect(accounts.totalFigure).toHaveText(HUGE_TOTAL);
      await expectTotalWhole(page, width);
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
      await expect(accounts.main.getByRole('button', {name: 'Add a newer statement'})).toHaveCount(
        2,
      );
      await expectRowsWhole(page, width, 0);
      for (const name of ['Reconnect', 'Review'])
        for (const button of await allOf(accounts.main.getByRole('button', {name}))) {
          const [line, box] = [await boxOf(button.locator('xpath=../..')), await boxOf(button)];
          expect(box.x, `${name} is beside its words`).toBeGreaterThan(line.x + line.width / 2);
        }
      const oldBesideSync = accounts.account('Gedeelde rekening');
      await expect(oldBesideSync).toContainText('Imported · up to');
      await expectTextInside(oldBesideSync);
      await expect(accounts.totalFigure).toHaveCount(0);
      await expectNoHorizontalOverflow(page);
      await atLargeText(page, async () => {
        await expectTextInside(oldBesideSync);
        const rooms = await accounts.main
          .getByRole('button', {name: /^(Reconnect|Review|Add a newer statement)$/})
          .evaluateAll((buttons) =>
            buttons.map((button) => {
              const line = button.parentElement!.parentElement!;
              const words = document.createRange();
              words.selectNodeContents(line.querySelector('span > span > span:last-child')!);
              const rows = words.getClientRects();
              return {
                rows: new Set([...rows].map(({top}) => Math.round(top))).size,
                above: Math.round(rows[0].top - line.getBoundingClientRect().top),
                below: button.getBoundingClientRect().top - rows[rows.length - 1].bottom,
              };
            }),
          );
        const alone = rooms.filter(({rows}) => rows === 1);
        for (const {above, below} of alone) {
          expect(above).toBeGreaterThanOrEqual(13);
          expect(below).toBeLessThan(8);
        }
        expect.soft(await brokenAmounts(page), '150% text').toEqual([]);
        await expectNoHorizontalOverflow(page);
      });
      await shoot(page, testInfo, `accounts-worst-case-${width}-${theme}.png`, width);

      await expectPanelsWhole(page, width, data.panels);
      for (const id of data.removals) await expectRemovalWhole(page, width, id);
      await expectImportsWhole(page, width, data.imports);
      await shoot(page, testInfo, `import-worst-case-${width}-${theme}.png`, width);
    });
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
  const {x, y: lastTop, width, height} = await boxOf(last);
  // Playwright: click() first scrolls a row clear of its scroll margin, which a person's press doesn't.
  await page.mouse.click(x + width / 2, lastTop + height / 2);
  await expect(accounts.panel).toBeVisible();
  await animationsSettled(last);
  expect((await boxOf(last)).y).toBeCloseTo(lastTop, 0);
  await wheelPage(last, -20);
  await expect(last).toBeInViewport({ratio: 1});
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

for (const {width, text, isCounted} of [
  {width: 390, text: 100, isCounted: true},
  {width: 390, text: 200, isCounted: false},
  {width: 320, text: 100, isCounted: true},
  {width: 320, text: 150, isCounted: false},
  {width: 1024, text: 100, isCounted: true},
])
  test(`at ${width}px with ${text}% text, the attention sign ${isCounted ? 'and its count join' : 'joins'} the title, and nothing in its row or below moves`, async ({
    page,
    bankData,
  }) => {
    for (const bankName of ['Example Bank', 'Example Second Bank'])
      await bankData({bankName, consentValidUntil: ago(1), accounts: [{name: 'Example Checking'}]});
    await page.setViewportSize({width, height: 900});
    await setTextSize(page, `${text}%`);
    const {attention, total, loading} = accountsPage(page);
    const places = async () => ({
      title: await boxOf(page.getByRole('heading', {name: 'Accounts', level: 1})),
      top: (await boxOf(total)).y,
    });
    const add = page.getByRole('button', {name: 'Add data'});
    const banks = await holdRequests(page, `${API_URL}/bank-connections`);
    await page.goto('/accounts');
    await expect(loading).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expect(add).toHaveCount(0);
    const before = await places();
    banks();
    await expect(attention).toHaveAccessibleName('2 banks need attention');
    const added = await boxOf(add);
    expect(await places()).toEqual(before);
    const count = await boxOf(attention.getByText('2', {exact: true}));
    expect(count.width > 1).toBe(isCounted);
    const sign = await boxOf(attention.locator('svg'));
    expect(sign.x - (before.title.x + before.title.width)).toBeGreaterThanOrEqual(7.5);
    expect(sign.x + sign.width).toBeLessThanOrEqual(added.x);
    await expectNoHorizontalOverflow(page);
    await expect
      .poll(async () => JSON.stringify(await readSavedData(page)))
      .toContain('Example Second Bank');
    const again = await holdRequests(page, `${API_URL}/bank-connections`);
    await page.reload();
    await expect(add).toBeVisible();
    expect(await boxOf(add)).toEqual(added);
    again();
  });

for (const {width, text} of [
  {width: 320, text: 150},
  {width: 390, text: 200},
])
  test(`at ${width}px with ${text}% text, the range buttons are there from the start, and once the lines above them are known they stay in place while the balance line loads`, async ({
    page,
    bankData,
  }) => {
    expect((await chooseCurrencyElsewhere(page, 'GBP')).status()).toBe(200);
    await bankData({
      bankName: 'Example Bank',
      accounts: [
        {name: 'Example Checking', balance: '200.00'},
        {name: 'Example Dollars', currency: 'USD', balance: '100.00'},
      ],
    });
    await page.setViewportSize({width, height: 900});
    await setTextSize(page, `${text}%`);
    const {total, loading, balanceRange} = accountsPage(page);
    const banks = await holdRequests(page, `${API_URL}/bank-connections`);
    await loseDollarRate(page);
    const isAllTime = (request: Request) =>
      new URL(request.url()).searchParams.get('from')! < day(500);
    const trends = `${API_URL}/bank-transactions/balance-trend?**`;
    const allTime = await holdRequests(page, trends, {when: isAllTime});
    const year = await holdRequests(page, trends, {when: (request) => !isAllTime(request)});
    const range = balanceRange(total);
    await page.goto('/accounts');
    await expect(loading).toBeVisible();
    await expect(range).toBeVisible();
    banks();
    await expect.poll(() => allTime.held.length).toBeGreaterThan(0);
    await expect(range).toBeVisible();
    allTime();
    await expect(total.getByText(/^No total, because an exchange rate/)).toBeVisible();
    await expect(range).toBeVisible();
    const place = await boxOf(range);
    year();
    await expect(total.getByRole('slider')).toBeVisible();
    expect(await boxOf(range)).toEqual(place);
  });

test('closing an account whose row stands partly under the edge of the window brings the whole row into view', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 700});
  const names = Array.from(
    {length: 12},
    (_, index) => `Example ${String.fromCharCode(65 + index)}`,
  );
  await bankData({bankName: 'Example Bank', accounts: names.map((name) => ({name}))});
  await page.goto('/accounts');
  const {account, panel, closePanel} = accountsPage(page);
  const row = account(names[8]);
  await wheelPage(pageScroller(page), (await boxOf(row)).y - 688);
  await expect.poll(async () => Math.abs((await boxOf(row)).y - 688)).toBeLessThan(2);
  const {x} = await boxOf(row);
  await page.mouse.click(x + 100, 694);
  await expect(panel.getByRole('heading', {name: names[8]})).toBeVisible();
  await closePanel.click();
  await expect(panel).toHaveCount(0);
  await expect(row).toBeFocused();
  const {y, height} = await boxOf(row);
  expect(y + height + 4).toBeLessThanOrEqual(700);
});

const monthStarts = (months: number) =>
  Array.from({length: months + 1}, (_, index) => ({
    amount: '37.00',
    bookingDate: format(subMonths(new Date(), months - index), 'yyyy-MM-01'),
  }));

async function expectAxisLabels(total: Locator, range: string, periods: number) {
  const chart = accountsPage(total.page()).balanceLine(total);
  await expect(chart).toHaveAttribute('aria-valuemax', String(periods));
  const labels = chart.locator('[data-chart-labels] > :not(.invisible)');
  const boxes = await Promise.all((await allOf(labels)).map((label) => boxOf(label)));
  expect(boxes.length, range).toBeGreaterThan(1);
  boxes.sort((a, b) => a.x - b.x);
  const totalBox = await boxOf(total);
  for (const [at, box] of boxes.entries()) {
    expect(box.x, `${range} label inside`).toBeGreaterThanOrEqual(totalBox.x);
    expect(box.x + box.width, `${range} label inside`).toBeLessThanOrEqual(
      totalBox.x + totalBox.width,
    );
    if (at > 0)
      expect(
        box.x - (boxes[at - 1].x + boxes[at - 1].width),
        `${range} apart`,
      ).toBeGreaterThanOrEqual(7.5);
  }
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
    await expectAxisLabels(total, '1 year', 12);
    await ranges.getByRole('tab', {name: 'All time'}).click();
    await expectAxisLabels(total, 'All time', 41);
    await ranges.getByRole('tab', {name: '3 months'}).click();
    await expect(page).toHaveURL(/range=3m/);
    const days = differenceInCalendarDays(new Date(), addMonths(new Date(), -3));
    await expectAxisLabels(total, '3 months', days);
  });
}
