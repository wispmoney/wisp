import type {BankImportCorrectedLayoutProposal, BankImportLayoutProposal} from '@wisp/contracts';

import {dateExample, layoutProposal} from '../../data/bank-import-layout-proposal.data';
import {API_URL, expect, test} from '../../fixtures';
import {columnCheck} from '../../parts/column-check';
import {fulfillError, fulfillJson, holdRequests} from '../../utils/api-mocks';
import {
  TODAY,
  created,
  importFound,
  importSummary,
  mockFileImport,
  openImport,
  proposed,
  refused,
  sentForm,
  statement,
} from '../../utils/file-import';
import {animationsSettled, boxOf, layoutShifts} from '../../utils/layout';

const CORRECTED = `${API_URL}/bank-imports/layout-proposals/*/correct`;

const TWO_WAYS = {
  dateExample: dateExample('03/04/2026', {'DD/MM/YYYY': '2026-04-03', 'MM/DD/YYYY': '2026-03-04'}),
  dateCheck: {written: '03/04/2026', date: '2026-04-03'},
  mapping: {...layoutProposal().mapping, dateFormat: 'DD/MM/YYYY'},
} satisfies Partial<BankImportLayoutProposal>;

test.describe('a date of a file that reads two ways, against a mocked column mapper', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  test.beforeEach(async ({page, freshAccount: _account}) => {
    await page.clock.setFixedTime(TODAY);
  });

  test('is asked about with the reading chosen, and the other answer reads the rows, the period and the totals again, after a failure said in place too', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    const {preview, mapping} = layoutProposal();
    const [first] = preview.firstRows;
    const api = await mockFileImport(page, {
      mapper: true,
      uploads: [
        refused({code: 'layout_unknown', file: 1}),
        created(importSummary({filesCount: 1})),
      ],
      proposals: [proposed(layoutProposal(TWO_WAYS))],
      corrections: [
        (route) => fulfillError(route, 500),
        (route) =>
          fulfillJson<BankImportCorrectedLayoutProposal>(route, {
            ...layoutProposal(TWO_WAYS),
            version: 'corrected',
            mapping: {...mapping, dateFormat: 'MM/DD/YYYY'},
            preview: {
              ...preview,
              dateFrom: '2026-03-04',
              dateTo: '2026-12-04',
              firstRows: [{...first, date: '2026-03-04'}],
              totals: [{currency: 'EUR', moneyIn: '1.00', moneyOut: '2.00'}],
            },
          }),
      ],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('export.csv')]);
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();
    const check = columnCheck(page);
    const {april, march, group} = check.dateQuestion;
    await expect(group).toHaveAccessibleName('Is 03/04/2026 3 April or 4 March?');
    await expect(page.getByText(/^Is 03/)).toHaveText(/ 3\u00a0April or 4\u00a0March\?$/);
    await expect(april).toBeChecked();
    await expect(dialog.getByRole('button', {name: 'Change columns'})).toBeInViewport({ratio: 1});
    await animationsSettled(dialog);
    const listAt = await boxOf(check.list);

    const release = await holdRequests(page, CORRECTED);
    try {
      await march.click();
      await expect(march).toBeChecked();
      await expect(dialog.getByRole('status').getByText('Reading your file again…')).toBeVisible();
      await expect(check.confirm).toBeHidden();
    } finally {
      release();
    }
    await expect(check.failure).toHaveText("Couldn't read your file again. Try again.");
    await expect(april).toBeChecked();
    expect(layoutShifts(listAt, await boxOf(check.list))).toEqual([]);

    await march.click();
    await expect(dialog.getByText('9 transactions · 4 Mar – 4 Dec', {exact: true})).toBeVisible();
    await expect(march).toBeFocused();
    await expect(march).toBeChecked();
    await expect(check.rows.first()).toContainText('4 Mar');
    await expect(check.totals).toContainText('€1.00');
    expect(sentForm(api.corrections[1]).fields.mapping).toContain('"dateFormat":"MM/DD/YYYY"');
    await check.confirm.click();
    await importFound(dialog);
    expect(api.confirms).toEqual([{bankName: 'Example Bank', version: 'corrected'}]);
  });
});
