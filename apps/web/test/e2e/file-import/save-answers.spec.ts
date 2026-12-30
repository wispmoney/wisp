import type {BankImportDoubtfulRow} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {candidate} from '../../data/bank-import-doubtful-row.data';
import {fileRow} from '../../data/bank-import-file-row.data';
import {API_URL, addDataPage, duplicates, expect, test} from '../../fixtures';
import {errorReply, holdRequests, mockBankConnections} from '../../utils/api-mocks';
import {routeMockedBankApp} from '../../utils/bank-connections';
import {CHECKING, TODAY, importSummary, mockFileImport} from '../../utils/file-import';
import {animationsSettled, boxOf, layoutShifts, wheelIntoView} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';

const payment = {date: '2026-10-01', amount: '-3.10'};

const question = (index: number, matches = 1): BankImportDoubtfulRow => ({
  id: `00000000-0000-4000-8000-0000000006${String(index).padStart(2, '0')}`,
  bankAccountId: CHECKING.id,
  row: fileRow({...payment, description: `Example Payee ${index}`}),
  candidates: Array.from({length: matches}, () =>
    candidate({
      ...payment,
      id: `00000000-0000-4000-8000-0000000009${String(index).padStart(2, '0')}`,
      description: `Example Match ${index}`,
    }),
  ),
  importedTransactionId: null,
});

