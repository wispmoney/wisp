import type {Page} from '@playwright/test';
import {
  BANK_IMPORT_MAX_ROWS_PER_ADD,
  type BankImportDoubtfulRow,
  type BankImportLayoutError,
  type BankImportNeverSentRow,
  bankImportLayoutErrorMessage,
} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {fileRow} from '../../data/bank-import-file-row.data';
import {layoutProposal} from '../../data/bank-import-layout-proposal.data';
import {
  API_URL,
  addDataPage,
  duplicates,
  expect,
  settingsDialog,
  statementImport,
  test,
} from '../../fixtures';
import {columnCheck} from '../../parts/column-check';
import {sidebar} from '../../parts/sidebar';
import {
  MALFORMED_REQUEST,
  errorReply,
  fulfillJson,
  holdRequests,
  mockApi,
  mockBankConnections,
} from '../../utils/api-mocks';
import {routeMockedBankApp} from '../../utils/bank-connections';
import {
  CHECKING,
  FILE_ACCOUNT_ID,
  IMPORTED_FILES,
  RESERVED_BANK_NAME,
  TODAY,
  type UploadAnswer,
  created,
  importFound,
  importSummary,
  mockFileImport,
  openImport,
  proposed,
  refused,
  statement,
} from '../../utils/file-import';
import {REMINDERS, mockReminders, reminder} from '../../utils/import-reminders';
import {slowStepsBack} from '../../utils/slow-history';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {LOGIN_PAGE} from '../../utils/url';

const RESOLVES = `${API_URL}/bank-imports/*/doubtful-rows/*/resolve`;
const IMPORTS = `${API_URL}/bank-imports`;
const PROPOSALS = `${IMPORTS}/layout-proposals`;
const UNREADABLE = {
  statusCode: 400,
  code: 'layout_unreadable',
  message: bankImportLayoutErrorMessage({code: 'layout_unreadable'}),
} as const;
const FAILED = {statusCode: 500, message: 'Internal server error'};

const question = (index: number): BankImportDoubtfulRow => ({
  id: `00000000-0000-4000-8000-00000000060${index}`,
  bankAccountId: CHECKING.id,
  row: fileRow({date: '2026-10-01', amount: '-3.10', description: `Example Payee ${index}`}),
  candidates: [],
  importedTransactionId: null,
});

const missingRow = (index: number): BankImportNeverSentRow => ({
  id: `00000000-0000-4000-8000-00000000095${index}`,
  kind: 'not_in_bank',
  bankAccountId: CHECKING.id,
  row: {
    ...fileRow({date: '2026-06-02', amount: '-0.50', description: 'Round-up'}),
    counterpartyName: 'Example Pocket',
  },
});

async function answerAll(page: Page, count: number) {
  const review = duplicates(page);
  for (let at = 1; at <= count; at++) {
    await expect(review.place).toHaveText(`${at} of ${count}`);
    await review.separate.click();
  }
  await review.save.click();
  return review;
}

