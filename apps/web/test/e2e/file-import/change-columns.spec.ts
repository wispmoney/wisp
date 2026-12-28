import type {Page, Request, Route} from '@playwright/test';
import type {
  BankImportCorrectedLayoutProposal,
  BankImportLayoutError,
  BankImportLayoutProposal,
  CorrectBankImportLayoutProposalRequest,
} from '@wisp/contracts';
import {bankImportLayoutErrorMessage} from '@wisp/contracts';

import {dateExample, dayCount, layoutProposal} from '../../data/bank-import-layout-proposal.data';
import {withIban} from '../../data/home-bank-data.data';
import {API_URL, addDataPage, expect, test} from '../../fixtures';
import {columnCheck} from '../../parts/column-check';
import {fulfillJson, holdRequests, loseReplies} from '../../utils/api-mocks';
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
import {setAmountsHidden} from '../../utils/hidden-amounts';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  layoutShifts,
} from '../../utils/layout';
import {expectPointers} from '../../utils/mouse-pointer';
import {countAfterToasts, toasts} from '../../utils/toasts';

const CONFIRM = `${API_URL}/bank-imports/layout-proposals/*/confirm`;
const CORRECTED = `${API_URL}/bank-imports/layout-proposals/*/correct`;

const corrected =
  (fields: Partial<BankImportLayoutProposal> = {}) =>
  (route: Route) =>
    fulfillJson<BankImportCorrectedLayoutProposal>(route, layoutProposal(fields));

const layoutRefused = (
  statusCode: number,
  refusal: Parameters<typeof bankImportLayoutErrorMessage>[0],
) => {
  const message = bankImportLayoutErrorMessage(refusal);
  return (route: Route) =>
    fulfillJson<BankImportLayoutError>(route, {statusCode, message, ...refusal}, statusCode);
};

const unreadable = layoutRefused(400, {code: 'layout_unreadable'});
const CHANGED = {code: 'preview_changed'} as const;

const mappingIn = (request: Request) =>
  JSON.parse(sentForm(request).fields.mapping) as CorrectBankImportLayoutProposalRequest;

function columnChanges(page: Page) {
  const {root, alert} = addDataPage(page);
  const named = (label: string) => page.getByRole('button', {name: new RegExp(`^${label}, `)});
  const row = (label: string) => root.getByRole('listitem').filter({has: named(label)});
  const choice = (label: string) => row(label).getByRole('button');
  return {
    heading: root.getByRole('heading', {name: 'Change columns'}),
    open: root.getByRole('button', {name: 'Change columns'}),
    dates: root.getByRole('table', {name: 'Dates'}),
    list: root.getByRole('list').filter({has: page.getByRole('button', {name: /^Date order, /})}),
    row,
    choice,
    word: (direction: 'out' | 'in') =>
      root.getByRole('textbox', {name: `Word in the file for money ${direction}`}),
    problem: alert,
    warning: root.getByRole('status').filter({hasText: /./}),
    show: root.getByRole('button', {name: 'Show transactions'}),
    async choose(label: string, option: string) {
      await choice(label).click();
      const named = {name: option, exact: true};
      const inMenuOrSheet = page
        .getByRole('menuitemradio', named)
        .or(page.getByRole('button', named));
      await inMenuOrSheet.click();
      await inMenuOrSheet.waitFor({state: 'detached'});
    },
  };
}