test.describe('the answers about possible duplicates, against a mocked API', () => {
  test.use({
    storageState: {cookies: [], origins: []},
    serviceWorkers: 'block',
    timezoneId: 'Europe/Amsterdam',
  });

  test.beforeEach(async ({page, baseURL}) => {
    await page.clock.setFixedTime(TODAY);
    await routeMockedBankApp(page, baseURL);
    await mockBankConnections(page, [MOCK_CONNECTION]);
  });

  test('saving says which answer another tab gave first, and asks again about one whose match is gone', async ({
    page,
  }) => {
    const rows = [1, 2, 3, 4].map((index) => question(index));
    const summary = importSummary({rowsDoubtful: 4});
    await mockFileImport(page, {imports: [summary], doubtfulRows: rows});
    const resolve = (index: number) =>
      `${API_URL}/bank-imports/*/doubtful-rows/${rows[index].id}/resolve`;
    await errorReply(page, resolve(1), {
      status: 409,
      body: {statusCode: 409, code: 'row_answered', message: 'You already answered this row.'},
    });
    await errorReply(page, resolve(2), {
      status: 400,
      times: 1,
      body: {statusCode: 400, code: 'not_a_candidate', message: 'Synthetic refusal'},
    });
    const release = await holdRequests(page, resolve(2), {times: 1});
    await page.goto(`/add-data?step=duplicates&import=${summary.id}`);
    const review = duplicates(page);
    await expect(review.question).toHaveAccessibleDescription(/Example Payee 1.*3\.10.*1 Oct/);
    for (let at = 1; at <= 3; at++) {
      await expect(review.place).toHaveText(`${at} of 4`);
      await review.same.click();
    }
    await review.later.click();
    const {root, heading} = addDataPage(page);
    await expect(root.getByText('1 left for later')).toBeVisible();
    try {
      await review.save.click();
      await expect(review.answers).toHaveText([
        /Matched$/,
        /Already answered$/,
        /Already in Wisp$/,
        /Not answered$/,
      ]);
      await expect(root.getByRole('status').filter({hasText: '1 answer saved'})).toBeAttached();
      await errorReply(page, `${API_URL}/bank-imports/*/doubtful-rows`, {
        body: {statusCode: 500, message: 'Synthetic failure'},
      });
    } finally {
      release();
    }
    await expect(review.answers).toHaveText([
      /^Example Payee 2.*Already answered$/,
      /^Example Payee 3.*Match gone$/,
      /^Example Payee 4.*Not answered$/,
    ]);
    await expect(addDataPage(page).alert).toHaveText(
      'The match for Example Payee 3 is gone. Answer it again.',
    );
    const again = root.getByRole('button', {name: 'Answer again'});
    await expect(again).toBeFocused();
    await again.click();
    await expect(review.place).toHaveText('1 of 2');
    await expect(review.inFile).toContainText('Example Payee 3');
    await expect(review.same).toHaveCount(0);
    await review.separate.click();
    await review.later.click();
    await review.save.click();
    await expect(heading('Statements imported')).toBeFocused();
    await expect(page.getByRole('status').filter({hasText: '1 answer saved'})).toBeAttached();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
  });

  test('a payment whose match is gone stays to be answered again after a retry saved the other answer', async ({
    page,
  }) => {
    const rows = [question(1), question(2)];
    const summary = importSummary({rowsDoubtful: 2});
    await mockFileImport(page, {imports: [summary], doubtfulRows: rows});
    const resolve = (index: number) =>
      `${API_URL}/bank-imports/*/doubtful-rows/${rows[index].id}/resolve`;
    await errorReply(page, resolve(0), {
      status: 400,
      times: 1,
      body: {statusCode: 400, code: 'not_a_candidate', message: 'Synthetic refusal'},
    });
    await errorReply(page, resolve(1), {
      times: 1,
      body: {statusCode: 500, message: 'Synthetic failure'},
    });
    await page.goto(`/add-data?step=duplicates&import=${summary.id}`);
    const review = duplicates(page);
    const {root, heading, alert} = addDataPage(page);
    await review.same.click();
    await expect(review.place).toHaveText('2 of 2');
    await review.same.click();
    await expect(review.saving).toBeVisible();
    await errorReply(page, `${API_URL}/bank-imports/*/doubtful-rows`, {
      body: {statusCode: 500, message: 'Synthetic failure'},
    });
    await review.save.click();
    await expect(alert).toHaveText("Couldn't save 2 answers. Try again.");
    await expect(review.answers).toHaveText([/Match gone$/, /Not saved$/]);
    await review.previous.click();
    await expect(review.place).toHaveText('2 of 2');
    await review.later.click();
    await expect(review.answers).toHaveText([/Match gone$/, /Already in Wisp$/]);
    await review.save.click();
    const again = root.getByRole('button', {name: 'Answer again'});
    await expect(again).toBeFocused();
    await expect(review.answers).toHaveText([/^Example Payee 1.*Match gone$/]);
    await expect(alert).toHaveText('The match for Example Payee 1 is gone. Answer it again.');
    await again.click();
    await expect(review.place).toHaveText('1 of 1');
    await review.separate.click();
    await review.save.click();
    await expect(heading('Statements imported')).toBeFocused();
  });

  for (const width of [390, 1480])
    test(`at ${width}px, a long name whose match is gone moves neither its answer nor the buttons`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      const long = question(1);
      long.row.description = 'Example Household Shop '.repeat(9).trim();
      const summary = importSummary({rowsDoubtful: 1});
      await mockFileImport(page, {imports: [summary], doubtfulRows: [long]});
      await errorReply(page, `${API_URL}/bank-imports/*/doubtful-rows/*/resolve`, {
        status: 400,
        body: {statusCode: 400, code: 'not_a_candidate', message: 'Synthetic refusal'},
      });
      await page.goto(`/add-data?step=duplicates&import=${summary.id}`);
      const review = duplicates(page);
      const {root, alert} = addDataPage(page);
      await review.same.click();
      await expect(review.saving).toBeVisible();
      const again = root.getByRole('button', {name: 'Answer again'});
      const places = async () => {
        await animationsSettled(root);
        return Promise.all(
          [review.answers.first(), review.save.or(again), review.later].map(boxOf),
        );
      };
      const before = await places();
      await errorReply(page, `${API_URL}/bank-imports/*/doubtful-rows`, {
        body: {statusCode: 500, message: 'Synthetic failure'},
      });
      await review.save.click();
      await expect(again).toBeFocused();
      await expect(alert).toHaveText(
        /^The match for Example Household Shop .+ is gone\. Answer it again\.$/,
      );
      expect(layoutShifts(before, await places())).toEqual([]);
    });

  test('a last answer another tab gave first is shown before the way back to the import', async ({
    page,
  }) => {
    const rows = [question(1), question(2)];
    const summary = importSummary({rowsDoubtful: 2});
    await mockFileImport(page, {imports: [summary], doubtfulRows: rows});
    await errorReply(page, `${API_URL}/bank-imports/*/doubtful-rows/${rows[1].id}/resolve`, {
      status: 409,
      body: {statusCode: 409, code: 'row_answered', message: 'You already answered this row.'},
    });
    await page.goto(`/add-data?step=duplicates&import=${summary.id}`);
    const review = duplicates(page);
    const {root, heading} = addDataPage(page);
    await review.same.click();
    await expect(review.place).toHaveText('2 of 2');
    await review.same.click();
    await review.save.click();
    const goOn = root.getByRole('button', {name: 'Back to the import'});
    await expect(goOn).toBeFocused();
    await expect(heading('1 answer saved')).toHaveAccessibleDescription(
      '1 had an earlier answer, which stays.',
    );
    await expect(review.answers).toHaveText([/Matched$/, /Already answered$/]);
    await goOn.click();
    await expect(heading('Statements imported')).toBeVisible();
  });

  test('a long list of answers keeps the rows it loaded when one of them is opened and answered', async ({
    page,
  }) => {
    const summary = importSummary({rowsDoubtful: 60});
    await mockFileImport(page, {
      imports: [summary],
      doubtfulRows: Array.from({length: 60}, (_, index) => question(index + 1, 0)),
    });
    await page.goto(`/add-data?step=duplicates&import=${summary.id}&question=61`);
    const review = duplicates(page);
    await expect(review.answers).toHaveCount(50);
    await wheelIntoView(page, review.answers.nth(49));
    await expect(review.answers).toHaveCount(60);
    await review.answers.nth(54).getByRole('button').click();
    await expect(review.place).toHaveText('55 of 60');
    await review.separate.click();
    await expect(review.place).toHaveText('56 of 60');
    await review.later.click();
    await expect(review.answers).toHaveCount(60);
  });

  test("possible duplicates that can't be loaded say so and load on the next try, also when none are left", async ({
    page,
  }) => {
    const summary = importSummary({rowsDoubtful: 1});
    await mockFileImport(page, {imports: [summary], doubtfulRows: []});
    let fails = true;
    await errorReply(page, `${API_URL}/bank-imports/*/doubtful-rows`, {
      status: 404,
      when: () => fails,
      body: {statusCode: 404, message: 'Synthetic failure'},
    });
    await page.goto(`/add-data?step=duplicates&import=${summary.id}`);
    const {root, heading} = addDataPage(page);
    await expect(root.getByText("Couldn't load the possible duplicates")).toBeVisible();
    fails = false;
    await root.getByRole('button', {name: 'Try again'}).click();
    await expect(root.getByText('No possible duplicates left')).toBeVisible();
    await root.getByRole('button', {name: 'Back to the import'}).click();
    await expect(heading('Statements imported')).toBeVisible();
  });
});
