import type {Locator, Page} from '@playwright/test';
import type {BankAccountJoinCandidate, BankConnection, BankImportSummary} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {bankImport, importedFiles} from '../../data/bank-import.data';
import {createBankTransaction} from '../../data/bank-transaction.data';
import {expect, test} from '../../fixtures';
import {balanceTrend, mockAccountsApi} from '../../utils/accounts';
import {mockBankRefresh} from '../../utils/api-mocks';
import {routeMockedBankApp} from '../../utils/bank-connections';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  brokenAmounts,
  expectNoHorizontalOverflow,
  expectPanelBesideCard,
  expectTheme,
  fieldTextStart,
  pageScroller,
  storeTheme,
  wheelPage,
} from '../../utils/layout';
import {overSettings} from '../../utils/settings';

const DAY = 24 * 60 * 60 * 1000;
const account = MOCK_CONNECTION.bankAccounts[0];
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const dateAgo = (days: number) => ago(days).slice(0, 10);

function demo() {
  const fileAccount = {
    ...account,
    id: '00000000-0000-4000-8000-0000000000f1',
    details: 'Travel wallet',
    balanceSource: 'file' as const,
    bankName: 'Example Bank',
  };
  return {
    connections: [
      {...MOCK_CONNECTION, lastSuccessfulSyncAt: ago(0.1)},
      importedFiles([fileAccount]),
    ],
    imports: [bankImport(fileAccount.id, {dateTo: dateAgo(3)})],
    coveredThrough: {[fileAccount.id]: dateAgo(3)},
    joinCandidates: [] as BankAccountJoinCandidate[],
    open: account.id,
  };
}

const LONG_BANK = 'CoöperatieveVoorbeeldbankNoordHollandZuidEnOmstrekenParticulieren';