async function openColumns(
  page: Page,
  {
    answers = [corrected()],
    confirmRefusals,
    ...fields
  }: Partial<BankImportLayoutProposal> & {
    answers?: ((route: Route) => Promise<void>)[];
    confirmRefusals?: ((route: Route) => Promise<void>)[];
  } = {},
) {
  const api = await mockFileImport(page, {
    mapper: true,
    uploads: [refused({code: 'layout_unknown', file: 1}), created(importSummary({filesCount: 1}))],
    proposals: [proposed(layoutProposal(fields))],
    corrections: answers,
    confirmRefusals,
  });
  await page.goto('/accounts');
  const dialog = await openImport(page);
  await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('NL91ABNA0417164300_export.csv')]);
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
          version: 'corrected',
          preview: {
            ...preview,
            firstRows: [{...first, description: null, counterparty: 'Sample Books'}],
          },
        }),
      ],
    });
    const name = changes.choice('Auftraggeber/Empfänger');
    await expect(name).toHaveAccessibleName('Auftraggeber/Empfänger, Not used');
    await expect(changes.row('Auftraggeber/Empfänger')).toContainText('Example Shop GmbH');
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
    expect(sentForm(corrections[0]).files).toEqual(['NL91ABNA0417164300_export.csv']);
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
    expect(api.confirms).toEqual([{bankName: 'Example Bank', version: 'corrected'}]);
  });

  test("while amounts are hidden, the file's rows show theirs under a line that says so, and the totals stay hidden", async ({
    page,
  }) => {
    await setAmountsHidden(page);
    const {preview, mapping, fileColumns, dateExample} = layoutProposal();
    const ownWords: Record<number, object> = {
      3: {example: `${withIban('Example Shop').slice(0, -1)}…`},
      4: {example: withIban('Card payment')},
      6: {header: withIban('Haben')},
    };
    const withOwn = <Column extends {column: number}>(column: Column) =>
      Object.assign(column, ownWords[column.column]);
    const {dialog, check, changes} = await openColumns(page, {
      mapping: {...mapping, columns: mapping.columns.map(withOwn)},
      fileColumns: fileColumns.map(withOwn),
      dateExample: {...dateExample, written: withIban('02.03.2026')},
      preview: {
        ...preview,
        firstRows: preview.firstRows.map((row) => ({...row, balanceAfter: '1250.00'})),
      },
    });
    const line = dialog.getByText('Amounts are visible here so you can check them.');
    await expect(changes.row('Soll')).toContainText('12,50');
    await expect(changes.row('Auftraggeber/Empfänger')).toContainText('Example Shop ••…');
    await expect(changes.choice('Haben ••4300')).toBeVisible();
    await expect(line).toBeVisible();
    await changes.choose('Verwendungszweck', 'Date');
    await expect(changes.dates).toContainText('Card payment ••4300');
    await expect(dialog).toContainText("Card payment ••4300 doesn't fit this date order.");
    await expect(dialog).not.toContainText(/NL91/);
    await page.goBack();
    await expect(check.heading).toBeVisible();
    await expect(line).toBeVisible();
    await expect(check.rows.first()).toContainText('-€12.50');
    await expect(check.rows.first()).toContainText('Balance €1,250.00');
    await expect(check.rows.nth(2)).toContainText('+€2,500.00');
    await expect(check.totals).toContainText('+€••••');
    await expect(check.dates).toContainText('02.03.2026 ••4300');
    await check.howRead.click();
    await expect(check.fact('Money in')).toHaveText('Column 6 "Haben ••4300"');
    await expect(dialog).not.toContainText(/NL91/);
    const [said, firstRow] = [await boxOf(line), await boxOf(check.rows.first())];
    expect(said.y + said.height).toBeLessThanOrEqual(firstRow.y);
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
    await expect(changes.choice('Minus means')).toBeVisible();
    await changes.choose('Soll', 'Money out');
    await expect(changes.problem).toHaveText('Choose the money out and money in columns.');
    await expect(changes.show).toBeDisabled();
    await expect(changes.choice('Minus means')).toHaveCount(0);
    await changes.choose('Haben', 'Money in');
    await expect(changes.problem).toHaveCount(0);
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

  test('a date in another order shows how it would be read, and one that does not fit warns while the file can still be read', async ({
    page,
  }) => {
    const date = dateExample('03/04/2026', {
      'DD/MM/YYYY': '2026-04-03',
      'MM/DD/YYYY': '2026-03-04',
    });
    const {check, changes} = await openColumns(page, {
      dateExample: date,
      fileColumns: layoutProposal().fileColumns.map((column) =>
        column.column === 1
          ? {...column, example: date.written, readAs: date.readAs, isDayCount: false}
          : column,
      ),
      dateCheck: {written: '03/04/2026', date: '2026-04-03'},
      mapping: {...layoutProposal().mapping, dateFormat: 'DD/MM/YYYY'},
    });
    const read = changes.dates.getByRole('row').last();
    await expect(read).toHaveText('03/04/20263 April 2026');
    await changes.choose('Date order', 'MM/DD/YYYY 4 March 2026');
    await expect(read).toHaveText('03/04/20264 March 2026');
    await changes.choose('Date order', 'YYYY-MM-DD');
    await expect(read).toHaveText('03/04/2026Not a date');
    await expect(changes.warning).toHaveText("03/04/2026 doesn't fit this date order.");
    await changes.show.click();
    await expect(check.confirm).toBeEnabled();
  });

  test('a refused correction says why, keeps every choice, and its room stays through every other try', async ({
    page,
  }) => {
    const {check, changes, corrections} = await openColumns(page, {
      answers: [unreadable, unreadable, corrected()],
    });
    await page.setViewportSize({width: 390, height: 844});
    await changes.choose('Valuta', 'Value date');
    await changes.show.click();
    const why = bankImportLayoutErrorMessage({code: 'layout_unreadable'});
    await expect(changes.problem).toHaveText(why);
    await expect(changes.show).toBeFocused();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await animationsSettled(addDataPage(page).root);
    await expectLoaded(addDataPage(page).root);
    await expectPointers(page, {working: 2});
    const showAt = await boxOf(changes.show);

    const release = await holdRequests(page, CORRECTED);
    const reading = page.getByRole('button', {name: 'Reading your file'});
    try {
      await page.keyboard.press('Enter');
      await expect(reading).toBeFocused();
      await expect(changes.choice('Valuta')).toHaveAttribute('aria-disabled', 'true');
      await expectPointers(page, {off: 2});
      await expect(changes.problem).toHaveCount(0);
      expect(layoutShifts(showAt, await boxOf(reading))).toEqual([]);
    } finally {
      release();
    }
    await expect(changes.problem).toHaveText(why);
    expect(layoutShifts(showAt, await boxOf(changes.show))).toEqual([]);
    await expect(changes.choice('Valuta')).toHaveAccessibleName('Valuta, Value date');

    await changes.show.click();
    await expect(check.confirm).toBeEnabled();
    expect(new Set(corrections.map((request) => JSON.stringify(mappingIn(request)))).size).toBe(1);
  });

  test('on a phone the row whose date is taken away stays where it is, and the table says what is missing', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    const {changes} = await openColumns(page);
    await animationsSettled(addDataPage(page).root);
    await expectLoaded(addDataPage(page).root);
    const rowAt = await boxOf(changes.row('Buchungstag'));
    await changes.choose('Buchungstag', 'Not used');
    await expect(changes.dates.getByRole('row').last()).toHaveText('No date column–');
    expect(layoutShifts(rowAt, await boxOf(changes.row('Buchungstag')))).toEqual([]);
  });

  test('every row is as high and laid out as the others, beside its heading or below it', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    const {dialog, changes} = await openColumns(page);
    await expectLoaded(dialog);
    const rows = changes.list.getByRole('listitem');
    const layout = async () => {
      await animationsSettled(dialog);
      return rows.evaluateAll((all) =>
        all.map((row) => {
          const [name, control] = ['label', 'button'].map((part) =>
            row.querySelector(part)!.getBoundingClientRect(),
          );
          return {isBelow: control.top >= name.bottom};
        }),
      );
    };
    expect(new Set((await layout()).map(({isBelow}) => isBelow))).toEqual(new Set([false]));
    const heights = await rows.evaluateAll((all) =>
      all.slice(0, 2).map((row) => Math.round(row.getBoundingClientRect().height)),
    );
    expect(heights).toEqual([63, 63]);
    await atLargeText(page, async () => {
      expect(new Set((await layout()).map(({isBelow}) => isBelow))).toEqual(new Set([true]));
    });
  });

  test('a preview that expired while its columns were changed offers to work them out again', async ({
    page,
  }) => {
    const {dialog, changes} = await openColumns(page, {
      answers: [refused({code: 'layout_proposal_expired', file: null})],
    });
    await changes.choose('Valuta', 'Value date');
    await changes.show.click();
    const {alert} = addDataPage(page);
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

    await addDataPage(page).back.click();
    await expect(check.confirm).toBeEnabled();
    await check.howRead.click();
    await expect(check.fact('Value date')).toHaveCount(0);
    await changes.open.click();
    await expect(changes.choice('Valuta')).toHaveAccessibleName('Valuta, Value date');
    expect(corrections).toHaveLength(0);
  });

  test('an Excel day count shows as its date, also in a column that is not used, and an amount of the same number stays an amount', async ({
    page,
  }) => {
    const {dialog, check, changes} = await openColumns(page, {
      dateExample: {written: '46083', date: '2026-03-02', ...dayCount('2026-03-02')},
      fileColumns: layoutProposal().fileColumns.map((column) => {
        if (column.column <= 2) return {...column, example: '46083', ...dayCount('2026-03-02')};
        if (column.header === 'Soll')
          return {...column, example: '46083', ...dayCount('2026-03-02'), isDayCount: false};
        if (column.header === 'Verwendungszweck')
          return {
            ...column,
            ...dateExample('02.03.2026', {'DD.MM.YYYY': '2026-03-02'}),
            example: '02.03.2026',
          };
        return column;
      }),
    });
    const first = dialog.getByRole('definition').filter({hasText: '2 March 2026'});
    await expect(first).toBeVisible();
    await expect(changes.dates).toHaveCount(0);
    await expect(changes.row('Buchungstag')).toContainText('2 March 2026');
    await expect(changes.choice('Valuta')).toHaveAccessibleName('Valuta, Not used');
    await expect(changes.row('Valuta')).toContainText('2 March 2026');
    await expect(changes.row('Soll')).toContainText('46083');
    await expect(dialog.getByText('46083')).toHaveCount(1);
    await changes.choose('Verwendungszweck', 'Date');
    await expect(changes.dates.getByRole('row').last()).toHaveText('02.03.20262 March 2026');
    await changes.choose('Buchungstag', 'Date');
    await expect(changes.dates).toHaveCount(0);
    await page.goBack();
    await expect(check.confirm).toBeEnabled();
    await expect(first).toBeVisible();
    await expect(dialog.getByText('46083')).toHaveCount(0);
  });

  test('the date shown for the chosen column is its own, also when the one to check stands in another column', async ({
    page,
  }) => {
    const {changes} = await openColumns(page, {
      dateExample: dateExample('03/04/2026', {'DD/MM/YYYY': '2026-04-03'}),
      fileColumns: layoutProposal().fileColumns.map((column) =>
        column.column === 1 ? {...column, example: '46083', ...dayCount('2026-03-02')} : column,
      ),
    });
    const {root} = addDataPage(page);
    await expect(root.getByRole('definition').filter({hasText: '2 March 2026'})).toBeVisible();
    await expect(root.getByText('03/04/2026')).toHaveCount(0);
    await changes.choose('Buchungstag', 'Not used');
    await expect(root.getByRole('definition').filter({hasText: 'No date column'})).toBeVisible();
  });

  test('Back while the file is read again keeps the columns on the screen, and Looks right saves those', async ({
    page,
  }) => {
    const {api, dialog, check, changes, corrections} = await openColumns(page, {
      answers: [corrected({version: 'unseen'}), corrected()],
      confirmRefusals: [layoutRefused(409, CHANGED)],
    });
    await changes.choose('Valuta', 'Value date');
    const release = await holdRequests(page, CORRECTED);
    try {
      await changes.show.click();
      await expect(page.getByRole('button', {name: 'Reading your file'})).toBeFocused();
      await addDataPage(page).back.click();
      await expect(check.heading).toBeFocused();
    } finally {
      release();
    }
    await expect.poll(() => corrections.length).toBe(1);
    await expect(check.rows.first()).toContainText('Card payment Example Shop');
    await check.confirm.click();
    await importFound(dialog);

    const shown = layoutProposal().mapping;
    expect(mappingIn(corrections[1])).toEqual({
      ...shown,
      columns: shown.columns.map(({header: _header, ...column}) => column),
    });
    expect(api.confirms.map(({version}) => version)).toEqual(['proposed', 'proposed']);
  });

  test('a late answer to Looks right saves nothing once other columns are on the screen, and those are saved', async ({
    page,
  }) => {
    const {preview} = layoutProposal();
    const {api, dialog, check, changes, corrections} = await openColumns(page, {
      answers: [
        corrected({
          version: 'corrected',
          preview: {
            ...preview,
            firstRows: [{...preview.firstRows[0], description: 'Sample Books'}],
          },
        }),
        corrected(),
      ],
      confirmRefusals: [layoutRefused(409, CHANGED)],
    });
    await addDataPage(page).back.click();
    const release = await holdRequests(page, CONFIRM, {times: 1});
    const late = page.waitForResponse(CONFIRM);
    try {
      await check.confirm.click();
      await expect.poll(() => release.held.length).toBe(1);
      await addDataPage(page).leave();
      await reopenImport(page);
      await changes.open.click();
      await changes.choose('Valuta', 'Value date');
      await changes.show.click();
      await expect(check.rows.first()).toContainText('Sample Books');
    } finally {
      release();
    }
    await (await late).finished();
    await check.confirm.click();
    await importFound(dialog);

    expect(corrections).toHaveLength(1);
    expect(api.confirms.map(({version}) => version)).toEqual(['proposed', 'corrected']);
  });

  test('a late answer to Looks right does nothing after the columns were left and Back brought them again', async ({
    page,
  }) => {
    const {api, dialog, check, changes, corrections} = await openColumns(page, {
      confirmRefusals: [layoutRefused(409, CHANGED)],
    });
    await addDataPage(page).back.click();
    const release = await holdRequests(page, CONFIRM, {times: 1});
    const late = page.waitForResponse(CONFIRM);
    try {
      await check.confirm.click();
      await expect.poll(() => release.held.length).toBe(1);
      await addDataPage(page).leave();
      await reopenImport(page);
      await changes.open.click();
      await expect(changes.heading).toBeFocused();
      await page.goBack();
      await expect(check.heading).toBeFocused();
    } finally {
      release();
    }
    await (await late).finished();
    await check.confirm.click();
    await importFound(dialog);

    expect(corrections).toHaveLength(0);
    expect(api.confirms).toHaveLength(2);
  });

  test('a late answer to Show transactions leaves columns that are being changed again as they are', async ({
    page,
  }) => {
    const {check, changes} = await openColumns(page, {answers: [corrected(), corrected()]});
    await changes.choose('Valuta', 'Value date');
    const release = await holdRequests(page, CORRECTED, {times: 1});
    const late = page.waitForResponse(CORRECTED);
    try {
      await changes.show.click();
      await expect.poll(() => release.held.length).toBe(1);
      await addDataPage(page).back.click();
      await changes.open.click();
      await changes.choose('Valuta', 'Transaction date');
    } finally {
      release();
    }
    await (await late).finished();
    await changes.choose('Währung', 'Not used');
    await expect(changes.choice('Valuta')).toHaveAccessibleName('Valuta, Transaction date');
    await changes.show.click();
    await expect(check.confirm).toBeEnabled();
  });

  test('columns that read another way by now are shown again before Looks right saves them', async ({
    page,
  }) => {
    const {preview} = layoutProposal();
    const {api, dialog, check} = await openColumns(page, {
      answers: [
        corrected({
          version: 'read again',
          preview: {
            ...preview,
            firstRows: [{...preview.firstRows[0], description: 'Sample Books'}],
          },
        }),
      ],
      confirmRefusals: [layoutRefused(409, CHANGED)],
    });
    await addDataPage(page).back.click();
    await check.chooseBank('ING');
    await check.confirm.click();

    await expect(check.failure).toHaveText(
      'These columns were changed in the meantime. Check the transactions again.',
    );
    await expect(check.rows.first()).toContainText('Sample Books');
    await expect(check.bank).toHaveText('ING');
    expect(api.uploads).toHaveLength(0);
    await check.confirm.click();
    await importFound(dialog);
    expect(api.confirms).toEqual([
      {bankName: 'ING', version: 'proposed'},
      {bankName: 'ING', version: 'read again'},
    ]);
  });

  test('an account column let go after its correction gives the account line above the table back', async ({
    page,
  }) => {
    const {mapping} = layoutProposal();
    const {check, changes, corrections} = await openColumns(page, {
      answers: [
        corrected({
          mapping: {
            ...mapping,
            accountLine: null,
            columns: [...mapping.columns, {field: 'account', column: 2, header: 'Valuta'}],
          },
        }),
        corrected(),
      ],
    });
    await changes.choose('Valuta', 'Account');
    await changes.show.click();
    await expect(check.confirm).toBeEnabled();
    await changes.open.click();
    await expect(changes.choice('Valuta')).toHaveAccessibleName('Valuta, Account');
    await changes.choose('Valuta', 'Not used');
    await changes.show.click();

    await expect(check.confirm).toBeEnabled();
    expect(corrections.map((request) => mappingIn(request).accountLine)).toEqual([null, 2]);
  });

  test('a column used for two things says both, and one that cannot hold both is named before anything is sent', async ({
    page,
  }) => {
    const {mapping} = layoutProposal();
    const {check, changes, corrections} = await openColumns(page, {
      mapping: {
        ...mapping,
        columns: [
          {field: 'date', column: 1, header: 'Buchungstag'},
          {field: 'pending', column: 1, header: 'Buchungstag'},
          {field: 'moneyOut', column: 5, header: 'Soll'},
          {field: 'moneyIn', column: 6, header: 'Haben'},
          {field: 'balance', column: 6, header: 'Haben'},
          {field: 'counterparty', column: 4, header: 'Verwendungszweck'},
          {field: 'description', column: 4, header: 'Verwendungszweck'},
        ],
        balance: 'after',
      },
    });
    await expect(changes.choice('Buchungstag')).toHaveText('Date and pending');
    await expect(changes.choice('Verwendungszweck')).toHaveText('Name and description');
    await expect(changes.choice('Haben')).toHaveText('Money in and balance');
    await expect(changes.problem).toHaveText(
      'Column 6 is chosen twice. Choose one thing for each column.',
    );
    await expect(changes.show).toBeDisabled();
    await changes.choose('Haben', 'Money in');
    await expect(changes.problem).toHaveCount(0);
    await changes.show.click();

    await expect(check.confirm).toBeEnabled();
    expect(corrections).toHaveLength(1);
  });

  test('offline, both steps say so in place and keep what was chosen for another try', async ({
    page,
    context,
  }) => {
    const {api, dialog, check, changes, corrections} = await openColumns(page);
    await changes.choose('Valuta', 'Value date');
    await context.setOffline(true);
    await changes.show.click();
    await expect(changes.problem).toHaveText("Can't reach Wisp. Try again in a moment.");
    await expect(changes.choice('Valuta')).toHaveAccessibleName('Valuta, Value date');
    expect(corrections).toHaveLength(0);
    await context.setOffline(false);
    await changes.show.click();

    await check.chooseBank('ING');
    await context.setOffline(true);
    await check.confirm.click();
    await expect(check.failure).toHaveText("Can't reach Wisp. Try again in a moment.");
    await expect(check.bank).toHaveText('ING');
    expect(api.confirms).toHaveLength(0);
    await context.setOffline(false);
    await check.confirm.click();
    await importFound(dialog);
  });

  test('a correction whose answer is lost can be sent again with every choice', async ({page}) => {
    const {check, changes, corrections} = await openColumns(page);
    const lost = await loseReplies(page, CORRECTED, {arrives: false, times: 1});
    await changes.choose('Valuta', 'Value date');
    await changes.show.click();
    await expect(changes.problem).toHaveText(
      'The connection was lost while reading your file. Try again.',
    );
    await expect(changes.choice('Valuta')).toHaveAccessibleName('Valuta, Value date');
    await changes.show.click();

    await expect(check.confirm).toBeEnabled();
    expect(mappingIn(corrections[0])).toEqual(mappingIn(lost[0]));
  });

  for (const width of [390, 1440]) {
    test(`pressing the heading or example of a row opens its choices at ${width} px, and Tab stops once for each row`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 844});
      const {changes} = await openColumns(page);
      const options = page.getByRole('menuitemradio').or(page.locator('[data-option]'));
      await changes.row('Valuta').getByText('Valuta', {exact: true}).click();
      await expect(options.first()).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(options).toHaveCount(0);
      await expect(changes.choice('Valuta')).toBeFocused();
      await changes.row('Valuta').getByText('02.03.2026').click();
      await expect(options.first()).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(options).toHaveCount(0);
      await page.keyboard.press('Tab');
      await expect(changes.choice('Auftraggeber/Empfänger')).toBeFocused();
    });
  }

  test('long headings, examples and choices fit from 320 px, also at large text', async ({
    page,
  }) => {
    const long = 'Example Household Shared Everyday Account Payment Reference 2026';
    const unbroken = long.split(' ').join('');
    const headers: Record<number, string> = {
      1: long,
      2: unbroken,
      4: long,
      5: long,
      6: long,
      7: long,
    };
    const {dialog, changes} = await openColumns(page, {
      fileColumns: layoutProposal().fileColumns.map(({column}) => ({
        column,
        header: headers[column] ?? null,
        example: (column === 2 ? unbroken : long).slice(0, 60),
        readAs: {},
        isDayCount: false,
      })),
    });
    await changes.choose('Column 3', 'Their account on money out');
    await expectLoaded(dialog);
    const fitsEverywhere = async () => {
      for (const width of [1440, 1000, 999, 390, 320]) {
        await page.setViewportSize({width, height: 700});
        await animationsSettled(dialog);
        await expectNoHorizontalOverflow(page);
        expect(await changes.list.evaluate((list) => list.scrollWidth - list.clientWidth)).toBe(0);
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
