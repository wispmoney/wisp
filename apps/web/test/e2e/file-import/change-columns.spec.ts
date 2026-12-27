import type {Page, Request, Route} from '@playwright/test';
import type {
  BankImportCorrectedLayoutProposal,
  BankImportLayoutError,
  BankImportLayoutProposal,
  CorrectBankImportLayoutProposalRequest,
} from '@wisp/contracts';
import {bankImportLayoutErrorMessage} from '@wisp/contracts';

import {layoutProposal} from '../../data/bank-import-layout-proposal.data';
import {API_URL, addDataPage, expect, test} from '../../fixtures';
import {columnChanges} from '../../parts/column-changes';
import {columnCheck} from '../../parts/column-check';
import {fulfillJson, holdRequests} from '../../utils/api-mocks';
import {
  TODAY,
  created,
  importFound,
  importSummary,
  mockFileImport,
  openImport,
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
  expectNoHorizontalOverflow,
} from '../../utils/layout';

const CORRECTED = `${API_URL}/bank-imports/layout-proposals/*/correct`;

const corrected =
  (fields: Partial<BankImportLayoutProposal> = {}) =>
  (route: Route) =>
    fulfillJson<BankImportCorrectedLayoutProposal>(route, layoutProposal(fields));

const unreadable = (route: Route) =>
  fulfillJson<BankImportLayoutError>(
    route,
    {
      statusCode: 400,
      code: 'layout_unreadable',
      message: bankImportLayoutErrorMessage({code: 'layout_unreadable'}),
    },
    400,
  );

const mappingIn = (request: Request) =>
  JSON.parse(sentForm(request).fields.mapping) as CorrectBankImportLayoutProposalRequest;

async function openColumns(
  page: Page,
  {
    answers = [corrected()],
    ...fields
  }: Partial<BankImportLayoutProposal> & {answers?: ((route: Route) => Promise<void>)[]} = {},
) {
  const api = await mockFileImport(page, {
    mapper: true,
    uploads: [refused({code: 'layout_unknown', file: 1}), created(importSummary({filesCount: 1}))],
    proposals: [proposed(layoutProposal(fields))],
    corrections: answers,
  });
  await page.goto('/accounts');
  const dialog = await openImport(page);
  await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('export.csv')]);
  await dialog.getByRole('button', {name: 'Work out the columns'}).click();
  const [check, changes] = [columnCheck(page), columnChanges(page)];
  await changes.open.click();
  await expect(changes.heading).toBeFocused();
  return {api, dialog, check, changes, corrections: api.corrections};
}