function worstCase() {
  const longAlias = 'Gezamenlijke huishoudrekening voor vaste lasten, boodschappen en vakanties';
  const connections: BankConnection[] = [
    {
      ...MOCK_CONNECTION,
      id: '00000000-0000-4000-8000-0000000000a1',
      aspspName: `  ${LONG_BANK} `,
      consentValidUntil: new Date(Date.now() + 3 * DAY).toISOString(),
      lastSuccessfulSyncAt: ago(0.04),
      bankAccounts: [
        {
          ...account,
          id: '00000000-0000-4000-8000-0000000000b1',
          alias: longAlias,
          bankName: LONG_BANK,
          currentBalanceAmount: '-1234567890.12',
        },
        {
          ...account,
          id: '00000000-0000-4000-8000-0000000000b2',
          bankName: LONG_BANK,
          details: 'Spaarrekening',
          cashAccountType: 'SVGS',
          currency: 'CHF',
          currentBalanceAmount: '98765432.10',
          currentBalanceInBaseCurrency: '105432109.87',
          maskedIdentifier: 'NL91ABNA0417164300',
        },
        {
          ...account,
          id: '00000000-0000-4000-8000-0000000000b3',
          bankName: LONG_BANK,
          details: null,
          name: 'NL91ABNA0417164300NL91ABNA0417164300GB82WEST12345698765432',
          cashAccountType: 'CARD',
          maskedIdentifier: null,
          currentBalanceAmount: '0',
        },
      ],
    },
    {
      ...MOCK_CONNECTION,
      id: '00000000-0000-4000-8000-0000000000a2',
      aspspName: 'Jo',
      syncStatus: 'RATE_LIMITED',
      lastSyncedAt: '2025-01-01T12:00:00.000Z',
      lastSuccessfulSyncAt: '2025-01-01T12:00:00.000Z',
      createdAt: '2025-01-01T00:00:00.000Z',
      nextSyncAt: '2025-01-02T00:00:00.000Z',
      bankAccounts: [{...account, id: '00000000-0000-4000-8000-0000000000b5', alias: 'J'}],
    },
    {
      ...MOCK_CONNECTION,
      id: '00000000-0000-4000-8000-0000000000a4',
      aspspName: 'Example Bank 🏦',
      status: 'EXPIRED',
      lastSuccessfulSyncAt: ago(40),
      bankAccounts: [
        {
          ...account,
          id: '00000000-0000-4000-8000-0000000000b6',
          cashAccountType: 'CARD',
          details: 'Кредитная карта',
          currency: 'JPY',
          currentBalanceAmount: '123456789012',
          currentBalanceInBaseCurrency: null,
        },
      ],
    },
    {
      ...MOCK_CONNECTION,
      id: '00000000-0000-4000-8000-0000000000a3',
      aspspName: 'Банк Пример Северо-Западного федерального округа',
      bankAccounts: [{...account, id: '00000000-0000-4000-8000-0000000000b7'}],
    },
    importedFiles([
      {
        ...account,
        id: '00000000-0000-4000-8000-0000000000f2',
        alias: 'Rekening courant Aleksandra Wiśniewska-Kowalczyk en Bartholomew Fitzgerald',
        maskedIdentifier: 'GB82WEST12345698765432',
        currentBalanceAmount: null,
        balanceSource: null,
        latestBalances: [],
        bankName: null,
      },
      {
        ...account,
        id: '00000000-0000-4000-8000-0000000000f3',
        details: 'Oude spaarrekening',
        cashAccountType: 'SVGS',
        currentBalanceAmount: '1.00',
        balanceSource: 'stated',
        balanceSourceDate: dateAgo(60),
        bankName: 'Raiffeisenlandesbank Niederösterreich-Wien Aktiengesellschaft Filiale',
      },
      {
        ...account,
        id: '00000000-0000-4000-8000-0000000000f4',
        details: 'Gedeelde rekening',
        currentBalanceAmount: '12.00',
        balanceSource: 'file',
        bankName: LONG_BANK,
      },
    ]),
  ];
  const imports: BankImportSummary[] = [
    bankImport('00000000-0000-4000-8000-0000000000f2', {
      dateTo: dateAgo(400),
      createdAt: ago(390),
      filesCount: 20,
      rowsAdded: 12_345,
      rowsDoubtful: 1_284,
    }),
    bankImport('00000000-0000-4000-8000-0000000000b1', {
      createdAt: ago(2),
      filesCount: 1,
      rowsAdded: 0,
      rowsAlreadyPresent: 1_234_567,
      rowsDoubtful: 1,
      accounts: [
        {
          id: '00000000-0000-4000-8000-0000000000b1',
          name: null,
          currency: 'EUR',
          created: false,
          removedWithImport: false,
        },
        {
          id: '00000000-0000-4000-8000-0000000000b3',
          name: null,
          currency: 'EUR',
          created: false,
          removedWithImport: false,
        },
        {
          id: '00000000-0000-4000-8000-0000000000f2',
          name: null,
          currency: 'EUR',
          created: false,
          removedWithImport: false,
        },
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
          bankAccountId: '00000000-0000-4000-8000-0000000000b1',
          from: '2025-12-30',
          to: '2026-01-02',
          amount: '-1234567.89',
          currency: 'EUR',
        },
        {
          bankAccountId: '00000000-0000-4000-8000-0000000000f2',
          from: '2026-02-01',
          to: '2026-02-01',
          amount: '0.01',
          currency: 'EUR',
        },
      ],
    }),
  ];
  const candidate = (importedAccountId: string, syncedAccountId: string) => ({
    importedAccountId,
    syncedAccountId,
    syncedConnectionId: '00000000-0000-4000-8000-0000000000a1',
    match: 'bank' as const,
    importedTransactionCount: 12_345,
    importedFrom: '2019-01-01',
    importedThrough: dateAgo(30),
  });
  return {
    connections,
    imports,
    coveredThrough: {
      '00000000-0000-4000-8000-0000000000f2': dateAgo(400),
      '00000000-0000-4000-8000-0000000000f3': dateAgo(60),
      '00000000-0000-4000-8000-0000000000f4': dateAgo(2),
    },
    joinCandidates: [
      candidate('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-0000000000b1'),
      candidate('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-0000000000b3'),
    ],
    open: '00000000-0000-4000-8000-0000000000b1',
  };
}

