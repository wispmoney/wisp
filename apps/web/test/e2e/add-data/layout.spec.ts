import type {Locator, Page} from '@playwright/test';
import {
  BANK_LIST,
  type BankAccount,
  type BankConnection,
  type BankConnectionAspsp,
  type BankImportDoubtfulRow,
  type BankImportLayoutProposal,
  type BankTransactionsResponse,
} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {candidate} from '../../data/bank-import-doubtful-row.data';
import {fileRow} from '../../data/bank-import-file-row.data';
import {dateExample} from '../../data/bank-import-layout-proposal.data';
import {createBankTransaction} from '../../data/bank-transaction.data';
import {
  API_URL,
  addDataPage,
  duplicates,
  expect,
  sidebar,
  statementImport,
  test,
} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {fulfillJson, mockApi, mockBankConnections} from '../../utils/api-mocks';
import {keepConnectingBank} from '../../utils/bank-connections';
import {nextFrames} from '../../utils/bank-refresh';
import {
  CHECKING,
  created,
  expectInsideViewport,
  importFound,
  importSummary,
  mockFileImport,
  openImport,
  refused,
  statement,
} from '../../utils/file-import';
import {
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  brokenAmounts,
  brokenWords,
  expectNoHorizontalOverflow,
  expectTextInside,
  expectTheme,
  storeTheme,
  wheelIntoView,
} from '../../utils/layout';

const LONG_BANK = {
  name: 'Example Raiffeisenlandesbank Niederösterreich-Wien-Burgenland Genossenschaft',
  country: 'AT',
};
const LONGEST = [...BANK_LIST].sort((left, right) => right.name.length - left.name.length)[0];

const LONG_FILE = `${'example-bank-statement-current-account-'.repeat(3)}.csv`;
const LONG_ACCOUNT = 'Household shared everyday spending account with a long alias';
const PREVIEW = {
  rowCount: 9,
  dateFrom: '2026-03-02',
  dateTo: '2026-03-10',
  firstRows: [
    {
      date: '2026-03-02',
      amount: '-1234567.89',
      currency: 'EUR',
      counterparty: LONG_BANK.name,
      description: LONG_ACCOUNT,
      balanceAfter: null,
    },
  ],
  lastRows: [],
  totals: [{currency: 'EUR', moneyIn: '1234567.89', moneyOut: '7654321.99'}],
  accounts: ['DE89370400440532013000'],
};
const PROPOSAL: BankImportLayoutProposal = {
  id: '00000000-0000-4000-8000-000000000701',
  expiresAt: '2036-11-12T10:00:00.000Z',
  bankName: LONG_BANK.name,
  banks: ['Example Bank'],
  version: 'proposed',
  currencyNeeded: false,
  defaultCurrency: 'EUR',
  mapping: {
    columns: [
      {field: 'date', column: 1, header: 'Buchungstag'},
      {field: 'moneyOut', column: 5, header: 'Soll'},
      {field: 'moneyIn', column: 6, header: 'Haben'},
      {field: 'description', column: 4, header: 'Verwendungszweck'},
    ],
    amount: 'debitCredit',
    direction: null,
    balance: null,
    accountLine: 2,
    dateFormat: 'DD.MM.YYYY',
  },
  fileColumns: [],
  dateExample: dateExample('02.03.2026', {'DD.MM.YYYY': '2026-03-02'}),
  dateCheck: null,
  endCheck: null,
  preview: PREVIEW,
};
const DOUBTFUL_ROW: BankImportDoubtfulRow = {
  id: '00000000-0000-4000-8000-000000000801',
  bankAccountId: CHECKING.id,
  row: fileRow({date: '2026-10-01', amount: '-1234567.89', description: LONG_ACCOUNT}),
  candidates: [
    candidate({
      id: '00000000-0000-4000-8000-000000000901',
      date: '2026-10-01',
      amount: '-1234567.89',
      description: LONG_ACCOUNT,
    }),
  ],
  importedTransactionId: null,
};