test.describe('changing the columns Wisp worked out, against a mocked column mapper', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  test.beforeEach(async ({page, freshAccount: _account}) => {
    await page.clock.setFixedTime(TODAY);
  });

  test('a wrong name column is changed by keyboard alone, and the transactions read again are saved', async ({
    page,
  }) => {
    const {preview, mapping} = layoutProposal();
    const [first] = preview.firstRows;
    const {api, dialog, check, changes, corrections} = await openColumns(page, {
      mapping: {
        ...mapping,
        columns: mapping.columns.map((column) =>
          column.field === 'counterparty' ? {...column, column: 2, header: 'Valuta'} : column,
        ),
      },
      answers: [
        corrected({
          preview: {
            ...preview,
            firstRows: [{...first, description: null, counterparty: 'Sample Books'}],
          },
        }),
      ],
    });
    const name = changes.choice('Auftraggeber/Empfänger');
    await expect(name).toHaveAccessibleName('Auftraggeber/Empfänger, Not used');
    await expect(dialog.getByRole('listitem').filter({has: name})).toContainText(
      'Example Shop GmbH',
    );
    await name.focus();
    await page.keyboard.press('Enter');
    const options = page.getByRole('menuitemradio');
    await expect(options.first()).toBeFocused();
    await page.keyboard.type('Name');
    await expect(options.filter({hasText: /^Name$/})).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(name).toHaveAccessibleName('Auftraggeber/Empfänger, Name');
    await expect(name).toBeFocused();
    await expect(changes.choice('Valuta')).toHaveAccessibleName('Valuta, Not used');
    await changes.show.focus();
    await page.keyboard.press('Enter');

    await expect(check.heading).toBeFocused();
    await expect(check.rows.first()).toContainText('Sample Books');
    await expect(check.bank).toHaveText('Example Bank');
    expect(sentForm(corrections[0]).files).toEqual(['export.csv']);
    expect(mappingIn(corrections[0])).toEqual({
      ...mapping,
      columns: expect.arrayContaining(
        mapping.columns.map(({header: _header, ...column}) => column),
      ) as unknown,
    });
    expect(api.proposals).toHaveLength(1);
    await check.confirm.focus();
    await page.keyboard.press('Enter');
    await importFound(dialog);
    expect(api.confirms).toEqual([{bankName: 'Example Bank'}]);
  });

  test('two amount columns take the place of one, and Show transactions waits for both', async ({
    page,
  }) => {
    const {mapping} = layoutProposal();
    const {check, changes, corrections} = await openColumns(page, {
      mapping: {
        ...mapping,
        amount: 'signed',
        columns: [
          {field: 'date', column: 1, header: 'Buchungstag'},
          {field: 'amount', column: 5, header: 'Soll'},
        ],
      },
    });
    await expect(changes.choice('An amount with a minus is')).toBeVisible();
    await changes.choose('Soll', 'Money out');
    await expect(changes.problem).toHaveText('Choose the money out and money in columns.');
    await expect(changes.show).toBeDisabled();
    await expect(changes.choice('An amount with a minus is')).toHaveCount(0);
    await changes.choose('Haben', 'Money in');
    await expect(changes.problem).toHaveText('');
    await changes.show.click();

    await expect(check.confirm).toBeEnabled();
    expect(mappingIn(corrections[0])).toMatchObject({
      amount: 'debitCredit',
      columns: [
        {field: 'date', column: 1},
        {field: 'moneyOut', column: 5},
        {field: 'moneyIn', column: 6},
      ],
    });
  });

  test('an amount with a column that says which way asks for its two words, and a balance for its side', async ({
    page,
  }) => {
    const {check, changes, corrections} = await openColumns(page);
    await changes.choose('Soll', 'Amount');
    await changes.choose('Haben', 'Money in or out');
    await expect(changes.problem).toHaveText('Enter the words that mean money out and money in.');
    await changes.word('out').fill('Soll');
    await changes.word('in').fill('Haben');
    await changes.choose('Valuta', 'Balance');
    await expect(changes.problem).toHaveText(
      'Choose whether the balance is the one after or before each row.',
    );
    await changes.choose('The balance is', 'Before each transaction');
    await changes.word('in').press('Enter');

    await expect(check.confirm).toBeEnabled();
    expect(mappingIn(corrections[0])).toMatchObject({
      amount: 'direction',
      direction: {moneyOut: 'Soll', moneyIn: 'Haben'},
      balance: 'before',
    });
  });

  test('a date in another order shows how it would be read, and one that does not fit stops it', async ({
    page,
  }) => {
    const {dialog, changes} = await openColumns(page, {
      dateExample: {written: '03/04/2026', date: '2026-04-03'},
      dateCheck: {written: '03/04/2026', date: '2026-04-03'},
      mapping: {...layoutProposal().mapping, dateFormat: 'DD/MM/YYYY'},
    });
    const read = changes.dates.getByRole('row').last();
    await expect(read).toHaveText('03/04/20263 April 2026');
    await changes.choose('Date order', 'MM/DD/YYYY');
    await expect(read).toHaveText('03/04/20264 March 2026');
    await changes.choose('Date order', 'YYYY-MM-DD');
    await expect(read).toHaveText('03/04/2026Not a date');
    await expect(changes.problem).toHaveText('Not every date fits this order.');
    await expect(changes.show).toBeDisabled();
    await expect(dialog.getByRole('listitem').filter({hasText: 'Date order'})).toBeVisible();
  });

  test('a refused correction says why, moves nothing and keeps every choice for another try', async ({
    page,
  }) => {
    const {check, changes, corrections} = await openColumns(page, {
      answers: [unreadable, corrected()],
    });
    await changes.choose('Valuta', 'Value date');
    await animationsSettled(addDataPage(page).root);
    const showAt = await boxOf(changes.show);
    const release = await holdRequests(page, CORRECTED);
    try {
      await changes.show.click();
      await expect(page.getByRole('button', {name: 'Reading your file'})).toBeFocused();
      await expect(changes.choice('Valuta')).toHaveAttribute('aria-disabled', 'true');
    } finally {
      release();
    }
    await expect(changes.problem).toHaveText(
      bankImportLayoutErrorMessage({code: 'layout_unreadable'}),
    );
    await expect(changes.show).toBeFocused();
    expect((await boxOf(changes.show)).height).toBe(showAt.height);
    await expect(changes.choice('Valuta')).toHaveAccessibleName('Valuta, Value date');

    await changes.show.click();
    await expect(check.confirm).toBeEnabled();
    expect(corrections.map(mappingIn)).toEqual([
      mappingIn(corrections[0]),
      mappingIn(corrections[0]),
    ]);
  });

  test('a preview that expired while its columns were changed offers to work them out again', async ({
    page,
  }) => {
    const {dialog, changes} = await openColumns(page, {
      answers: [refused({code: 'layout_proposal_expired', file: null})],
    });
    await changes.choose('Valuta', 'Value date');
    await changes.show.click();
    const alert = dialog.getByRole('alert');
    await expect(alert.getByText('This preview has expired')).toBeVisible();
    await expect(dialog.getByRole('button', {name: 'Work out the columns'})).toBeVisible();
    await expect(alert).toContainText('export.csv');
  });

  test('changes left waiting are still there, and Back leads to the columns as they were', async ({
    page,
  }) => {
    const {check, changes, corrections} = await openColumns(page);
    await changes.choose('Valuta', 'Value date');
    await addDataPage(page).leave();
    await reopenImport(page);
    await expect(changes.choice('Valuta')).toHaveAccessibleName('Valuta, Value date');

    await page.goBack();
    await expect(check.confirm).toBeEnabled();
    await check.howRead.click();
    await expect(check.fact('Value date')).toHaveCount(0);
    await changes.open.click();
    await expect(changes.choice('Valuta')).toHaveAccessibleName('Valuta, Value date');
    expect(corrections).toHaveLength(0);
  });

  test('an Excel day count is never shown, only the date it was read as', async ({page}) => {
    const {dialog, check, changes} = await openColumns(page, {
      dateExample: {written: '46083', date: '2026-03-02'},
      fileColumns: layoutProposal().fileColumns.map((column) =>
        column.column <= 2 ? {...column, example: '46083'} : column,
      ),
    });
    const first = dialog.getByRole('definition').filter({hasText: '2 March 2026'});
    const row = (label: string) =>
      dialog.getByRole('listitem').filter({has: changes.choice(label)});
    await expect(first).toBeVisible();
    await expect(changes.dates).toHaveCount(0);
    await expect(row('Buchungstag')).toContainText('2 March 2026');
    await changes.choose('Valuta', 'Value date');
    await expect(row('Valuta')).toContainText('2 March 2026');
    await expect(dialog.getByText('46083')).toHaveCount(0);
    await page.goBack();
    await expect(check.confirm).toBeEnabled();
    await expect(first).toBeVisible();
    await expect(dialog.getByText('46083')).toHaveCount(0);
  });

  test('long headings, examples and choices fit from 320 px, also at large text', async ({
    page,
  }) => {
    const long = 'Example Household Shared Everyday Account Payment Reference 2026';
    const {dialog, changes} = await openColumns(page, {
      fileColumns: layoutProposal().fileColumns.map(({column}) => ({
        column,
        header: column === 3 ? null : `${long} ${column}`,
        example: long.slice(0, 60),
      })),
    });
    await changes.choose('Column 3', 'Their account on money out');
    const fitsEverywhere = async () => {
      for (const width of [1440, 1000, 999, 390, 320]) {
        await page.setViewportSize({width, height: 700});
        await animationsSettled(dialog);
        await expectNoHorizontalOverflow(page);
      }
    };
    await fitsEverywhere();
    await atLargeText(page, fitsEverywhere);
    await expect(changes.problem).toBeInViewport();
    await expect(changes.show).toBeInViewport();
    const [row, control] = [
      await boxOf(dialog.getByRole('listitem').nth(2)),
      await boxOf(changes.choice('Column 3')),
    ];
    expect(control.x + control.width).toBeLessThanOrEqual(row.x + row.width + 1);
    expect(control.height).toBeGreaterThanOrEqual(44);
  });
});
