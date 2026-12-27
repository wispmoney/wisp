import type {Page} from '@playwright/test';

import {layoutProposal} from '../../data/bank-import-layout-proposal.data';
import {API_URL, addDataPage, expect, test} from '../../fixtures';
import {columnCheck} from '../../parts/column-check';
import {holdRequests} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {
  TODAY,
  created,
  importSummary,
  mockFileImport,
  openImport,
  proposed,
  refused,
  reopenImport,
  sentForm,
  statement,
} from '../../utils/file-import';

async function openColumns(page: Page) {
  await page.goto('/accounts');
  const dialog = await openImport(page);
  const input = dialog.getByTestId('bank-import-file-input');
  await input.setInputFiles([statement('export.csv')]);
  await dialog.getByRole('button', {name: 'Work out the columns'}).click();
  return {dialog, input, check: columnCheck(page)};
}

test.describe('a column check left waiting, against a mocked column mapper', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  test.beforeEach(async ({page, freshAccount: _account}) => {
    await page.clock.setFixedTime(TODAY);
  });

  test('the typed bank name survives leaving, and is what is saved', async ({page}) => {
    const api = await mockFileImport(page, {
      mapper: true,
      uploads: [
        refused({code: 'layout_unknown', file: 1}),
        created(importSummary({filesCount: 1})),
      ],
      proposals: [proposed(layoutProposal({bankName: 'Example Regional Bank'}))],
    });
    const {check} = await openColumns(page);
    await check.bankName.fill('Example Savings Bank');
    await addDataPage(page).leave();
    await reopenImport(page);

    await expect(check.bank).toHaveText('Other');
    await expect(check.bankName).toHaveValue('Example Savings Bank');
    await check.confirm.click();
    await expect
      .poll(() => api.confirms)
      .toEqual([{bankName: 'Example Savings Bank', version: 'proposed'}]);
  });

  test('the chosen currency survives leaving, and is what is saved', async ({page}) => {
    const api = await mockFileImport(page, {
      mapper: true,
      uploads: [
        refused({code: 'layout_unknown', file: 1}),
        created(importSummary({filesCount: 1})),
      ],
      proposals: [proposed(layoutProposal({currencyNeeded: true}))],
    });
    const {check} = await openColumns(page);
    await (await check.openCurrencies()).option('GBP · British Pound').click();
    await addDataPage(page).leave();
    await reopenImport(page);

    await expect(check.currency).toHaveText('GBP · British Pound');
    await check.confirm.click();
    await expect
      .poll(() => api.confirms)
      .toEqual([{bankName: 'Example Bank', currency: 'GBP', version: 'proposed'}]);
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
    const {dialog, input} = await openColumns(page);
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
});
