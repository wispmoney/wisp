import type {BankImportDoubtfulRow, BankImportNeverSentRow} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {candidate} from '../../data/bank-import-doubtful-row.data';
import {fileRow} from '../../data/bank-import-file-row.data';
import {API_URL, addDataPage, duplicates, expect, statementImport, test} from '../../fixtures';
import {errorReply, holdRequests, mockBankConnections} from '../../utils/api-mocks';
import {routeMockedBankApp} from '../../utils/bank-connections';
import {
  CHECKING,
  TODAY,
  expectInsideViewport,
  importSummary,
  mockFileImport,
} from '../../utils/file-import';
import {
  animationsSettled,
  boxOf,
  layoutShifts,
  pageScroller,
  scrollSettled,
  setTextSize,
  wheelIntoView,
  wheelPage,
} from '../../utils/layout';

const RESOLVES = `${API_URL}/bank-imports/*/doubtful-rows/*/resolve`;
const FAILED = {statusCode: 500, message: 'Internal server error'};

const question = (index: number, matches: number): BankImportDoubtfulRow => ({
  id: `00000000-0000-4000-8000-0000000006${String(index).padStart(2, '0')}`,
  bankAccountId: CHECKING.id,
  row: fileRow({
    date: '2026-10-01',
    amount: '-3.10',
    description: `Example Household Shop and Garden ${index}`,
  }),
  candidates: Array.from({length: matches}, (_, at) =>
    candidate({
      id: `00000000-0000-4000-8000-0000000${index}9${String(at).padStart(3, '0')}`,
      date: '2026-10-03',
      amount: '-3.10',
      description: `Example Match ${at + 1}`,
    }),
  ),
  importedTransactionId: null,
});