const longConnection = (balance: string | null): BankConnection => ({
  ...MOCK_CONNECTION,
  aspspName: LONG_BANK.name,
  aspspCountry: LONG_BANK.country,
  lastSyncedAt: balance && '2026-11-12T09:00:00.000Z',
  syncStatus: balance ? 'SUCCEEDED' : 'RUNNING',
  bankAccounts: MOCK_CONNECTION.bankAccounts.map((account): BankAccount => ({
    ...account,
    alias: LONG_ACCOUNT,
    currentBalanceAmount: balance,
  })),
});

async function expectWhole(page: Page) {
  const {root} = addDataPage(page);
  await animationsSettled(root);
  const check = async () => {
    await expectNoHorizontalOverflow(page);
    const cut = await root.evaluate((element) =>
      [...element.querySelectorAll<HTMLElement>('h1, p, [data-variant="primary"]')]
        .filter((part) => part.checkVisibility() && part.getBoundingClientRect().width > 0)
        .filter((part) => {
          const {left, right} = part.getBoundingClientRect();
          if (getComputedStyle(part).textOverflow === 'ellipsis') return false;
          return left < 0 || right > window.innerWidth || part.scrollWidth > part.clientWidth + 1;
        })
        .map((part) => part.textContent),
    );
    expect(cut).toEqual([]);
  };
  await check();
  await atLargeText(page, check);
}

