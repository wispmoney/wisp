import type {Page} from '@playwright/test';
import type {BankImportError} from '@wisp/contracts';

import {dateExample, layoutProposal} from '../../data/bank-import-layout-proposal.data';
import {API_URL, addDataPage, expect, sidebar, test} from '../../fixtures';
import {columnCheck} from '../../parts/column-check';
import {
  MALFORMED_REQUEST,
  errorReply,
  fulfillJson,
  holdRequests,
  rateLimited,
} from '../../utils/api-mocks';
import {
  LAYOUT_ID,
  RESERVED_BANK_NAME,
  TODAY,
  created,
  importFound,
  importSummary,
  mockFileImport,
  openImport,
  pickAnotherBank,
  proposed,
  refused,
  reopenImport,
  sentForm,
  statement,
} from '../../utils/file-import';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  layoutShifts,
  stateLines,
} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';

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
    {
      held,
      retried = [],
      confirmRefusals,
    }: {
      held?: Promise<void>;
      retried?: ReturnType<typeof created>[];
      confirmRefusals?: ReturnType<typeof refused>[];
    } = {},
  ) {
    const api = await mockFileImport(page, {
      mapper: true,
      uploads: [refused({code: 'layout_unknown', file: 2}), ...retried],
      proposals: [proposed(layoutProposal(), held)],
      confirmRefusals,
    });
    await page.goto('/');
    await page.getByRole('button', {name: 'Add a statement'}).click();
    const dialog = addDataPage(page).root;
    await pickAnotherBank(dialog);
    await dialog
      .getByTestId('bank-import-file-input')
      .setInputFiles([statement('statement-april.xml'), statement('export-example.csv')]);
    return {api, dialog};
  }

  async function workOutColumns(
    page: Page,
    {confirmRefusals}: {confirmRefusals?: ReturnType<typeof refused>[]} = {},
  ) {
    const {api, dialog} = await dropUnknownLayout(page, {
      confirmRefusals,
      retried: [
        created(importSummary({filesCount: 2, format: 'csv', layout: `learned-${LAYOUT_ID}`})),
      ],
    });
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();
    const check = columnCheck(page);
    await expect(check.confirm).toBeEnabled();
    return {api, dialog, check};
  }

  test("an unknown file's layout is worked out on request, with a working line while Cancel stays enabled, then previews the columns, the owner's first and last rows, their totals and the account", async ({
    page,
  }) => {
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    const {api, dialog} = await dropUnknownLayout(page, {held});

    const {alert} = addDataPage(page);
    await expect(alert.getByText('This file is new to Wisp')).toBeVisible();
    await expect(alert).toContainText('export-example.csv');
    await expect(alert).toContainText(
      'Wisp can still work out the columns. This sends the column names and a sample of rows, with letters and digits replaced, to an AI service. Neither file was imported.',
    );
    try {
      await dialog.getByRole('button', {name: 'Work out the columns'}).click();

      const working = dialog.getByRole('status').filter({hasText: 'Working out the columns…'});
      await expect(working).toBeVisible();
      // Browsers: a rotating element's box grows around its fixed centre.
      const [line, spinner] = [
        await boxOf(working.getByText(/^Working/)),
        await boxOf(working.locator('svg')),
      ];
      expect(line.height).toBeLessThan(28);
      expect(
        Math.abs(spinner.y + spinner.height / 2 - (line.y + line.height / 2)),
      ).toBeLessThanOrEqual(2);
      await expect(dialog.getByRole('button', {name: 'Cancel'})).toBeEnabled();
    } finally {
      answer();
    }
    const check = columnCheck(page);
    const {rows} = check;
    await expect(check.heading).toBeFocused();
    expect(sentForm(api.proposals[0]).files).toEqual(['export-example.csv']);
    await expect(dialog.getByText('9 transactions · 2 Mar – 10 Mar 2026')).toBeVisible();
    await expect(check.dates.getByRole('row').last()).toHaveText('02.03.20262 March 2026');
    await expect(rows).toHaveCount(7);
    await expect(rows.first()).toContainText('Card payment Example Shop');
    await expect(rows.first()).toContainText('-€12.50');
    await expect(rows.first()).toContainText('money out');
    await expect(rows.nth(2)).toContainText('€2,500.00');
    await expect(rows.nth(2)).toContainText('money in');
    await expect(rows.locator('svg, img')).toHaveCount(0);
    await expect(check.leftOut).toHaveText('2 more');
    await expect(check.totals).toHaveText(
      /^Money in\+€2,545.00Money out-€944.69AccountDE89370400440532013000$/,
    );
  });

  for (const width of [1000, 1440]) {
    test(`at ${width} px the rows arrive where their grey ones stood while the columns were worked out`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      let answer!: () => void;
      const held = new Promise<void>((resolve) => (answer = resolve));
      const {dialog} = await dropUnknownLayout(page, {held});
      const bone = dialog.locator('[data-preview-bones] > *').first();
      let before;
      try {
        await dialog.getByRole('button', {name: 'Work out the columns'}).click();
        await expect(bone).toBeAttached();
        await animationsSettled(dialog);
        before = await boxOf(bone);
      } finally {
        answer();
      }
      const {rows} = columnCheck(page);
      await expect(rows).toHaveCount(7);
      await animationsSettled(dialog);
      const {x, y} = await boxOf(rows.first());
      expect(layoutShifts({x: before.x, y: before.y}, {x, y})).toEqual([]);
    });
  }

  test('how the file is read is folded, and names the columns, their headings, the account line and the dates', async ({
    page,
  }) => {
    const {check} = await workOutColumns(page);
    await expect(check.fact('Dates')).toHaveCount(0);
    await check.howRead.click();
    await expect(check.fact('Date')).toHaveText('Column 1 "Buchungstag"');
    await expect(check.fact('Money out').last()).toHaveText('Column 5 "Soll"');
    await expect(check.fact('Account').last()).toHaveText('Line 2 above the table');
    await expect(check.fact('Dates')).toHaveText('Written DD.MM.YYYY');
  });

  test('a worked-out layout asks no bank name or currency, guesses the bank, and imports the same drop with another bank picked once it looks right', async ({
    page,
  }) => {
    const {api, dialog, check} = await workOutColumns(page);
    await expect(dialog.getByRole('note')).toHaveCount(0);
    await expect(check.bank).toHaveText('Example Bank');
    await expect(check.bankName).toHaveCount(0);
    await expect(check.currency).toHaveCount(0);
    await check.bank.click();
    const banks = page.getByRole('menuitemradio');
    await expect(banks).toHaveText([...layoutProposal().banks, 'Other']);
    await banks.filter({hasText: 'ING'}).click();
    await expect(check.bank).toHaveText('ING');

    await check.confirm.click();
    await importFound(dialog);

    await expect(dialog.getByRole('heading', {name: 'Statements imported'})).toBeFocused();
    expect(api.confirms).toEqual([{bankName: 'ING', version: 'proposed'}]);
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

      const check = columnCheck(page);
      await expect(dialog.getByText(`${rowCount} transactions`)).toBeVisible();
      await expect(check.rows).toHaveCount(sample.firstRows.length + lastShown);
      await expect(check.leftOut).toHaveText([...separators]);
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
            dateExample: dateExample('03/04/2026', {
              'DD/MM/YYYY': '2026-04-03',
              'MM/DD/YYYY': '2026-03-04',
            }),
            dateCheck: {written: '03/04/2026', date: '2026-04-03'},
            endCheck: 'lastLine',
            mapping: {
              ...layoutProposal().mapping,
              columns: [
                {field: 'date', column: 1, header: 'Datum'},
                {field: 'amount', column: 7, header: 'Belopp'},
              ],
              amount: 'positiveOut',
              dateFormat: 'DD/MM/YYYY',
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
    const {alert} = addDataPage(page);
    await expect(
      alert.getByText("This file doesn't look the way Rabobank's exports usually do"),
    ).toBeVisible();
    await expect(alert).toContainText(
      'Try exporting it again, or use CAMT.053 or MT940 if your bank offers them. You can also work out the columns.',
    );
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();

    const check = columnCheck(page);
    const {bankName, confirm, currency} = check;
    await expect(check.dateQuestion.group).toHaveAccessibleName(
      'Is 03/04/2026 3 April or 4 March?',
    );
    await expect(check.dateQuestion.april).toBeChecked();
    await expect(check.endCheck).toHaveText(
      "The last line of this file isn't read as a transaction. If it should be one, download the file again.",
    );
    await expect(check.bank).toHaveText('Choose a bank');
    await expect(confirm).toBeDisabled();
    await check.chooseBank('Other');
    await expect(bankName).toHaveValue('');
    await expect(bankName).toHaveAttribute('maxlength', '60');
    await expect(confirm).toBeDisabled();
    await bankName.fill('Revolut');
    await bankName.press('Enter');
    await expect(bankName).toHaveAccessibleDescription(RESERVED_BANK_NAME);
    await expect(bankName).toBeFocused();
    expect(await countAfterToasts(page, page.getByText("Couldn't save these columns"))).toBe(0);
    await bankName.fill('  Example Savings Bank ');
    await expect(dialog.getByText(RESERVED_BANK_NAME)).toHaveCount(0);
    await expect(currency).toHaveText('EUR · Euro');
    await (await check.openCurrencies()).option('GBP · British Pound').click();
    await expect(currency).toHaveText('GBP · British Pound');
    await expect(check.totals).toContainText('£2,545.00');
    await expect(check.rows.first()).toContainText('Balance £995.50');

    await confirm.click();
    await importFound(dialog);

    await expect(dialog.getByRole('heading', {name: 'Statement imported'})).toBeVisible();
    expect(api.confirms).toEqual([
      {bankName: 'Revolut', currency: 'EUR', version: 'proposed'},
      {bankName: 'Example Savings Bank', currency: 'GBP', version: 'proposed'},
    ]);
  });

  test('a layout that could not be saved says so above the button, keeps what was chosen and saves on a second try', async ({
    page,
  }) => {
    const {api, dialog, check} = await workOutColumns(page);
    await check.chooseBank('ING');
    await errorReply(page, `${API_URL}/bank-imports/layout-proposals/*/confirm`, {
      status: 400,
      times: 1,
      body: MALFORMED_REQUEST,
    });
    await check.confirm.click();
    const failed = dialog.getByRole('alert').filter({hasText: "Couldn't save these columns"});
    await expect(failed).toHaveText("Couldn't save these columns. Try again.");
    await expect(check.confirm).toBeFocused();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await expect(check.bank).toHaveText('ING');

    await check.confirm.click();
    await expect(failed).toHaveCount(0);
    await importFound(dialog);
    await expect(dialog.getByRole('heading', {name: 'Statements imported'})).toBeFocused();
    expect(api.confirms).toEqual([{bankName: 'ING', version: 'proposed'}]);
  });

  for (const [reason, code, title] of [
    ['its preview expired', 'layout_proposal_expired', 'This preview has expired'],
    ['fifty layouts are saved already', 'layout_limit_reached', "You've added 50 kinds of files"],
  ] as const) {
    test(`Looks right when ${reason} says so with the files, and imports nothing`, async ({
      page,
    }) => {
      const {api, check} = await workOutColumns(page, {
        confirmRefusals: [refused({code, file: null})],
      });
      await check.confirm.click();

      const {alert} = addDataPage(page);
      await expect(alert.getByText(title)).toBeVisible();
      await expect(alert).toContainText('export-example.csv');
      expect(api.confirms).toHaveLength(1);
      expect(api.uploads).toHaveLength(0);
    });
  }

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
      proposals: [
        proposed(layoutProposal({bankName: 'example  bank', banks: ['ABN AMRO', 'ING']})),
      ],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('export.csv')]);
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();

    const check = columnCheck(page);
    await expect(check.bank).toHaveText('Other');
    await expect(check.bankName).toHaveValue('example  bank');
    await expectNoHorizontalOverflow(page);

    await check.bank.press('Enter');
    const banks = page.getByRole('dialog', {name: 'Bank'}).locator('[data-option]');
    await expect(banks).toHaveText(['ABN AMRO', 'ING', 'Other']);
    await expect(banks.last()).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(banks.nth(1)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(banks).toHaveCount(0);
    await expect(check.bank).toHaveText('ING');
    await addDataPage(page).leave();
    await reopenImport(page);
    await expect(check.bank).toHaveText('ING');
    await check.confirm.click();
    await importFound(dialog);

    await expect(dialog.getByRole('heading', {name: 'Statement imported'})).toBeVisible();
    expect(api.confirms).toEqual([{bankName: 'ING', version: 'proposed'}]);
  });

  test('Cancel stops the work and keeps the files, and leaving lets it run on; Back from the columns keeps them to continue and imports nothing', async ({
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

    await expect(addDataPage(page).alert.getByText('This file is new to Wisp')).toBeVisible();
    await expect(addDataPage(page).alert).toContainText('transactions.csv');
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
    await expect(columnCheck(page).heading).toBeFocused();
    await addDataPage(page).back.click();
    await expect(addDataPage(page).goesOn).toHaveText(
      'Continue: transactions.csvCheck the columns',
    );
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

    const {alert} = addDataPage(page);
    await expect(alert.getByText("Can't work out columns right now")).toBeVisible();
    await expect(alert).toContainText(
      'Try again in a moment. Each try counts towards the 5 allowed in 24 hours. Nothing was imported.',
    );
    await expect(addDataPage(page).alert).toContainText('transactions.csv');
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
      /Every try counts, also one that didn't work or that you cancelled\. You can try again today at (16:30|4:30\sPM)\. Nothing was imported\./,
    );
  });

  test('a failed load of Added by you says so among the files Wisp can read, and Try again lists them', async ({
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

    const failed = dialog
      .getByRole('alert')
      .filter({hasText: "Couldn't load the file types you added"});
    await expect(failed).toBeVisible();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    failing = false;
    await dialog.getByRole('button', {name: 'Try again'}).click();
    await expect(dialog.getByRole('list', {name: 'Added by you'}).getByRole('listitem')).toHaveText(
      [/^Example Bank/],
    );
    await expect(failed).toHaveCount(0);
  });

  test('lists Added by you under the files Wisp can read, and removes them in place, saying so when that fails', async ({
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

    const yours = dialog.getByRole('list', {name: 'Added by you'}).getByRole('listitem');
    await expect(yours).toHaveText([
      /^Example Bank\s*Added today/,
      /^Example Savings Bank\s*Added 1 Oct/,
    ]);
    const remove = dialog.getByRole('button', {name: 'Remove Example Bank'});
    const removeNext = dialog.getByRole('button', {name: 'Remove Example Savings Bank'});
    await expectLoaded(dialog);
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

  async function loseRemoval(page: Page, {arrives}: {arrives: boolean}) {
    const layout = {id: LAYOUT_ID, bankName: 'Example Bank', createdAt: TODAY.toISOString()};
    const api = await mockFileImport(page, {mapper: true, layouts: [layout]});
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByRole('button', {name: 'Which files can Wisp read?'}).click();
    const release = await holdRequests(page, `${API_URL}/bank-imports/layouts/${LAYOUT_ID}`, {
      method: 'DELETE',
      times: 1,
      then: async (route) => {
        api.layouts = arrives ? [] : api.layouts;
        await route.abort('internetdisconnected');
      },
    });
    const yours = dialog.getByRole('list', {name: 'Added by you'}).getByRole('listitem');
    const remove = dialog.getByRole('button', {name: 'Remove Example Bank'});
    try {
      await remove.click();
      await expect(yours).toContainText('Removing…');
    } finally {
      release();
    }
    return {yours, remove};
  }

  test('a file type of your own whose removal got no answer leaves the list once it is gone', async ({
    page,
  }) => {
    const {yours} = await loseRemoval(page, {arrives: true});
    await expect(yours).toHaveCount(0);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
  });

  test('a file type of your own whose removal got no answer can be tried again once the list still has it', async ({
    page,
  }) => {
    const {yours, remove} = await loseRemoval(page, {arrives: false});
    await expect(yours.getByRole('alert')).toHaveText("Couldn't remove Example Bank. Try again.");
    await expect(remove).toBeFocused();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await remove.click();
    await expect(yours).toHaveCount(0);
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
    const check = columnCheck(page);
    const {picker, search, option} = await check.openCurrencies();

    await expect(option('EUR · Euro')).toBeInViewport();
    await search.fill('dollar');
    await expect(option('AUD · Australian Dollar')).toBeInViewport();
    await search.fill('dirham');
    await expect(picker.getByRole('option')).toHaveText([/^AED/, /^MAD/]);
    // ECB: no longer publishes some currencies old statements are in, such as HRK.
    await search.fill('hrk');
    await option('HRK · Croatian Kuna').click();
    await expect(picker).toBeHidden();
    await expect(check.currency).toHaveText('HRK · Croatian Kuna');
    await expect(check.heading).toBeVisible();
  });

  test('keeps the column preview and Added by you inside 390px and 320px with long names and amounts', async ({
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
      dateExample: dateExample('03/04/2026', {
        'DD/MM/YYYY': '2026-04-03',
        'MM/DD/YYYY': '2026-03-04',
      }),
      dateCheck: {written: '03/04/2026', date: '2026-04-03'},
      endCheck: 'lastAmount',
      mapping: {
        ...layoutProposal().mapping,
        dateFormat: 'DD/MM/YYYY',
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
    const check = columnCheck(page);
    await expect(check.dateQuestion.group).toBeVisible();
    await expect(check.endCheck).toHaveText(
      'This file may stop partway through its last amount. Check that amount below, or download the file again.',
    );
    await check.howRead.click();
    await expectLoaded(dialog);
    for (const width of [1440, 1000, 390, 320]) {
      await page.setViewportSize({width, height: 700});
      await animationsSettled(dialog);
      await expectNoHorizontalOverflow(page);
      expect(await check.rows.first().evaluate((row) => row.scrollWidth - row.clientWidth)).toBe(0);
    }
    await atLargeText(page, async () => {
      await animationsSettled(dialog);
      await expectNoHorizontalOverflow(page);
      const first = check.rows.first();
      const [amount, detail] = [
        await boxOf(first.getByText('-€1,234,567.89')),
        await boxOf(first.locator('[data-detail]')),
      ];
      expect(detail.y).toBeGreaterThanOrEqual(amount.y + amount.height);
      const total = check.totals.getByText('-€987,654,321.00', {exact: true}).last();
      expect(await stateLines(total)).toHaveLength(1);
    });
    await expect(check.confirm).toBeInViewport();
    expect((await boxOf(check.confirm)).height).toBeGreaterThanOrEqual(44);
    const {picker, search, option} = await check.openCurrencies();
    await animationsSettled(picker);
    await expectNoHorizontalOverflow(page);
    await search.fill('aed');
    await option('AED · United Arab Emirates Dirham').click();
    await expect(picker).toBeHidden();
    await expect(check.currency).toHaveText('AED · United Arab Emirates Dirham');
    await expectNoHorizontalOverflow(page);
    await addDataPage(page).back.click();
    await dialog.getByRole('button', {name: 'Which files can Wisp read?'}).click();
    await expect(dialog.getByRole('list', {name: 'Added by you'})).toBeVisible();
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