test.describe('what stays in place after an import, against a mocked API', () => {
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

  for (const width of [390, 1440])
    test(`at ${width}px, browser Back to a question with several matches shows the one chosen, and choosing it again keeps the answer`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 800});
      const summary = importSummary({rowsDoubtful: 2});
      await mockFileImport(page, {
        imports: [summary],
        doubtfulRows: [question(1, 2), question(2, 2)],
      });
      await page.goto(`/add-data?step=duplicates&import=${summary.id}`);
      const review = duplicates(page);
      await review.match('Example Match 2').click();
      await review.same.click();
      await expect(review.place).toHaveText('2 of 2');
      await expect(review.same).toBeDisabled();
      await review.match('Example Match 1').click();
      await review.same.click();
      await expect(review.save).toBeVisible();

      await page.goBack();
      await expect(review.place).toHaveText('2 of 2');
      await expect(review.match('Example Match 1')).toBeChecked();
      await page.goBack();
      await expect(review.place).toHaveText('1 of 2');
      await expect(review.match('Example Match 2')).toBeChecked();
      await review.same.click();
      await expect(review.answers).toHaveText([/Already in Wisp$/, /Already in Wisp$/]);
    });

  test('on a computer the answer buttons stand still between a question with one match and one with two', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    const summary = importSummary({rowsDoubtful: 2});
    await mockFileImport(page, {
      imports: [summary],
      doubtfulRows: [question(1, 1), question(2, 2)],
    });
    await page.goto(`/add-data?step=duplicates&import=${summary.id}`);
    const review = duplicates(page);
    await expect(review.onlyMatch).toBeVisible();
    await animationsSettled(addDataPage(page).root);
    const before = await boxOf(review.separate);
    await review.separate.click();
    await expect(review.place).toHaveText('2 of 2');
    await expect(review.matches).toHaveCount(2);
    await animationsSettled(addDataPage(page).root);
    expect(layoutShifts(before, await boxOf(review.separate))).toEqual([]);
  });

  test('a missing row keeps its height and the place of its amount once it is added', async ({
    page,
  }) => {
    const summary = importSummary({rowsDoubtful: 0, rowsNotInBank: 2});
    const missing = (index: number): BankImportNeverSentRow => ({
      id: `00000000-0000-4000-8000-00000000095${index}`,
      kind: 'not_in_bank',
      bankAccountId: CHECKING.id,
      row: {
        ...fileRow({date: `2026-06-0${index}`, amount: '-0.50', description: 'Round-up'}),
        counterpartyName: 'Example Pocket',
      },
    });
    await mockFileImport(page, {imports: [summary], neverSentRows: [missing(1), missing(2)]});
    await page.goto(`/add-data?step=summary&import=${summary.id}`);
    await page.getByRole('button', {name: '2 rows not added'}).click();
    const group = statementImport(page).neverSent('Rows not added').groups.first();
    const rows = group.getByRole('listitem');
    const places = async () => ({
      group: await boxOf(group),
      rows: await Promise.all([boxOf(rows.nth(0)), boxOf(rows.nth(1))]),
      amount: await boxOf(rows.nth(0).getByText(/0\.50$/)),
    });
    const before = await places();
    await group.getByRole('button', {name: 'Add 2 from Example Pocket'}).click();
    await expect(rows.getByRole('status')).toHaveText(['Added', 'Added']);
    expect(layoutShifts(before, await places())).toEqual([]);
  });

  for (const width of [320, 390])
    test(`at ${width}px with 150% text, missing rows stay in place when adding a row or a group fails`, async ({
      page,
    }) => {
      const missing = (index: number, counterpartyName: string, description: string) => ({
        id: `00000000-0000-4000-8000-00000000095${index}`,
        kind: 'not_in_bank' as const,
        bankAccountId: CHECKING.id,
        row: {
          ...fileRow({date: `2026-06-0${index}`, amount: '-0.50', description}),
          counterpartyName,
        },
      });
      const summary = importSummary({rowsDoubtful: 0, rowsNotInBank: 4});
      await mockFileImport(page, {
        imports: [summary],
        neverSentRows: [
          missing(1, 'Example Pocket', 'Round-up'),
          missing(2, 'Example Pocket', 'Round-up'),
          missing(3, 'Example Pocket', 'Example Pocket'),
          missing(4, 'Example Fee', 'Example Fee'),
        ],
      });
      await errorReply(page, `${API_URL}/bank-imports/*/never-sent-rows/add`, {body: FAILED});
      await page.setViewportSize({width, height: 800});
      await setTextSize(page, '150%');
      await page.goto(`/add-data?step=summary&import=${summary.id}`);
      await page.getByRole('button', {name: '4 rows not added'}).click();
      const {rows: list} = statementImport(page).neverSent('Rows not added');
      const items = list.getByRole('listitem');
      const places = async () => {
        const boxes = await Promise.all([0, 1, 2, 3, 4, 5].map((at) => boxOf(items.nth(at))));
        return boxes.map(({y, height}) => ({y: y - boxes[0].y, height}));
      };
      await expect(items).toHaveCount(6);
      const before = await places();
      for (const [button, says] of [
        [items.nth(0).getByRole('button', {name: /^Add 3 /}), "Couldn't add 3 transactions"],
        [items.nth(1).getByRole('button'), "Couldn't add the transaction"],
        [items.nth(5).getByRole('button'), "Couldn't add the transaction"],
      ] as const) {
        await button.click();
        await expect(list.getByRole('alert').filter({hasText: says})).toBeVisible();
        expect(layoutShifts(before, await places())).toEqual([]);
      }
    });

  test('an answer keeps its height at 320px with 150% text when its match is gone', async ({
    page,
  }) => {
    const summary = importSummary({rowsDoubtful: 1});
    const asked = question(1, 1);
    asked.row.description = 'Example Grocer';
    await mockFileImport(page, {imports: [summary], doubtfulRows: [asked]});
    await errorReply(page, RESOLVES, {
      status: 400,
      body: {statusCode: 400, code: 'not_a_candidate', message: 'Synthetic refusal'},
    });
    await page.setViewportSize({width: 320, height: 800});
    await setTextSize(page, '150%');
    await page.goto(`/add-data?step=duplicates&import=${summary.id}`);
    const review = duplicates(page);
    await review.same.click();
    await expect(review.answers).toHaveText([/Already in Wisp$/]);
    const {height} = await boxOf(review.answers.first());
    await errorReply(page, `${API_URL}/bank-imports/*/doubtful-rows`, {body: FAILED});
    await review.save.click();
    await expect(review.answers).toHaveText([/Not answered$/]);
    expect((await boxOf(review.answers.first())).height).toBeCloseTo(height, 0);
  });

  for (const width of [320, 390])
    test(`at ${width}px, an answer keeps its height while it is saved and after it failed`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 800});
      const summary = importSummary({rowsDoubtful: 2});
      await mockFileImport(page, {
        imports: [summary],
        doubtfulRows: [question(1, 1), question(2, 1)],
      });
      await errorReply(page, RESOLVES, {body: FAILED});
      const release = await holdRequests(page, RESOLVES);
      await page.goto(`/add-data?step=duplicates&import=${summary.id}`);
      const review = duplicates(page);
      await review.same.click();
      await review.separate.click();
      await expect(review.answers).toHaveText([/Already in Wisp$/, /Added separately$/]);
      const heights = async () => [
        (await boxOf(review.answers.nth(0))).height,
        (await boxOf(review.answers.nth(1))).height,
      ];
      const before = await heights();
      try {
        await review.save.click();
        await expect.poll(() => release.held.length).toBe(1);
        expect(layoutShifts(before, await heights())).toEqual([]);
      } finally {
        release();
      }
      await expect(review.answers).toHaveText([/Not saved$/, /Not saved$/]);
      expect(layoutShifts(before, await heights())).toEqual([]);
    });

  test('on a computer the save button stays with the title beside a long list of answers', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 800});
    const summary = importSummary({rowsDoubtful: 40});
    await mockFileImport(page, {
      imports: [summary],
      doubtfulRows: Array.from({length: 40}, (_, index) => question(index + 1, 0)),
    });
    await page.goto(`/add-data?step=duplicates&import=${summary.id}&question=41`);
    const review = duplicates(page);
    await expect(review.answers).toHaveCount(40);
    const save = page.getByRole('button', {name: 'Save answers'});
    const gap = async () => (await boxOf(save)).y - (await boxOf(review.saving)).y;
    const before = await gap();
    expect(before).toBeGreaterThan((await boxOf(review.saving)).height);
    await wheelPage(review.answers.first(), 5000);
    await scrollSettled(pageScroller(page));
    await expectInsideViewport(page, review.answers.last());
    await expectInsideViewport(page, review.saving);
    await expectInsideViewport(page, save);
    expect(await gap()).toBeCloseTo(before, 0);
  });

  test('a long list of imports in Settings loads more while scrolling', async ({page}) => {
    await mockFileImport(page, {
      imports: Array.from({length: 60}, (_, index) =>
        importSummary({
          id: `00000000-0000-4000-8000-0000000007${String(index).padStart(2, '0')}`,
          rowsDoubtful: 0,
        }),
      ),
    });
    await page.goto('/settings/data');
    const imports = page
      .getByRole('region', {name: 'Imports'})
      .getByRole('button', {name: /files? ·/});
    await expect(imports).toHaveCount(50);
    await wheelIntoView(page, imports.last());
    await expect(imports).toHaveCount(60);
  });
});