test.describe('leaving while an import is still saving, against a mocked API', () => {
  test.use({
    storageState: {cookies: [], origins: []},
    serviceWorkers: 'block',
    timezoneId: 'Europe/Amsterdam',
  });

  test.beforeEach(async ({page, baseURL}) => {
    await page.clock.setFixedTime(TODAY);
    await routeMockedBankApp(page, baseURL);
    await mockBankConnections(page, [MOCK_CONNECTION, IMPORTED_FILES]);
  });

  const summary = importSummary({
    rowsDoubtful: 2,
    rowsNotInBank: 3,
    accounts: [
      {
        id: FILE_ACCOUNT_ID,
        name: null,
        currency: 'EUR',
        created: true,
        removedWithImport: false,
      },
    ],
    accountsWithoutBalance: [{id: FILE_ACCOUNT_ID, name: null, currency: 'EUR'}],
  });

  const writes: {
    what: string;
    url: string;
    step: 'summary' | 'duplicates';
    start: (page: Page) => Promise<unknown>;
    leave?: (page: Page) => Promise<unknown>;
    says: string;
  }[] = [
    {
      what: 'transactions the bank never sent',
      url: `${API_URL}/bank-imports/*/never-sent-rows/add`,
      step: 'summary',
      start: async (page) => {
        const {neverSent} = statementImport(page);
        await neverSent.way.click();
        await neverSent.tick(/^Example Pocket/).click();
        await neverSent.add.click();
      },
      leave: (page) => statementImport(page).back.click(),
      says: "Couldn't add 3 transactions. Try again.",
    },
    {
      what: 'a balance',
      url: `${API_URL}/bank-connections/*/accounts/*/balance`,
      step: 'summary',
      start: async (page) => {
        const {balance} = statementImport(page);
        await balance.getByRole('textbox').fill('12.50');
        await balance.getByRole('button', {name: 'Save'}).click();
      },
      says: "Can't reach Wisp, so the change may not be saved. Check it before you try again.",
    },
    {
      what: 'a reminder',
      url: `${REMINDERS}/*`,
      step: 'summary',
      start: (page) => statementImport(page).reminder.click(),
      says: "Couldn't save the reminder. Try again.",
    },
    {
      what: 'answers about possible duplicates',
      url: RESOLVES,
      step: 'duplicates',
      start: (page) => answerAll(page, 2),
      says: "Couldn't save 2 answers",
    },
  ];
  for (const {
    what,
    url,
    step,
    start,
    says,
    leave = (page: Page) => addDataPage(page).leave(),
  } of writes)
    test(`${what} that fail to save after the person moved on are told once, as a message`, async ({
      page,
    }) => {
      await mockFileImport(page, {
        imports: [summary],
        doubtfulRows: [question(1), question(2)],
        neverSentRows: [missingRow(1), missingRow(2), missingRow(3)],
      });
      await mockReminders(page, [reminder(FILE_ACCOUNT_ID)]);
      await errorReply(page, url, {body: FAILED});
      const release = await holdRequests(page, url);
      await page.goto('/settings/data');
      await page.goto(`/add-data?step=${step}&import=${summary.id}`);
      try {
        await start(page);
        await expect.poll(() => release.held.length).toBe(1);
        await leave(page);
        expect(await countAfterToasts(page, toasts(page))).toBe(0);
      } finally {
        release();
      }
      await expect(toasts(page)).toContainText(says);
      expect(await countAfterToasts(page, toasts(page))).toBe(1);
    });

  test('an import whose deletion is refused after the step was closed says so once in a notice', async ({
    page,
  }) => {
    const url = `${API_URL}/bank-imports/*`;
    await mockFileImport(page, {imports: [importSummary()]});
    await errorReply(page, url, {method: 'DELETE', status: 400, body: MALFORMED_REQUEST});
    const release = await holdRequests(page, url, {method: 'DELETE'});
    await page.goto('/accounts');
    await sidebar(page).addData.click();
    const {root, heading, close} = addDataPage(page);
    await root.getByRole('button', {name: 'Import history'}).click();
    await root.getByRole('button', {name: /212 new/}).click();
    await root.getByRole('button', {name: 'Delete import'}).click();
    await expect(heading('Delete this import?')).toBeVisible();
    await slowStepsBack(page);
    try {
      await root.getByRole('button', {name: 'Delete import'}).click();
      await expect.poll(() => release.held.length).toBe(1);
      await close.click();
    } finally {
      release();
    }
    await expect(toasts(page)).toContainText("Couldn't delete the import. Try again.");
    await expect(root).toBeHidden();
    expect(await countAfterToasts(page, toasts(page))).toBe(1);
  });

  test.describe('on the way out, with a file', () => {
    const openFile = async (page: Page, uploads: UploadAnswer[]) => {
      await mockFileImport(page, {
        mapper: true,
        uploads,
        proposals: [proposed(layoutProposal())],
        corrections: [(route) => fulfillJson<BankImportLayoutError>(route, UNREADABLE, 400)],
      });
      await page.goto('/accounts');
      const root = await openImport(page);
      await root.getByTestId('bank-import-file-input').setInputFiles([statement('export.csv')]);
      return root;
    };
    const closeWhileSaving = async (
      page: Page,
      url: string,
      save: () => Promise<unknown>,
      close = addDataPage(page).close,
    ) => {
      const release = await holdRequests(page, url, {method: 'POST'});
      await slowStepsBack(page);
      try {
        await save();
        await expect.poll(() => release.held.length).toBe(1);
        await close.click();
      } finally {
        release();
      }
    };
    const expectToldOnceOnAccounts = async (page: Page, says: string[]) => {
      for (const words of says) await expect(toasts(page)).toContainText(words);
      await expect(addDataPage(page).root).toBeHidden();
      await expect(page).toHaveURL(/\/accounts$/);
      expect(await countAfterToasts(page, toasts(page))).toBe(1);
    };

    for (const {ends, failure, says} of [
      {ends: 'fails', failure: FAILED, says: "Couldn't import these files"},
      {ends: 'finishes', failure: null, says: 'Statement imported'},
    ])
      test(`an import that ${ends} after the step was closed says so once in a notice, and stays closed`, async ({
        page,
      }) => {
        const root = await openFile(page, [created(importSummary({filesCount: 1}))]);
        await errorReply(page, IMPORTS, {
          method: 'POST',
          when: () => failure !== null,
          body: FAILED,
        });
        await closeWhileSaving(
          page,
          IMPORTS,
          () => importFound(root),
          root.getByRole('button', {name: 'Accounts', exact: true}),
        );
        await expectToldOnceOnAccounts(page, [says]);
      });

    test('an import that finishes on the way back shows its summary to a person who returned before the other page loaded', async ({
      page,
    }) => {
      await mockFileImport(page, {uploads: [created(importSummary({filesCount: 1}))]});
      const accounts = await holdRequests(page, '**/assets/accounts-*.js');
      await page.goto('/');
      await sidebar(page).link('Accounts').click();
      await expect(page).toHaveURL(/\/accounts$/);
      const root = await openImport(page);
      await root.getByTestId('bank-import-file-input').setInputFiles([statement('export.csv')]);
      const importing = await holdRequests(page, IMPORTS, {method: 'POST'});
      try {
        await importFound(root);
        await expect.poll(() => importing.held.length).toBe(1);
        const steps = await page.evaluate(
          () => (history.state as {__TSR_index: number}).__TSR_index - 1,
        );
        const answered = page.waitForResponse(IMPORTS);
        await page.evaluate((by) => history.go(-by), steps);
        await expect(page).toHaveURL(/\/accounts$/);
        importing();
        await (await answered).finished();
        await page.evaluate((by) => history.go(by), steps);
      } finally {
        importing();
        accounts();
      }
      await expect(addDataPage(page).heading('Statement imported')).toBeVisible();
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
    });

    test('columns refused after the step was closed say why once in a notice', async ({page}) => {
      const root = await openFile(page, [refused({code: 'layout_unknown', file: 1})]);
      await root.getByRole('button', {name: 'Work out the columns'}).click();
      const check = columnCheck(page);
      await check.chooseBank('Other');
      await check.bankName.fill('Revolut');
      await closeWhileSaving(page, `${PROPOSALS}/*/confirm`, () => check.confirm.click());
      await expectToldOnceOnAccounts(page, ["Couldn't save these columns", RESERVED_BANK_NAME]);
    });

    test('changed columns refused after the step was closed say why once in a notice', async ({
      page,
    }) => {
      const root = await openFile(page, [refused({code: 'layout_unknown', file: 1})]);
      await root.getByRole('button', {name: 'Work out the columns'}).click();
      await root.getByRole('button', {name: 'Change columns'}).click();
      await closeWhileSaving(page, `${PROPOSALS}/*/correct`, () =>
        root.getByRole('button', {name: 'Show transactions'}).click(),
      );
      await expectToldOnceOnAccounts(page, ["Couldn't read your file again", UNREADABLE.message]);
    });

    test('changed columns refused after Back led to the check say why once in a notice', async ({
      page,
    }) => {
      const root = await openFile(page, [refused({code: 'layout_unknown', file: 1})]);
      await root.getByRole('button', {name: 'Work out the columns'}).click();
      await root.getByRole('button', {name: 'Change columns'}).click();
      await closeWhileSaving(
        page,
        `${PROPOSALS}/*/correct`,
        () => root.getByRole('button', {name: 'Show transactions'}).click(),
        addDataPage(page).back,
      );
      await expect(toasts(page)).toContainText("Couldn't read your file again");
      await expect(toasts(page)).toContainText(UNREADABLE.message);
      await expect(columnCheck(page).heading).toBeVisible();
      expect(await countAfterToasts(page, toasts(page))).toBe(1);
    });

    test('columns refused after Back left the check say why once in a notice', async ({page}) => {
      const root = await openFile(page, [refused({code: 'layout_unknown', file: 1})]);
      await root.getByRole('button', {name: 'Work out the columns'}).click();
      const check = columnCheck(page);
      await check.chooseBank('Other');
      await check.bankName.fill('Revolut');
      await closeWhileSaving(
        page,
        `${PROPOSALS}/*/confirm`,
        () => check.confirm.click(),
        addDataPage(page).back,
      );
      await expect(toasts(page)).toContainText("Couldn't save these columns");
      await expect(toasts(page)).toContainText(RESERVED_BANK_NAME);
      await expect(check.heading).toBeHidden();
      await expect(root).toBeVisible();
      expect(await countAfterToasts(page, toasts(page))).toBe(1);
    });
  });

  for (const {list, fails, says} of [
    {list: 'can be read', fails: false, says: "Couldn't add 1 transaction. Try again."},
    {list: 'cannot be read', fails: true, says: "Couldn't add all ticked transactions"},
  ])
    test(`transactions the bank never sent that are added in part after the person moved on are told by what is known when the list ${list}`, async ({
      page,
    }) => {
      const rows = Array.from({length: BANK_IMPORT_MAX_ROWS_PER_ADD + 2}, (_, index) => ({
        ...missingRow(1),
        id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      }));
      const api = await mockFileImport(page, {
        imports: [importSummary({rowsDoubtful: 0, rowsNotInBank: rows.length})],
        neverSentRows: rows,
        failAdds: {1: 409},
      });
      const release = await holdRequests(page, `${API_URL}/bank-imports/*/never-sent-rows/add`);
      await page.goto(`/add-data?step=summary&import=${importSummary().id}`);
      const {neverSent, back} = statementImport(page);
      try {
        await neverSent.way.click();
        await neverSent.tick(/^Example Pocket/).click();
        await neverSent.add.click();
        await expect.poll(() => release.held.length).toBe(1);
        await back.click();
        api.added.add(rows[rows.length - 1].id);
        await errorReply(page, `${API_URL}/bank-imports/*/never-sent-rows`, {
          status: 404,
          when: () => fails,
        });
      } finally {
        release();
      }
      await expect(toasts(page)).toContainText(says);
      expect(api.adds).toHaveLength(2);
    });

  test('Back while answers are being saved keeps the question shown, without the ones that are saved or already had an answer', async ({
    page,
  }) => {
    const rows = [1, 2, 3, 4].map(question);
    const url = (index: number) =>
      `${API_URL}/bank-imports/*/doubtful-rows/${rows[index].id}/resolve`;
    const api = await mockFileImport(page, {
      imports: [importSummary({rowsDoubtful: 4})],
      doubtfulRows: rows,
    });
    await errorReply(page, url(1), {
      status: 409,
      body: {statusCode: 409, code: 'row_answered', message: 'You already answered this row.'},
    });
    await errorReply(page, url(3), {times: 1, body: FAILED});
    const release = await holdRequests(page, url(0), {times: 1});
    await page.goto(`/add-data?step=duplicates&import=${importSummary().id}`);
    const review = await answerAll(page, 4);
    try {
      await expect.poll(() => release.held.length).toBe(1);
      await page.goBack();
      await expect(review.place).toHaveText('4 of 4');
    } finally {
      release();
    }
    await expect(toasts(page)).toContainText("Couldn't save 1 answer");
    await expect(review.place).toHaveText('1 of 1');
    await expect(review.inFile).toContainText('Example Payee 4');

    await review.separate.click();
    await review.save.click();
    await expect(addDataPage(page).heading('Statements imported')).toBeVisible();
    expect(api.resolves).toHaveLength(3);
  });

  test('logging out while answers are being saved stops the rest without a message', async ({
    page,
  }) => {
    const sent: string[] = [];
    page.on('request', (request) => {
      if (/\/resolve$/.test(new URL(request.url()).pathname) && request.method() === 'POST')
        sent.push(request.url());
    });
    await mockFileImport(page, {
      imports: [importSummary({rowsDoubtful: 3})],
      doubtfulRows: [1, 2, 3].map(question),
    });
    await mockApi<null>(page, `${API_URL}/auth/logout`, null);
    const release = await holdRequests(page, RESOLVES);
    await page.goto('/settings/data');
    await page.goto(`/add-data?step=duplicates&import=${importSummary().id}`);
    await answerAll(page, 3);
    try {
      await expect.poll(() => release.held.length).toBe(1);
      await addDataPage(page).leave();
      await settingsDialog(page).logOut();
      await expect(page).toHaveURL(LOGIN_PAGE);
    } finally {
      release();
    }
    await expect(page.getByRole('button', {name: 'Log in'})).toBeVisible();
    expect(await countAfterToasts(page, page.getByText("Couldn't save"))).toBe(0);
    expect(sent).toHaveLength(1);
  });
});
