import type {BankImportCorrectedLayoutProposal, ErrorResponse} from '@wisp/contracts';

import {layoutProposal} from '../../data/bank-import-layout-proposal.data';
import {API_URL, addDataPage, expect, test} from '../../fixtures';
import {columnCheck} from '../../parts/column-check';
import {errorReply, fulfillJson, holdRequests} from '../../utils/api-mocks';
import {
  TODAY,
  created,
  importFound,
  importSummary,
  mockFileImport,
  pickAnotherBank,
  proposed,
  refused,
  statement,
} from '../../utils/file-import';
import {countAfterToasts, toasts} from '../../utils/toasts';

const FAILED = {statusCode: 500, message: 'Internal server error'};

test.describe('a first import of a file whose columns were changed, against a mocked column mapper', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  test('goes on through Building your Home to its result, and a failed read or import keeps its page until the next try', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.clock.setFixedTime(TODAY);
    const api = await mockFileImport(page, {
      mapper: true,
      uploads: [
        refused({code: 'layout_unknown', file: 1}),
        created(importSummary({filesCount: 1, rowsDoubtful: 0})),
      ],
      proposals: [proposed(layoutProposal())],
      corrections: [
        (route) => fulfillJson<ErrorResponse>(route, FAILED, 500),
        (route) =>
          fulfillJson<BankImportCorrectedLayoutProposal>(
            route,
            layoutProposal({version: 'corrected'}),
          ),
      ],
    });
    await page.goto('/');
    await page.getByRole('main').getByRole('button', {name: 'Choose your bank'}).click();
    const {root, heading} = addDataPage(page);
    await pickAnotherBank(root);
    await root.getByTestId('bank-import-file-input').setInputFiles([statement('export.csv')]);
    await root.getByRole('button', {name: 'Work out the columns'}).click();
    await root.getByRole('button', {name: 'Change columns'}).click();
    await expect(heading('Change columns')).toBeFocused();

    const show = root.getByRole('button', {name: 'Show transactions'});
    await show.click();
    await expect(
      root.getByRole('alert').filter({hasText: "Couldn't read your file"}),
    ).toBeVisible();
    await expect(heading('Change columns')).toBeVisible();
    await show.click();
    await expect(heading('Check the columns')).toBeFocused();
    await columnCheck(page).confirm.click();

    const uploads = `${API_URL}/bank-imports`;
    await errorReply(page, uploads, {method: 'POST', times: 1, body: FAILED});
    await importFound(root);
    await expect(root.getByRole('button', {name: 'Try again'})).toBeVisible();
    await expect(heading('Check before you import')).toBeVisible();
    const release = await holdRequests(page, uploads, {method: 'POST'});
    try {
      await root.getByRole('button', {name: 'Try again'}).click();
      await expect(heading('Building your Home')).toBeVisible();
    } finally {
      release();
    }
    await expect(heading('Statement imported')).toBeFocused();
    expect(api.confirms).toEqual([{bankName: 'Example Bank', version: 'corrected'}]);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await root.getByRole('button', {name: 'Go to Home'}).click();
    await expect(root).toBeHidden();
  });
});
