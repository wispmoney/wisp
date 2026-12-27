import type {Page, Route} from '@playwright/test';
import type {BankImportError, BankImportLayoutProposal} from '@wisp/contracts';

import {layoutProposal} from '../../data/bank-import-layout-proposal.data';
import {API_URL, addDataPage, expect, sidebar, test} from '../../fixtures';
import {
  MALFORMED_REQUEST,
  errorReply,
  fulfillJson,
  holdRequests,
  rateLimited,
} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {
  KNOWN_BANKS,
  LAYOUT_ID,
  RESERVED_BANK_NAME,
  TODAY,
  created,
  importFound,
  importSummary,
  mockFileImport,
  openImport,
  pickAnotherBank,
  refused,
  reopenImport,
  sentForm,
  statement,
} from '../../utils/file-import';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  layoutShifts,
} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';

const proposed =
  (proposal: BankImportLayoutProposal, hold?: Promise<void>) => async (route: Route) => {
    await hold;
    await fulfillJson<BankImportLayoutProposal>(route, proposal, 201);
  };

test.describe('working out the columns of an unknown file, against a mocked column mapper', () => {
  test.use({
    serviceWorkers: 'block',
    timezoneId: 'Europe/Amsterdam',
  });

  test.beforeEach(async ({page, freshAccount: _account}) => {
    await page.clock.setFixedTime(TODAY);
  });

  async function dropUnknownLayout(
    page: Page,
    {held, retried = []}: {held?: Promise<void>; retried?: ReturnType<typeof created>[]} = {},
  ) {
    const api = await mockFileImport(page, {
      mapper: true,
      uploads: [refused({code: 'layout_unknown', file: 2}), ...retried],
      proposals: [proposed(layoutProposal(), held)],
    });
    await page.goto('/');
    await page.getByRole('button', {name: 'Choose your bank'}).click();
    const dialog = addDataPage(page).root;
    await pickAnotherBank(dialog);
    await dialog
      .getByTestId('bank-import-file-input')
      .setInputFiles([statement('statement-april.xml'), statement('export-example.csv')]);
    return {api, dialog};
  }

  async function workOutColumns(page: Page) {
    const {api, dialog} = await dropUnknownLayout(page, {
      retried: [
        created(importSummary({filesCount: 2, format: 'csv', layout: `learned-${LAYOUT_ID}`})),
      ],
    });
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();
    await expect(dialog.getByRole('heading', {name: 'Check the columns'})).toBeVisible();
    return {api, dialog, preview: dialog.getByRole('group', {name: 'Preview'})};
  }

  test("an unknown file's layout is worked out on request, with a working line while Cancel stays enabled, then previews the columns, the owner's first and last rows, their totals and the account", async ({
    page,
  }) => {
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    const {api, dialog} = await dropUnknownLayout(page, {held});

    const alert = dialog.getByRole('alert');
    await expect(alert.getByText("This file's layout isn't known yet")).toBeVisible();
    await expect(alert).toContainText('export-example.csv');
    await expect(alert).toContainText(
      'Wisp can still work out the columns. This sends the column names and a sample of rows, with letters and digits replaced, to an AI service. Neither file was imported.',
    );
    try {
      await dialog.getByRole('button', {name: 'Work out the columns'}).click();

      const working = dialog.getByRole('status').filter({hasText: 'Working out the columns…'});
      await expect(working).toBeVisible();
      // Browsers: a rotating element's box grows around its fixed centre.
      const [line, spinner] = [await boxOf(working), await boxOf(working.locator('svg'))];
      expect(line.height).toBeLessThan(28);
      expect(
        Math.abs(spinner.y + spinner.height / 2 - (line.y + line.height / 2)),
      ).toBeLessThanOrEqual(2);
      await expect(dialog.getByRole('button', {name: 'Cancel'})).toBeEnabled();
    } finally {
      answer();
    }
    await expect(dialog.getByRole('heading', {name: 'Check the columns'})).toBeVisible();
    const preview = dialog.getByRole('group', {name: 'Preview'});
    expect(sentForm(api.proposals[0]).files).toEqual(['export-example.csv']);
    await expect(preview).toContainText(
      'Date: column 1 · Money out: column 5 · Money in: column 6 · Currency: column 7 · Name: column 3 · Description: column 4 · Account: line 2 above the table · Dates written DD.MM.YYYY',
    );
    await expect(preview.getByText('9 transactions · 2 Mar – 10 Mar 2026')).toBeVisible();
    const rows = preview.getByRole('listitem').filter({hasNotText: / more$/});
    await expect(rows).toHaveCount(7);
    await expect(rows.first()).toContainText('Card payment Example Shop');
    await expect(rows.first()).toContainText('-€12.50');
    await expect(rows.first()).toContainText('money out');
    await expect(rows.nth(2)).toContainText('€2,500.00');
    await expect(rows.nth(2)).toContainText('money in');
    await expect(preview.getByText('2 more')).toBeVisible();
    await expect(preview.getByRole('group', {name: 'Totals'})).toHaveText(
      /Money in\s*€2,545.00\s*Money out\s*-€944.69/,
    );
    await expect(preview.getByText('Account DE89370400440532013000')).toBeVisible();
  });

  test('a worked-out layout asks no bank name or currency, guesses the bank, and imports the same drop with another bank picked once it looks right', async ({
    page,
  }) => {
    const {api, dialog, preview} = await workOutColumns(page);
    await expect(preview.getByRole('note')).toHaveCount(0);
    const bank = preview.getByLabel('Bank', {exact: true});
    await expect(bank).toHaveText('Example Bank');
    await expect(preview.getByLabel('Bank name')).toHaveCount(0);
    await expect(preview.getByLabel('Currency')).toHaveCount(0);
    await bank.click();
    await expect(page.getByRole('option')).toHaveText([...KNOWN_BANKS, 'Other']);
    await page.getByRole('option', {name: 'ING'}).click();
    await expect(bank).toHaveText('ING');

    await dialog.getByRole('button', {name: 'Looks right'}).click();
    await importFound(dialog);

    await expect(toasts(page)).toContainText('Imported 2 files');
    expect(api.confirms).toEqual([{bankName: 'ING'}]);
    expect(api.banksReads).toBe(1);
    expect([...api.previews, ...api.uploads].map((request) => sentForm(request).files)).toEqual([
      ['statement-april.xml', 'export-example.csv'],
      ['statement-april.xml', 'export-example.csv'],
      ['statement-april.xml', 'export-example.csv'],
    ]);
  });

  for (const [rowCount, lastShown, separators] of [
    [6, 1, []],
    [7, 2, []],
    [8, 2, ['1 more']],
  ] as const) {
    test(`a preview of ${rowCount} rows shows ${separators.length > 0 ? `"${separators[0]}"` : 'no separator'} between the first and last rows`, async ({
      page,
    }) => {
      const {preview: sample} = layoutProposal();
      await mockFileImport(page, {
        mapper: true,
        uploads: [refused({code: 'layout_unknown', file: 1})],
        proposals: [
          proposed(
            layoutProposal({
              preview: {...sample, rowCount, lastRows: sample.lastRows.slice(-lastShown)},
            }),
          ),
        ],
      });
      await page.goto('/accounts');
      const dialog = await openImport(page);
      await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('export.csv')]);
      await dialog.getByRole('button', {name: 'Work out the columns'}).click();

      const preview = dialog.getByRole('group', {name: 'Preview'});
      await expect(preview.getByText(`${rowCount} transactions`)).toBeVisible();
      await expect(preview.getByRole('listitem').filter({hasNotText: / more$/})).toHaveCount(
        sample.firstRows.length + lastShown,
      );
      await expect(preview.getByText(/^\s*\d+\s+more\s*$/)).toHaveText([...separators]);
    });
  }

  test('a file whose dates read both ways or whose last line is left out asks for a check, and one that names no currency or bank asks for them', async ({
    page,
  }) => {
    const api = await mockFileImport(page, {
      mapper: true,
      uploads: [
        refused({code: 'layout_not_recognized', file: 1, layout: 'rabobank-nl'}),
        created(importSummary({filesCount: 1, format: 'csv'})),
      ],
      proposals: [
        proposed(
          layoutProposal({
            bankName: null,
            currencyNeeded: true,
            dateCheck: {written: '03/04/2026', date: '2026-04-03'},
            endCheck: 'lastLine',
            mapping: {
              ...layoutProposal().mapping,
              columns: [
                {field: 'date', column: 1, header: 'Datum'},
                {field: 'amount', column: 7, header: 'Belopp'},
              ],
              amount: 'positiveOut',
            },
            preview: {
              ...layoutProposal().preview,
              firstRows: layoutProposal().preview.firstRows.map((row, index) => ({
                ...row,
                balanceAfter: index === 0 ? '995.50' : null,
              })),
            },
          }),
        ),
      ],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog
      .getByTestId('bank-import-file-input')
      .setInputFiles([statement('transactions.csv')]);
    const alert = dialog.getByRole('alert');
    await expect(
      alert.getByText("This file doesn't look the way Rabobank's exports usually do"),
    ).toBeVisible();
    await expect(alert).toContainText(
      'Try exporting it again, or use CAMT.053 or MT940 if your bank offers them. You can also work out the columns.',
    );
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();

    const preview = dialog.getByRole('group', {name: 'Preview'});
    await expect(preview.getByRole('note', {name: 'Date check'})).toContainText(
      '03/04/2026 was read as 3 April 2026',
    );
    await expect(preview.getByRole('note', {name: 'End of file check'})).toHaveText(
      "The last line of this file isn't read as a transaction. If it should be one, download the file again.",
    );
    await expect(preview).toContainText('Amount: column 7, positive for money out');
    const confirm = dialog.getByRole('button', {name: 'Looks right'});
    const bank = preview.getByLabel('Bank', {exact: true});
    await expect(bank).toHaveText('Choose a bank');
    await expect(confirm).toBeDisabled();
    await bank.click();
    await page.getByRole('option', {name: 'Other'}).click();
    const bankName = preview.getByLabel('Bank name');
    await expect(bankName).toHaveValue('');
    await expect(bankName).toHaveAttribute('maxlength', '60');
    await expect(confirm).toBeDisabled();
    await bankName.fill('Revolut');
    await confirm.click();
    await expect(preview.getByText(RESERVED_BANK_NAME)).toBeVisible();
    await expect(bankName).toHaveAttribute('aria-invalid', 'true');
    expect(await countAfterToasts(page, page.getByText("Couldn't save this layout"))).toBe(0);
    await bankName.fill('  Example Savings Bank ');
    await expect(preview.getByText(RESERVED_BANK_NAME)).toHaveCount(0);
    const currency = preview.getByLabel('Currency');
    await expect(currency).toHaveText('EUR · Euro');
    await currency.click();
    const currencies = page.getByRole('dialog', {name: 'Currency'});
    await currencies.getByRole('button', {name: 'GBP British Pound'}).click();
    await expect(currency).toHaveText('GBP · British Pound');
    await expect(preview.getByRole('group', {name: 'Totals'})).toContainText('£2,545.00');
    await expect(
      preview
        .getByRole('listitem')
        .filter({hasNotText: / more$/})
        .first(),
    ).toContainText('Balance £995.50');

    await confirm.click();
    await importFound(dialog);

    await expect(dialog.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
    expect(api.confirms).toEqual([
      {bankName: 'Revolut', currency: 'EUR'},
      {bankName: 'Example Savings Bank', currency: 'GBP'},
    ]);
  });

  test('a layout that could not be saved says so in a toast, and saves on a second try', async ({
    page,
  }) => {
    const {dialog, preview} = await workOutColumns(page);
    await errorReply(page, `${API_URL}/bank-imports/layout-proposals/*/confirm`, {
      status: 400,
      times: 1,
      body: MALFORMED_REQUEST,
    });
    const confirm = dialog.getByRole('button', {name: 'Looks right'});
    await confirm.click();
    await expect(toasts(page)).toContainText("Couldn't save this layout");
    await expect(preview.getByRole('alert')).toHaveCount(0);

    await confirm.click();
    await importFound(dialog);
    await expect(toasts(page)).toContainText('Imported 2 files');
  });

  test("a failed load of the owner's banks says so in the picker's place, and Try again brings the picker back", async ({
    page,
  }) => {
    await mockFileImport(page, {
      mapper: true,
      uploads: [refused({code: 'layout_unknown', file: 1})],
      proposals: [proposed(layoutProposal())],
      banksFailures: 1,
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('export.csv')]);
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();

    const preview = dialog.getByRole('group', {name: 'Preview'});
    const failed = preview.getByRole('alert').filter({hasText: "Couldn't load your banks"});
    await expect(failed).toHaveCount(1);
    await expect(failed).toContainText('429');
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await expect(preview.getByLabel('Bank', {exact: true})).toHaveCount(0);
    await expect(dialog.getByRole('button', {name: 'Looks right'})).toBeDisabled();

    const release = await holdRequests(page, `${API_URL}/bank-imports/layout-proposals/*/banks`);
    const bank = preview.getByLabel('Bank', {exact: true});
    try {
      await failed.getByRole('button', {name: 'Try again'}).click();
      await expect(failed).toHaveCount(0);
      await expect(bank).toHaveText('Loading your banks…');
      await expect(bank).toBeDisabled();
      await expect(preview.getByLabel('Bank name')).toHaveCount(0);
    } finally {
      release();
    }

    await expect(bank).toHaveText('Example Bank');
    await expect(dialog.getByRole('button', {name: 'Looks right'})).toBeEnabled();
  });

  test('the typed bank name and the currency of a column check survive leaving, and are what is saved', async ({
    page,
  }) => {
    const api = await mockFileImport(page, {
      mapper: true,
      uploads: [
        refused({code: 'layout_unknown', file: 1}),
        created(importSummary({filesCount: 1, format: 'csv'})),
      ],
      proposals: [
        proposed(layoutProposal({bankName: 'Example Regional Bank', currencyNeeded: true})),
      ],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('export.csv')]);
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();
    const preview = dialog.getByRole('group', {name: 'Preview'});
    const bank = preview.getByLabel('Bank', {exact: true});
    await preview.getByLabel('Bank name').fill('Example Savings Bank');
    await preview.getByLabel('Currency').click();
    await page
      .getByRole('dialog', {name: 'Currency'})
      .getByRole('button', {name: 'GBP British Pound'})
      .click();
    await addDataPage(page).leave();
    await reopenImport(page);

    await expect(bank).toHaveText('Other');
    await expect(preview.getByLabel('Bank name')).toHaveValue('Example Savings Bank');
    await expect(preview.getByLabel('Currency')).toHaveText('GBP · British Pound');
    await dialog.getByRole('button', {name: 'Looks right'}).click();
    await expect
      .poll(() => api.confirms)
      .toEqual([{bankName: 'Example Savings Bank', currency: 'GBP'}]);
  });

  test('columns confirmed late leave the file chosen meanwhile alone', async ({page}) => {
    const api = await mockFileImport(page, {
      mapper: true,
      uploads: [
        refused({code: 'layout_unknown', file: 1}),
        created(importSummary({filesCount: 1})),
      ],
      proposals: [proposed(layoutProposal())],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    const input = dialog.getByTestId('bank-import-file-input');
    await input.setInputFiles([statement('export.csv')]);
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();
    const release = await holdRequests(page, `${API_URL}/bank-imports/layout-proposals/*/confirm`);
    const check = dialog.getByRole('heading', {name: 'Check before you import'});
    try {
      await dialog.getByRole('button', {name: 'Looks right'}).click();
      await expect.poll(() => release.held.length).toBe(1);
      await addDataPage(page).leave();
      await openImport(page);
      await input.setInputFiles([statement('statement-april.xml')]);
      await expect(check).toBeVisible();
    } finally {
      release();
    }
    await (await release.held[0].response())!.finished();
    await nextFrames(page);

    await expect(check).toBeVisible();
    await expect(dialog.getByText('statement-april.xml').first()).toBeAttached();
    expect(api.previews.map((request) => sentForm(request).files)).toEqual([
      ['export.csv'],
      ['statement-april.xml'],
    ]);
  });

  test('on a phone a guessed bank the owner does not have starts as Other with the guess typed in, and another can be picked, which survives leaving', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    const api = await mockFileImport(page, {
      mapper: true,
      uploads: [
        refused({code: 'layout_unknown', file: 1}),
        created(importSummary({filesCount: 1, format: 'csv'})),
      ],
      proposals: [proposed(layoutProposal({bankName: 'example  bank'}))],
      banks: ['ABN AMRO', 'ING'],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('export.csv')]);
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();

    const preview = dialog.getByRole('group', {name: 'Preview'});
    await expect(preview.getByLabel('Bank', {exact: true})).toHaveText('Other');
    await expect(preview.getByLabel('Bank name')).toHaveValue('example  bank');
    await expectNoHorizontalOverflow(page);

    await preview.getByLabel('Bank', {exact: true}).press('Enter');
    const banks = page.getByRole('dialog', {name: 'Bank', exact: true});
    await expect(banks.getByRole('radio')).toHaveText(['ABN AMRO', 'ING', 'Other']);
    await expect(banks.getByRole('radio', {name: 'Other'})).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(banks.getByRole('radio', {name: 'ING'})).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(banks).toHaveCount(0);
    await expect(preview.getByLabel('Bank', {exact: true})).toHaveText('ING');
    await addDataPage(page).leave();
    await reopenImport(page);
    await expect(preview.getByLabel('Bank', {exact: true})).toHaveText('ING');
    await dialog.getByRole('button', {name: 'Looks right'}).click();
    await importFound(dialog);

    await expect(dialog.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
    expect(api.confirms).toEqual([{bankName: 'ING'}]);
  });

  test('Not right discards the proposal and imports nothing; Cancel stops the work and keeps the files, and leaving lets it run on', async ({
    page,
  }) => {
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    const api = await mockFileImport(page, {
      mapper: true,
      uploads: [refused({code: 'layout_unknown', file: 1})],
      proposals: [
        proposed(layoutProposal(), new Promise<void>(() => undefined)),
        proposed(layoutProposal(), answered),
      ],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog
      .getByTestId('bank-import-file-input')
      .setInputFiles([statement('transactions.csv')]);
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();
    await dialog.getByRole('button', {name: 'Cancel'}).click();

    await expect(
      dialog.getByRole('alert').getByText("This file's layout isn't known yet"),
    ).toBeVisible();
    await expect(dialog.getByRole('alert')).toContainText('transactions.csv');
    try {
      await dialog.getByRole('button', {name: 'Work out the columns'}).click();
      await expect(dialog.getByRole('status').getByText('Working out the columns…')).toBeVisible();
      await addDataPage(page).leave();
      await sidebar(page).addData.click();
      await expect(addDataPage(page).goesOn).toHaveText(
        'Continue: transactions.csvWorking out the columns…',
      );
    } finally {
      answer();
    }
    await toasts(page)
      .filter({hasText: 'Check the columns'})
      .getByRole('button', {name: 'Check'})
      .click();
    await dialog.getByRole('button', {name: 'Not right'}).click();

    const alert = dialog.getByRole('alert');
    await expect(alert.getByText('Nothing was imported')).toBeVisible();
    await expect(alert).toContainText("This file's layout isn't supported yet.");
    await expect(alert.getByRole('button')).toHaveText([
      /^Choose another file/,
      'Tell us your bank',
    ]);
    expect(api.rejects).toEqual([layoutProposal().id]);
    expect(api.confirms).toEqual([]);
    expect(api.previews).toHaveLength(1);
    expect(api.uploads).toHaveLength(0);
  });

  test('says when a try at working out columns failed, found nothing or found several accounts, and when the limit allows another', async ({
    page,
  }) => {
    await mockFileImport(page, {
      mapper: true,
      uploads: [
        refused({code: 'layout_unknown', file: 1}),
        refused({code: 'layout_unknown', file: 1}),
        refused({code: 'layout_unknown', file: 1}),
      ],
      proposals: [
        (route) =>
          fulfillJson<BankImportError>(
            route,
            {statusCode: 503, message: '', code: 'mapper_unavailable', file: 1},
            503,
          ),
        (route) =>
          fulfillJson<BankImportError>(
            route,
            {statusCode: 422, message: '', code: 'layout_not_mappable', file: 1},
            422,
          ),
        (route) =>
          fulfillJson<BankImportError>(
            route,
            {statusCode: 422, message: '', code: 'several_accounts', file: 1},
            422,
          ),
        (route) =>
          fulfillJson<BankImportError>(
            route,
            {
              statusCode: 422,
              message: '',
              code: 'mapper_limit_reached',
              file: 1,
              retryAt: '2026-11-12T15:30:00.000Z',
            },
            422,
          ),
      ],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    const input = dialog.getByTestId('bank-import-file-input');
    await input.setInputFiles([statement('transactions.csv')]);
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();

    const alert = dialog.getByRole('alert');
    await expect(alert.getByText("Can't work out columns right now")).toBeVisible();
    await expect(alert).toContainText(
      'Try again later. Each try counts towards the 5 allowed in 24 hours. Nothing was imported.',
    );
    await expect(dialog.getByRole('alert')).toContainText('transactions.csv');
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();

    await expect(alert.getByText("Couldn't work out this file's columns")).toBeVisible();
    await expect(alert).toContainText(
      'Try another export format from your bank, such as CAMT.053 or MT940. Nothing was imported.',
    );
    await expect(dialog.getByRole('button', {name: 'Work out the columns'})).toHaveCount(0);

    await input.setInputFiles([statement('transactions.csv')]);
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();
    await expect(alert.getByText('This file holds several accounts')).toBeVisible();
    await expect(alert).toContainText(
      'Export one account at a time and import each file on its own. Nothing was imported.',
    );
    await expect(dialog.getByRole('button', {name: 'Work out the columns'})).toHaveCount(0);

    await input.setInputFiles([statement('transactions.csv')]);
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();
    await expect(alert.getByText("You've reached the limit of 5 tries in 24 hours")).toBeVisible();
    await expect(alert).toContainText(
      /Every try at working out columns counts, even one that failed or was cancelled\. You can try again today at (16:30|4:30\sPM)\. Nothing was imported\./,
    );
  });

  test('a failed load of Your layouts says so among the files Wisp can read, and Try again lists them', async ({
    page,
  }) => {
    await mockFileImport(page, {
      mapper: true,
      layouts: [{id: LAYOUT_ID, bankName: 'Example Bank', createdAt: TODAY.toISOString()}],
    });
    let failing = true;
    await rateLimited(page, `${API_URL}/bank-imports/layouts`, {when: () => failing});
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByRole('button', {name: 'Which files can Wisp read?'}).click();

    const failed = dialog.getByRole('alert').filter({hasText: "Couldn't load your layouts"});
    await expect(failed).toBeVisible();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    failing = false;
    await dialog.getByRole('button', {name: 'Try again'}).click();
    await expect(dialog.getByRole('list', {name: 'Your layouts'}).getByRole('listitem')).toHaveText(
      [/^Example Bank/],
    );
    await expect(failed).toHaveCount(0);
  });

  test('lists Your layouts under the files Wisp can read, and removes them in place, saying so when that fails', async ({
    page,
  }) => {
    const api = await mockFileImport(page, {
      mapper: true,
      layouts: [
        {id: LAYOUT_ID, bankName: 'Example Bank', createdAt: TODAY.toISOString()},
        {
          id: '00000000-0000-4000-8000-000000000602',
          bankName: 'Example Savings Bank',
          createdAt: '2026-10-01T09:00:00.000Z',
        },
      ],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByRole('button', {name: 'Which files can Wisp read?'}).click();

    const yours = dialog.getByRole('list', {name: 'Your layouts'}).getByRole('listitem');
    await expect(yours).toHaveText([
      /^Example Bank\s*Added today/,
      /^Example Savings Bank\s*Added 1 Oct/,
    ]);
    const remove = dialog.getByRole('button', {name: 'Remove Example Bank'});
    const removeNext = dialog.getByRole('button', {name: 'Remove Example Savings Bank'});
    const nextAt = await boxOf(removeNext);
    await errorReply(page, `${API_URL}/bank-imports/layouts/${LAYOUT_ID}`, {
      method: 'DELETE',
      times: 1,
    });
    await remove.click();
    await expect(yours.first().getByRole('alert')).toHaveText(
      "Couldn't remove Example Bank. Try again.",
    );
    await expect(remove).toBeFocused();
    expect(layoutShifts(nextAt, await boxOf(removeNext))).toEqual([]);

    await remove.click();
    await expect(yours).toHaveText([/^Example Savings Bank/]);
    await expect(removeNext).toBeFocused();
    expect(api.removed).toEqual([LAYOUT_ID]);
  });

  test('the currency of a file that names none is found by name or code, among currencies with and without current rates', async ({
    page,
  }) => {
    await mockFileImport(page, {
      mapper: true,
      uploads: [refused({code: 'layout_unknown', file: 1})],
      proposals: [proposed(layoutProposal({currencyNeeded: true}))],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('example.csv')]);
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();
    const currency = dialog.getByLabel('Currency');
    await currency.click();
    const currencies = page.getByRole('dialog', {name: 'Currency'});
    const search = currencies.getByRole('searchbox', {name: 'Search currencies'});

    await expect(currencies.getByRole('button', {name: 'EUR Euro'})).toBeInViewport();
    await search.fill('dollar');
    await expect(currencies.getByRole('button', {name: 'AUD Australian Dollar'})).toBeInViewport();
    await search.fill('dirham');
    await expect(currencies.getByRole('listitem')).toHaveText([/^AED/, /^MAD/]);
    // ECB: no longer publishes some currencies old statements are in, such as HRK.
    await search.fill('hrk');
    await currencies.getByRole('button', {name: 'HRK Croatian Kuna'}).click();
    await expect(currencies).toBeHidden();
    await expect(currency).toHaveText('HRK · Croatian Kuna');
    await expect(dialog.getByRole('heading', {name: 'Check the columns'})).toBeVisible();
  });

  test('keeps the column preview and Your layouts inside 390px and 320px with long names and amounts', async ({
    page,
  }) => {
    const long = 'Example Household Shared Everyday Account Payment Reference 2026';
    const row = (amount: string) => ({
      date: '2026-03-02',
      amount,
      currency: 'EUR',
      counterparty: long,
      description: long,
      balanceAfter: null,
    });
    const proposal = layoutProposal({
      bankName: 'Example Bank With A Long Name For Statements Exported 2026'.slice(0, 60),
      currencyNeeded: true,
      dateCheck: {written: '03/04/2026', date: '2026-04-03'},
      endCheck: 'lastAmount',
      mapping: {
        ...layoutProposal().mapping,
        columns: layoutProposal().mapping.columns.map((column) => ({...column, header: long})),
      },
      preview: {
        ...layoutProposal().preview,
        rowCount: 1_234_567,
        firstRows: Array.from({length: 5}, () => row('-1234567.89')),
        lastRows: [row('1234567.89'), row('-1234567.89')],
        totals: [{currency: 'EUR', moneyIn: '987654321.00', moneyOut: '987654321.00'}],
        accounts: ['DE89370400440532013000', 'GB82WEST12345698765432'],
      },
    });
    await mockFileImport(page, {
      mapper: true,
      uploads: [refused({code: 'layout_unknown', file: 1})],
      proposals: [proposed(proposal)],
      layouts: [{id: LAYOUT_ID, bankName: proposal.bankName!, createdAt: TODAY.toISOString()}],
    });
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement(`${long}.csv`)]);
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();
    await expect(dialog.getByRole('note', {name: 'Date check'})).toBeVisible();
    await expect(dialog.getByRole('note', {name: 'End of file check'})).toHaveText(
      'This file may stop partway through its last amount. Check that amount below, or download the file again.',
    );

    const previewRow = dialog
      .getByRole('group', {name: 'Preview'})
      .getByRole('listitem')
      .filter({hasNotText: / more$/})
      .last();
    for (const width of [1440, 390]) {
      await page.setViewportSize({width, height: 844});
      await animationsSettled(dialog);
      await expect
        .poll(async () => {
          const [box, tile] = await Promise.all([
            previewRow.boundingBox(),
            previewRow.locator('[aria-hidden="true"]').first().boundingBox(),
          ]);
          return box && tile ? [box.height, tile.width, tile.height] : null;
        })
        .toEqual([60, 36, 36]);
    }
    for (const width of [390, 320]) {
      await page.setViewportSize({width, height: 700});
      await expectNoHorizontalOverflow(page);
      const confirm = dialog.getByRole('button', {name: 'Looks right'});
      await expect(confirm).toBeInViewport();
      expect((await boxOf(confirm)).height).toBeGreaterThanOrEqual(44);
      const currency = dialog.getByLabel('Currency');
      expect((await boxOf(currency)).height).toBeGreaterThanOrEqual(44);
      await currency.click();
      const currencies = page.getByRole('dialog', {name: 'Currency'});
      await animationsSettled(currencies);
      await expect(currencies).toBeFocused();
      await expectNoHorizontalOverflow(page);
      await currencies.getByRole('searchbox', {name: 'Search currencies'}).fill('aed');
      const dirham = currencies.getByRole('button', {name: 'AED United Arab Emirates Dirham'});
      expect((await boxOf(dirham)).height).toBeGreaterThanOrEqual(44);
      await dirham.click();
      await expect(currencies).toBeHidden();
      await expect(currency).toHaveText('AED · United Arab Emirates Dirham');
    }
    await dialog.getByRole('button', {name: 'Not right'}).click();
    await dialog.getByRole('button', {name: 'Which files can Wisp read?'}).click();
    await expect(dialog.getByRole('list', {name: 'Your layouts'})).toBeVisible();
    const remove = dialog.getByRole('button', {name: `Remove ${proposal.bankName}`});
    for (const width of [390, 320]) {
      await page.setViewportSize({width, height: 700});
      await animationsSettled(dialog);
      await expectNoHorizontalOverflow(page);
      const [name, button] = await Promise.all([
        boxOf(dialog.getByText(proposal.bankName!, {exact: true})),
        boxOf(remove),
      ]);
      expect(name.x + name.width).toBeLessThanOrEqual(button.x);
      expect(button.x + button.width).toBeLessThanOrEqual(width);
      expect(button.height).toBeGreaterThanOrEqual(44);
    }
  });
});