test.describe('Add data', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block'});

  test.beforeEach(async ({page, freshAccount: _account}) => {
    await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', [LONG_BANK]);
  });

  for (const text of [atUsualText, atLargeText])
    test(`on a desktop, the answers are saved from under the title, however many there are ${text === atUsualText ? 'at usual text' : 'at 150% text'}`, async ({
      page,
    }) => {
      await page.setViewportSize({width: 1440, height: 800});
      const summary = importSummary({rowsDoubtful: 40});
      await mockFileImport(page, {
        imports: [summary],
        doubtfulRows: Array.from({length: 40}, (_, index) => ({
          ...DOUBTFUL_ROW,
          id: `00000000-0000-4000-8000-0000000008${String(index).padStart(2, '0')}`,
        })),
      });
      await page.goto(`/add-data?step=duplicates&import=${summary.id}`);
      const review = duplicates(page);
      await review.separate.click();
      await review.later.click();
      await expect(review.answers).toHaveCount(40);
      await animationsSettled(addDataPage(page).root);
      await text(page, async () => {
        await expectInsideViewport(page, review.save);
        const [title, save] = await Promise.all([boxOf(review.saving), boxOf(review.save)]);
        expect(save.y).toBeGreaterThanOrEqual(title.y + title.height);
      });
    });

  for (const {width, theme} of [
    {width: 320, theme: 'dark'},
    {width: 390, theme: 'light'},
    {width: 1000, theme: 'dark'},
    {width: 1440, theme: 'light'},
  ] as const)
    test(`shows every step whole with long bank names at ${width}px in ${theme}, also with 150% text`, async ({
      page,
    }) => {
      test.setTimeout(45_000);
      await page.setViewportSize({width, height: 800});
      await storeTheme(page, theme);
      await mockBankConnections(page, () => [longConnection(null)]);
      await page.goto('/accounts');
      await expectTheme(page, theme);
      await sidebar(page).addData.click();
      const {root, start, heading, connect, importStatements, back, bankSearch} = addDataPage(page);
      await expect(start).toBeFocused();
      await expectWhole(page);
      await atLargeText(page, async () => {
        const [bank, statement] = await Promise.all([connect, importStatements].map(boxOf));
        expect(bank.height).toBeCloseTo(statement.height, 0);
      });
      await expectAccessible(page);

      await connect.click();
      await expect(heading('Find your bank')).toBeFocused();
      await root.getByRole('option', {name: LONG_BANK.name}).click();
      await expect(heading(`Connect ${LONG_BANK.name}`)).toBeFocused();
      await expectWhole(page);
      await expectAccessible(page);
      await back.click();
      await back.click();

      await importStatements.click();
      await expect(heading('Find your bank')).toBeFocused();
      await expectWhole(page);
      await expectAccessible(page);
      await bankSearch.fill(LONGEST.name.slice(0, 12));
      await root.getByRole('option', {name: LONGEST.name}).click();
      await expect(root.getByRole('heading', {level: 1})).toBeFocused();
      await expectWhole(page);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expectAccessible(page);

      await page.goto('/add-data?step=file&bank=ing-nl');
      await expect(heading('Get your file from ING')).toBeVisible();
      await root.getByRole('button', {name: /instead$/}).click();
      await root.getByRole('button', {name: 'Which files can Wisp read?'}).click();
      await expectWhole(page);
    });

  for (const {width, theme} of [
    {width: 320, theme: 'light'},
    {width: 1440, theme: 'dark'},
  ] as const) {
    test(`shows every way back from the bank whole with a long bank name at ${width}px in ${theme}, also with 150% text`, async ({
      page,
    }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({width, height: 800});
      await storeTheme(page, theme);
      let connection = longConnection(null);
      await mockBankConnections(page, () => [connection]);
      const {root, heading, start} = addDataPage(page);
      const {name, country} = LONG_BANK;
      const back = `/add-data?step=returned&country=${country}&bank=${encodeURIComponent(name)}`;
      await page.goto(`${back}&result=connected`);
      await expectTheme(page, theme);
      await expect(root.getByRole('list', {name: 'Accounts'})).toContainText(LONG_ACCOUNT);
      await expectWhole(page);
      connection = longConnection('-1234567.89');
      await page.reload();
      await expect(heading(`${name} connected`)).toBeVisible();
      await expect(root.getByRole('list', {name: 'Accounts'})).toContainText('1,234,567.89');
      await expectWhole(page);
      connection = {...connection, status: 'EXPIRED', syncStatus: 'EXPIRED'};
      await page.reload();
      await expect(heading(`Reconnect ${name}`)).toBeVisible();
      await expectWhole(page);
      for (const {result, title} of [
        {result: 'cancelled', title: `You didn't finish at ${name}`},
        {result: 'no_accounts', title: `${name} didn't share any accounts`},
        {result: 'error', title: `${name} didn't connect`},
      ]) {
        await page.goto(`${back}&result=${result}`);
        await expect(heading(title)).toBeVisible();
        await expectWhole(page);
      }
      await keepConnectingBank(page, LONG_BANK);
      await page.goto('/add-data');
      await expect(start).toBeVisible();
      await expect(root.getByRole('button', {name: `Resume ${name}`})).toBeVisible();
      await expectWhole(page);
    });

    test(`shows every step of an import whole with long names at ${width}px in ${theme}, also with 150% text`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({width, height: 800});
      await storeTheme(page, theme);
      const summary = importSummary({
        filesCount: 1,
        rowsAdded: 1_234_567,
        rowsAlreadyPresent: 7_654_321,
        rowsDoubtful: 1,
      });
      await mockBankConnections(page, [longConnection('-1234567.89')]);
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await mockFileImport(page, {
        mapper: true,
        imports: [summary],
        doubtfulRows: [DOUBTFUL_ROW],
        proposals: [(route) => fulfillJson<BankImportLayoutProposal>(route, PROPOSAL, 201)],
        uploads: [
          refused({code: 'layout_unknown', file: 1}),
          refused({
            statusCode: 409,
            code: 'target_account_unconfirmed',
            accountQuestions: [
              {
                bank: LONG_BANK.name,
                currency: 'EUR',
                candidates: [],
                newAccount: true,
                layoutPreview: PREVIEW,
              },
            ],
          }),
          Object.assign(
            async (...[route, api]: Parameters<ReturnType<typeof created>>) => {
              await held;
              await created(summary)(route, api);
            },
            {summary},
          ),
        ],
      });
      await page.goto('/accounts');
      await expectTheme(page, theme);
      const root = await openImport(page);
      const {alert, heading, goesOn, back} = addDataPage(page);
      const choose = () =>
        root.getByTestId('bank-import-file-input').setInputFiles([statement(LONG_FILE)]);
      await choose();
      await root.getByRole('button', {name: 'Work out the columns'}).click();
      await expect(root.getByRole('button', {name: 'Change columns'})).toBeVisible();
      await expectWhole(page);
      await back.click();
      await expect(alert).toContainText('This file is new to Wisp');
      await expectWhole(page);

      await choose();
      await expect(root.getByRole('button', {name: 'Continue', exact: true})).toBeVisible();
      await expectWhole(page);
      await back.click();
      await choose();
      await expect(heading('Check before you import')).toBeVisible();
      await expectWhole(page);
      await addDataPage(page).leave();
      await sidebar(page).addData.click();
      await expect(goesOn).toBeVisible();
      await expectWhole(page);
      await goesOn.click();
      try {
        await importFound(root);
        await expect(root.getByRole('button', {name: 'Importing…'})).toBeVisible();
        await expectWhole(page);
      } finally {
        release();
      }
      await expect(heading('Statement imported')).toBeVisible();
      await expectWhole(page);
      await root.getByRole('button', {name: /possible duplicate/}).click();
      await expect(root.getByText(LONG_ACCOUNT).first()).toBeVisible();
      await expectWhole(page);
      await back.click();
      await root.getByRole('button', {name: 'Delete import'}).click();
      await expect(root.getByRole('heading', {level: 1})).toContainText('Delete');
      await expectWhole(page);
    });

    test(`shows several possible matches, the answers, Your matches and missing rows whole at ${width}px in ${theme}, also with 150% text`, async ({
      page,
    }) => {
      test.setTimeout(30_000);
      await page.setViewportSize({width, height: 800});
      await storeTheme(page, theme);
      const unbroken = LONG_ACCOUNT.replace(/ /g, '');
      const amount = '-123456789012.89';
      const row = fileRow({date: '2026-10-01', amount, description: unbroken});
      const matches = [unbroken, LONG_ACCOUNT].map((description, index) =>
        candidate({
          id: `00000000-0000-4000-8000-00000000090${index}`,
          date: '2026-10-03',
          amount,
          description,
        }),
      );
      const summary = importSummary({
        rowsDoubtful: 1,
        rowsNotInBank: 2,
        statementGaps: [
          {
            bankAccountId: CHECKING.id,
            from: '2026-10-10',
            to: '2026-10-12',
            amount: '-1234567.89',
            currency: 'EUR',
          },
        ],
      });
      await mockFileImport(page, {
        imports: [summary],
        doubtfulRows: [{...DOUBTFUL_ROW, row, candidates: matches}],
        neverSentRows: [1, 2].map((index) => ({
          id: `00000000-0000-4000-8000-00000000095${index}`,
          kind: 'not_in_bank',
          bankAccountId: CHECKING.id,
          row: {...row, description: `${unbroken}${index}`, counterpartyName: unbroken},
        })),
      });
      const {root, heading} = addDataPage(page);
      const review = duplicates(page);
      const expectTextWhole = async () => {
        await expectWhole(page);
        const check = async () => {
          await expectTextInside(root);
          expect(await brokenAmounts(root)).toEqual([]);
        };
        await check();
        await atLargeText(page, check);
      };
      await page.goto(`/add-data?step=duplicates&import=${summary.id}`);
      await expectTheme(page, theme);
      await expect(review.matches).toHaveCount(2);
      await expectTextWhole();
      await atLargeText(page, async () => {
        for (const answer of [review.same, review.separate])
          expect(await brokenWords(answer)).toEqual([]);
      });
      await review.matches.first().click();
      await review.same.click();
      await expect(review.answers).toHaveText([/Already in Wisp$/]);
      await expectTextWhole();
      await review.save.click();
      await expect(heading('Statements imported')).toBeVisible();
      await expect(root.getByText('-€1,234,567.89 not in Wisp')).toBeVisible();
      await review.matchesFold.click();
      await expect(review.decided).toHaveCount(1);
      await expectTextWhole();
      await review.matchesFold.click();
      const {neverSent} = statementImport(page);
      await neverSent.way.click();
      await expect(neverSent.rows).toHaveCount(3);
      await expectTextWhole();
    });

    test(`shows the transactions of an import whole, before and after importing, at ${width}px in ${theme}, also with 150% text`, async ({
      page,
    }) => {
      test.setTimeout(30_000);
      await page.setViewportSize({width, height: 800});
      await storeTheme(page, theme);
      const amount = '-123456789012.89';
      const names = [LONG_ACCOUNT, LONG_ACCOUNT.replace(/ /g, '')];
      const summary = importSummary({
        filesCount: 1,
        rowsParsed: 2,
        rowsAdded: 2,
        rowsAlreadyPresent: 0,
        rowsDoubtful: 0,
        accounts: names.map((name, index) => ({
          id: `00000000-0000-4000-8000-00000000092${index}`,
          name,
          currency: 'EUR',
          created: true,
          removedWithImport: true,
        })),
      });
      await mockFileImport(page, {
        uploads: [created(summary)],
        previewRows: names.map((name, account) => ({
          date: '2026-10-01',
          name,
          amount,
          currency: 'EUR',
          account,
          outcome: 'not_in_bank',
        })),
      });
      await mockApi<BankTransactionsResponse>(page, `${API_URL}/bank-transactions?*`, {
        transactions: names.map((displayDescription, index) =>
          createBankTransaction({
            id: `00000000-0000-4000-8000-00000000093${index}`,
            bookingDate: '2026-10-01',
            displayDescription,
            amount,
            bankAccountId: summary.accounts[index].id,
          }),
        ),
        total: 2,
      });
      await page.goto('/accounts');
      await expectTheme(page, theme);
      const root = await openImport(page);
      const {fileRows, importedRows, rowList, back} = statementImport(page);
      const expectRowsWhole = async () => {
        await expect(rowList.rows).toHaveCount(2);
        await expectWhole(page);
        const check = async () => {
          await expectTextInside(rowList.rows.last().locator('[data-detail]'));
          expect(await brokenAmounts(root)).toEqual([]);
        };
        await check();
        await atLargeText(page, check);
      };
      await root.getByTestId('bank-import-file-input').setInputFiles([statement(LONG_FILE)]);
      await fileRows.click();
      await expect(rowList.rows.first()).toContainText('Not sent by your bank');
      await expectRowsWhole();
      await back.click();
      await importFound(root);
      await importedRows.click();
      await expectRowsWhole();
    });

    test(`shows Import history and Tell us your bank whole at ${width}px in ${theme}, also with 150% text`, async ({
      page,
    }) => {
      test.setTimeout(30_000);
      await page.setViewportSize({width, height: 800});
      await storeTheme(page, theme);
      await mockBankConnections(page, [longConnection('-1234567.89')]);
      await mockFileImport(page, {
        imports: [importSummary({rowsAdded: 1_234_567, rowsAlreadyPresent: 7_654_321})],
        uploads: [refused({code: 'pdf_not_supported', file: 1})],
      });
      const {root, heading} = addDataPage(page);
      await page.goto('/add-data?step=history');
      await expectTheme(page, theme);
      await expect(heading('Import history')).toBeVisible();
      await expect(root.getByRole('button', {name: /1,234,567 new/})).toBeVisible();
      await expectWhole(page);
      await page.goto('/add-data?step=file');
      await root.getByTestId('bank-import-file-input').setInputFiles([statement(LONG_FILE)]);
      await root.getByRole('button', {name: 'Tell us your bank'}).click();
      await expect(heading('Tell us your bank')).toBeVisible();
      await expectWhole(page);
    });
  }

  test("the ribbon runs off the window's left edge from 1000 to 1600px, and a focused way keeps its whole outline", async ({
    page,
  }) => {
    await page.goto('/add-data');
    const {root, connect, importStatements} = addDataPage(page);
    const ribbon = root.locator('.ribbon-sweep');
    for (const width of [1000, 1040, 1075, 1200, 1600]) {
      await page.setViewportSize({width, height: 800});
      await animationsSettled(root);
      expect((await boxOf(ribbon)).x).toBeLessThanOrEqual(-24);
      await expectNoHorizontalOverflow(page);
    }
    const divider = () =>
      importStatements.evaluate((way) => getComputedStyle(way, '::after').borderTopColor);
    await expect(importStatements).toBeVisible();
    expect(await divider()).not.toBe('rgba(0, 0, 0, 0)');
    await connect.focus();
    await page.keyboard.press('Tab');
    await expect(importStatements).toBeFocused();
    expect(await divider()).toBe('rgba(0, 0, 0, 0)');
  });

  test('at 1440px the title keeps its height from step to step, and the step stays when the window narrows', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/add-data?step=bank');
    const {root, heading} = addDataPage(page);
    const top = async (name: string) => {
      await animationsSettled(root);
      return (await boxOf(heading(name))).y;
    };
    await expect(heading('Find your bank')).toBeVisible();
    const titleAt = await top('Find your bank');
    await page.goto(`/add-data?step=connect&country=AT&bank=${encodeURIComponent('Example Bank')}`);
    await expect(heading('Connect Example Bank')).toBeVisible();
    expect(await top('Connect Example Bank')).toBe(titleAt);

    await page.goto('/add-data?step=find');
    await expect(heading('Find your bank')).toBeVisible();
    expect(await top('Find your bank')).toBe(titleAt);
    const search = root.getByRole('combobox', {name: 'Search all banks'});
    await search.fill('Example Raif');
    await page.setViewportSize({width: 999, height: 900});
    await expect(search).toHaveValue('Example Raif');
    await expect(root.getByRole('option')).toHaveCount(1);
  });

  test('"What happens with your data" opens over a step and gives it back as it was', async ({
    page,
  }) => {
    await page.goto('/add-data?step=find');
    const {root} = addDataPage(page);
    const search = root.getByRole('combobox', {name: 'Search all banks'});
    await search.fill('Example');
    const opener = root.getByRole('button', {name: 'What happens with your data'});
    const leave = root.getByRole('button', {name: 'Home', exact: true});
    const middleOf = async (part: Locator) => {
      const {y, height} = await boxOf(part);
      return y + height / 2;
    };
    await page.setViewportSize({width: 390, height: 844});
    await nextFrames(page);
    expect(await middleOf(opener)).toBeGreaterThan(await middleOf(search));
    for (const width of [1000, 1480]) {
      await page.setViewportSize({width, height: 900});
      await nextFrames(page);
      expect(await middleOf(opener)).toBeCloseTo(await middleOf(leave), 0);
      expect((await boxOf(opener)).x).toBeGreaterThan(width / 2);
    }
    await opener.click();
    const sheet = page.getByRole('dialog', {name: 'What happens with your data'});
    const stillAi = sheet.getByText(
      'Finding merchants and reading unknown files still use AI. For a merchant it gets no amounts or dates. From a file it gets the column headings and a few rows with the contents masked.',
      {exact: true},
    );
    const whatAiDoes = await boxOf(sheet.getByText(/^It sorts transactions into categories/));
    expect((await boxOf(stillAi)).y).toBeGreaterThan(whatAiDoes.y + whatAiDoes.height);
    await expect(sheet).toContainText('Questions? Write to support@wispmoney.com.');
    for (const width of [1480, 390]) {
      await page.setViewportSize({width, height: 900});
      await animationsSettled(sheet);
      const questions = sheet.getByText(/^Questions\?/);
      await wheelIntoView(page, questions);
      const [box, last] = [await boxOf(sheet), await boxOf(questions)];
      expect(box.y + box.height - last.y - last.height).toBeCloseTo(last.x - box.x, 0);
    }
    await expect(sheet.getByRole('link', {name: 'Privacy notice'})).toHaveAttribute(
      'href',
      '/privacy',
    );
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(opener).toBeFocused();
    await expect(search).toHaveValue('Example');
  });
});