test.describe('accounts layout', () => {
  test.use({storageState: {cookies: [], origins: []}, serviceWorkers: 'block'});

  for (const {width, theme} of [
    {width: 1440, theme: 'light'},
    {width: 1440, theme: 'dark'},
    {width: 1024, theme: 'light'},
    {width: 390, theme: 'light'},
    {width: 390, theme: 'dark'},
    {width: 320, theme: 'light'},
    {width: 320, theme: 'dark'},
  ] as const) {
    test(`Accounts, an account's panel and Settings › Data imports keep rows, figures and actions whole at ${width}px in ${theme}, with demo and worst-case data`, async ({
      page,
      baseURL,
    }, testInfo) => {
      test.setTimeout(30_000);
      await page.setViewportSize({width, height: 900});
      await storeTheme(page, theme);
      await routeMockedBankApp(page, baseURL);
      await mockBankRefresh(page);
      let data = demo();
      await mockAccountsApi(page, () => ({
        ...data,
        transactions: [
          createBankTransaction({
            id: '00000000-0000-4000-8000-000000000e01',
            counterpartyName: 'Openbaar Vervoer Reisproducten Nederland Noord-Holland en Utrecht',
            amount: '-1234567.89',
            bookingDate: dateAgo(1),
          }),
          createBankTransaction({
            id: '00000000-0000-4000-8000-000000000e02',
            bookingDate: dateAgo(200),
          }),
        ],
        trend: balanceTrend(
          data.connections
            .flatMap((connection) => connection.bankAccounts)
            .map(({id}, index) => ({id, start: -1_000_000 * index, step: 250_000})),
        ),
      }));

      for (const name of ['demo', 'worst case'] as const) {
        data = name === 'demo' ? demo() : worstCase();
        await page.goto('/accounts');
        await expectTheme(page, theme);
        const rows = page.getByTestId(/^account-row-/);
        const accounts = data.connections.flatMap((connection) => connection.bankAccounts);
        await expect(rows).toHaveCount(accounts.length);
        await expect(page.getByTestId('account-freshness').first()).toBeVisible();
        if (name === 'worst case') {
          await expect(page.getByTestId('join-review-line')).toBeVisible();
          await expect(page.getByRole('region', {name: 'Unknown bank'})).toBeVisible();
          await expect(
            page.getByTestId('bank-problem').filter({hasText: 'Imported · up to'}),
          ).toHaveCount(2);
        }

        for (const region of await page.getByRole('region').filter({has: rows}).all()) {
          const box = await boxOf(region);
          expect(box.x + box.width, name).toBeLessThanOrEqual(width);
          for (const button of await region.getByRole('button').all()) {
            const buttonBox = await boxOf(button);
            expect(buttonBox.x + buttonBox.width, name).toBeLessThanOrEqual(width);
          }
        }
        for (const label of await page.getByTestId('account-freshness').all()) {
          const box = await boxOf(label);
          expect(box.x + box.width, name).toBeLessThanOrEqual(width);
          expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth), name).toBe(true);
        }
        for (const row of await rows.all()) {
          const rowBox = await boxOf(row);
          expect(rowBox.height, name).toBeGreaterThanOrEqual(width >= 1024 ? 48 : 60);
          expect(rowBox.x + rowBox.width, name).toBeLessThanOrEqual(width);
          for (const amount of await row.locator('.numeric').all())
            expect(await amount.evaluate((el) => el.scrollWidth <= el.clientWidth), name).toBe(
              true,
            );
        }
        const figure = page.getByTestId('accounts-total-figure');
        if (name === 'demo') {
          await expect(figure).toContainText('€');
          await expectTotalHeader(page, width, {besideFigure: width >= 390});
        }
        if (name === 'worst case') await expect(figure).toHaveCount(0);
        await expectNoHorizontalOverflow(page);
        if (name === 'worst case' && (width === 320 || width === 1440))
          await atLargeText(page, async () => {
            expect.soft(await brokenAmounts(page), '150% text').toEqual([]);
            await expectNoHorizontalOverflow(page);
          });
        await page.screenshot({
          path: testInfo.outputPath(`accounts-${name}-${width}-${theme}.png`),
          fullPage: width > 640,
        });

        if (width === 1024 && name === 'demo') {
          const last = rows.last();
          await page.setViewportSize({width, height: 300});
          await pageScroller(page).evaluate((element) => element.scrollTo(0, element.scrollHeight));
          const lastTop = (await boxOf(last)).y;
          await last.click();
          await expect(page.getByTestId('account-panel')).toBeVisible();
          await animationsSettled(last);
          expect((await boxOf(last)).y).toBeCloseTo(lastTop, 0);
          await wheelPage(last, -50);
          const closeTop = (await boxOf(last)).y;
          await page.getByRole('button', {name: 'Close account'}).click();
          await expect(page.getByTestId('account-panel')).toBeHidden();
          await animationsSettled(last);
          expect((await boxOf(last)).y).toBeCloseTo(closeTop, 0);
          await page.setViewportSize({width, height: 900});
        }

        await page.goto(`/accounts?accountId=${data.open}`);
        const panel = page.getByTestId('account-panel');
        const heading = panel.getByRole('heading', {level: 2});
        await expect(heading).toBeVisible();
        await expect(panel.locator('.recharts-surface')).toBeVisible();
        const transactions = panel.getByRole('region', {name: 'Transactions'});
        await expect(transactions.getByRole('listitem').first()).toBeVisible();
        await animationsSettled(panel);
        if (width >= 1024)
          await expectPanelBesideCard(
            page,
            page.getByRole('complementary', {name: 'Account details'}),
            name,
          );
        const panelBox = await boxOf(panel);
        expect(panelBox.x + panelBox.width, name).toBeLessThanOrEqual(width);
        let across: number = width;
        if (width >= 1280) across = 416;
        else if (width >= 1024) across = 320;
        expect(across - panelBox.width, name).toBeGreaterThanOrEqual(0);
        expect(across - panelBox.width, name).toBeLessThanOrEqual(2);
        for (const part of await panel.locator('dl > div, section, .numeric').all()) {
          const box = await boxOf(part);
          const what = `${name}: ${await part.evaluate((el) => el.textContent?.slice(0, 40))}`;
          expect(box.x + box.width, what).toBeLessThanOrEqual(panelBox.x + panelBox.width + 1);
        }
        for (const figure of await panel.locator('.numeric').all())
          expect(await figure.evaluate((el) => el.scrollWidth <= el.clientWidth), name).toBe(true);
        const caption = panel.locator('header > p').filter({hasText: LONG_BANK});
        if (name === 'worst case') {
          const bankRow = panel
            .locator('dl > div')
            .filter({has: page.getByText('Bank', {exact: true})});
          expect(await bankRow.locator('dd').evaluate((el) => el.textContent)).toBe(LONG_BANK);
          expect(await caption.evaluate((el) => el.textContent)).toMatch(
            new RegExp(`^${LONG_BANK}\u00a0· \\S`),
          );
        }
        if (name === 'worst case' && (width === 320 || width === 1440))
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
        if (name === 'demo') {
          const rangeBox = await boxOf(panel.getByRole('radiogroup', {name: 'Balance range'}));
          const noteBox = await boxOf(panel.getByTestId('balance-change'));
          expect(rangeBox.x, 'picker right of the note').toBeGreaterThanOrEqual(
            noteBox.x + noteBox.width,
          );
          expect(rangeBox.y, 'picker on the note row').toBeLessThanOrEqual(
            noteBox.y + noteBox.height,
          );
          expect(rangeBox.y + rangeBox.height, 'picker on the note row').toBeGreaterThanOrEqual(
            noteBox.y,
          );
          const rows = [
            ...(await panel.locator('dl > div').all()),
            panel.getByTestId('account-hidden-setting'),
            panel.getByRole('button', {name: /^Remove /}).locator('..'),
          ];
          const heights = await Promise.all(rows.map(async (row) => (await boxOf(row)).height));
          for (const height of heights)
            expect(Math.abs(height - Math.max(...heights)), `${width}px row height`).toBeLessThan(
              1,
            );
          for (const row of await panel.locator('dl > div').all()) {
            const label = await boxOf(row.locator('dt'));
            const value = await boxOf(row.locator('dd'));
            expect(
              Math.abs(label.y + label.height / 2 - (value.y + value.height / 2)),
              `${await row.locator('dt').textContent()} centred`,
            ).toBeLessThan(1);
          }
        }
        await expectNoHorizontalOverflow(page);
        await page.screenshot({
          path: testInfo.outputPath(`account-${name}-${width}-${theme}.png`),
          fullPage: width > 640,
        });

        const linedUp = async (label: 'Name' | 'Bank', role: 'textbox' | 'combobox') => {
          const type = panel
            .locator('dl > div')
            .filter({has: page.getByRole('term').getByText('Type', {exact: true})});
          await animationsSettled(panel);
          const value = (await boxOf(type.getByRole('definition'))).x;
          const text = await fieldTextStart(panel.getByRole(role, {name: label}));
          expect(Math.abs(text - value), `${name}: ${label} text`).toBeLessThan(1);
        };
        const clearUntilUsed = async (field: Locator) => {
          if (name === 'demo') return;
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
        };
        await clearUntilUsed(panel.getByRole('textbox', {name: 'Name'}));
        await linedUp('Name', 'textbox');
        await atLargeText(page, () => linedUp('Name', 'textbox'));
        const fromFile = accounts.find(({balanceSource}) => balanceSource === 'file')!;
        await page.goto(`/accounts?accountId=${fromFile.id}`);
        await expect(panel.getByRole('combobox', {name: 'Bank'})).toBeVisible();
        await animationsSettled(panel);
        await clearUntilUsed(panel.getByRole('combobox', {name: 'Bank'}));
        await linedUp('Bank', 'combobox');
        await atLargeText(page, () => linedUp('Bank', 'combobox'));

        await page.goto('/settings/data');
        const importRows = page.getByTestId('bank-import-row');
        await expect(importRows).toHaveCount(data.imports.length);
        for (const row of await importRows.all()) {
          const rowBox = await boxOf(row);
          expect(rowBox.height, name).toBeGreaterThanOrEqual(56);
          expect(rowBox.x + rowBox.width, name).toBeLessThanOrEqual(width);
          for (const line of await row.locator('.truncate').all())
            expect(await line.evaluate((el) => el.clientWidth > 0), name).toBe(true);
        }
        await expectNoHorizontalOverflow(page);
        await importRows.first().click();
        const summary = overSettings(page).getByTestId('bank-import-summary');
        await expect(summary).toBeVisible();
        await animationsSettled(summary);
        const summaryBox = await boxOf(summary);
        for (const part of await summary.locator('dd, li').all()) {
          const box = await boxOf(part);
          expect(box.x + box.width, name).toBeLessThanOrEqual(summaryBox.x + summaryBox.width + 1);
          expect(await part.evaluate((el) => el.scrollWidth <= el.clientWidth), name).toBe(true);
        }
        await expectNoHorizontalOverflow(page);
        await page.screenshot({path: testInfo.outputPath(`import-${name}-${width}-${theme}.png`)});
      }

      data = {
        ...demo(),
        connections: [
          {
            ...MOCK_CONNECTION,
            bankAccounts: MOCK_CONNECTION.bankAccounts.map((bankAccount) => ({
              ...bankAccount,
              currentBalanceAmount: '987654321.98',
              currentBalanceInBaseCurrency: '987654321.98',
            })),
          },
        ],
      };
      await page.goto('/accounts');
      await expect(page.getByTestId('accounts-total-figure')).toHaveText('€1,975,308,643.96');
      await expectTotalHeader(page, width, {besideFigure: width >= 1024});
      await expectNoHorizontalOverflow(page);
      if (width >= 1024) {
        const [longest] = data.connections;
        data.connections = [
          {...longest, consentValidUntil: new Date(Date.now() - DAY).toISOString()},
          ...[1, 2, 3, 4].map((n) => ({
            ...longest,
            id: `00000000-0000-4000-8000-0000000002c${n}`,
            aspspName: `Example Bank ${n}`,
            bankAccounts: longest.bankAccounts.map((account, index) => ({
              ...account,
              id: `00000000-0000-4000-8000-0000000002${n}${index}`,
              currentBalanceAmount: '0',
              currentBalanceInBaseCurrency: '0',
            })),
          })),
        ];
        await page.reload();
        const attention = page.getByTestId('accounts-attention-count');
        await expect(attention).toBeVisible();
        await page.setViewportSize({width, height: 500});
        await pageScroller(page).evaluate((element) => element.scrollTo(0, element.scrollHeight));
        const total = page.getByTestId('accounts-header-total');
        await expect(total).toHaveCSS('opacity', '1');
        await expect(total).toHaveAttribute('data-total', '€1,975,308,643.96');
        const [totalBox, attentionBox, rowBox] = await Promise.all([
          boxOf(total),
          boxOf(attention),
          boxOf(page.getByTestId('page-title-row')),
        ]);
        expect(totalBox.x).toBeGreaterThan(attentionBox.x + attentionBox.width);
        expect(totalBox.x + totalBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
        expect(totalBox.y + totalBox.height).toBeLessThanOrEqual(rowBox.y + rowBox.height);
        await expectNoHorizontalOverflow(page);
      }
    });
  }
});

test.describe('accounts balance line', () => {
  test.use({storageState: {cookies: [], origins: []}, serviceWorkers: 'block'});

  for (const width of [375, 1280]) {
    test(`labels its x axis without overlap and inside the chart over every range at ${width}px`, async ({
      page,
      baseURL,
    }) => {
      await page.setViewportSize({width, height: 900});
      await routeMockedBankApp(page, baseURL);
      const iso = (date: Date) =>
        `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const now = new Date();
      const monthsBack = (months: number) =>
        iso(new Date(now.getFullYear(), now.getMonth() - months, 1));
      let historyStart = monthsBack(40);
      await mockAccountsApi(page, () => ({connections: [MOCK_CONNECTION], imports: []}));
      await page.route('**/bank-transactions/balance-trend?**', (route) => {
        const url = new URL(route.request().url());
        const interval = url.searchParams.get('interval')!;
        const from = url.searchParams.get('from')!;
        const to = url.searchParams.get('to')!;
        const ends: string[] = [];
        const start = new Date(`${from > historyStart ? from : historyStart}T00:00:00`);
        for (let day = start; iso(day) <= to;) {
          const end = interval === 'day' ? day : new Date(day.getFullYear(), day.getMonth() + 1, 0);
          ends.push(iso(end) < to ? iso(end) : to);
          day = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
        }
        return route.fulfill({
          json: {
            baseCurrency: 'EUR',
            interval,
            periods: ends.map((end, index) => ({
              start: end,
              end,
              complete: end < to,
              total: (12_000 + 37 * index).toFixed(2),
              accounts: [],
            })),
          },
        });
      });
      await page.goto('/accounts');
      const total = page.getByTestId('accounts-total');
      const chart = total.locator('[data-slot="chart"]');
      const ranges = total.getByRole('radiogroup', {name: 'Balance range'});
      const latestMonth = `${now.toLocaleString('en-US', {month: 'short'})} ${String(now.getFullYear()).slice(2)}`;
      for (const [range, label, rows, latest] of [
        ['3 months', /^[A-Z][a-z]{2}$/, 90, undefined],
        ['1 year', /^[A-Z][a-z]{2}$/, 13, undefined],
        ['All time', /^\d{4}$/, 42, undefined],
        ['All time', /^[A-Z][a-z]{2} \d{2}$/, 15, latestMonth],
      ] as const) {
        if (latest) {
          historyStart = monthsBack(13);
          await page.reload();
        } else await ranges.getByRole('radio', {name: range}).click();
        const labels = chart.locator('.recharts-xAxis-tick-labels text');
        await expect(labels.first()).toHaveText(label);
        await expect
          .poll(() => total.getByRole('table').getByRole('row').count(), range)
          .toBeGreaterThanOrEqual(rows);
        if (rows < 90) await expect(total.getByRole('table').getByRole('row')).toHaveCount(rows);
        const texts = await labels.allTextContents();
        expect(texts.length, range).toBeGreaterThan(1);
        for (const text of texts) expect(text, range).toMatch(label);
        if (latest) expect(texts[texts.length - 1], 'the latest month is labelled').toBe(latest);
        const chartBox = await boxOf(chart);
        const boxes = await Promise.all((await labels.all()).map((tick) => boxOf(tick)));
        boxes.sort((a, b) => a.x - b.x);
        boxes.forEach((box, at) => {
          expect(box.x, `${range} label inside`).toBeGreaterThanOrEqual(chartBox.x);
          expect(box.x + box.width, `${range} label inside`).toBeLessThanOrEqual(
            chartBox.x + chartBox.width,
          );
          if (at > 0)
            expect(
              box.x - (boxes[at - 1].x + boxes[at - 1].width),
              `${range} apart`,
            ).toBeGreaterThanOrEqual(7.5);
        });
      }
    });
  }
});

async function expectTotalHeader(
  page: Page,
  width: number,
  {besideFigure}: {besideFigure: boolean},
) {
  const figure = page.getByTestId('accounts-total-figure');
  const label = page.getByTestId('accounts-total').getByText('Across all accounts');
  const picker = page.getByRole('radiogroup', {name: 'Balance range'});
  expect(await figure.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const fontSize = await figure.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const figureBox = await boxOf(figure);
  expect(figureBox.height, 'one line').toBeLessThan(fontSize * 1.6);
  const pickerBox = await boxOf(picker);
  expect(pickerBox.x + pickerBox.width, 'picker inside the page').toBeLessThanOrEqual(width);
  if (besideFigure) {
    expect(Math.abs(pickerBox.y - (await boxOf(label)).y), 'picker on the figure row').toBeLessThan(
      1,
    );
    expect(pickerBox.x, 'picker right of the figure').toBeGreaterThan(
      figureBox.x + figureBox.width,
    );
  } else {
    expect(pickerBox.y, 'picker under the figure').toBeGreaterThanOrEqual(
      figureBox.y + figureBox.height,
    );
  }
  if (width < 640)
    for (const range of await picker.getByRole('radio').all()) {
      const box = await boxOf(range);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
}
