import type {BankImportLayout} from '@wisp/contracts';

import {dateExample, layoutProposal} from '../../data/bank-import-layout-proposal.data';
import {API_URL, addDataPage, expect, statementImport, test} from '../../fixtures';
import {columnCheck} from '../../parts/column-check';
import {errorReply, holdRequests} from '../../utils/api-mocks';
import {TODAY, mockFileImport, proposed, refused} from '../../utils/file-import';
import {animationsSettled, boxOf} from '../../utils/layout';
import {statementFile} from '../../utils/statement-files';

const LAYOUTS: BankImportLayout[] = Array.from({length: 12}, (_, index) => ({
  id: `00000000-0000-4000-8000-0000000007${`0${index}`.slice(-2)}`,
  bankName: `Example Bank ${index + 1}`,
  createdAt: TODAY.toISOString(),
}));

test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

test.beforeEach(async ({page, freshAccount: _account}) => {
  await page.clock.setFixedTime(TODAY);
});

for (const width of [1480, 390])
  test(`at ${width}px, without a bank's steps the files Wisp can read are open, their first three own types arrive without moving anything, and the rest are shown and removed on request`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 682});
    await mockFileImport(page, {mapper: true, layouts: LAYOUTS});
    const release = await holdRequests(page, `${API_URL}/bank-imports/layouts`);
    const {root, heading} = addDataPage(page);
    const fold = root.getByRole('button', {name: 'Which files can Wisp read?'});
    const lastLine = root.getByText(/^If you open the file in Excel/);
    const places = () => Promise.all([heading('Add your file'), fold, lastLine].map(boxOf));
    let before;
    try {
      await page.goto('/add-data?step=file');
      await expect(fold).toHaveAttribute('aria-expanded', 'true');
      await animationsSettled(root);
      before = await places();
    } finally {
      release();
    }
    const yours = root.getByRole('list', {name: 'Added by you'}).getByRole('listitem');
    await expect(yours).toHaveCount(3);
    expect(await places()).toEqual(before);

    const rest = root.getByRole('button', {name: 'Show 9 more'});
    await rest.focus();
    await rest.press('Enter');
    await expect(yours).toHaveCount(12);
    await expect(rest).toHaveCount(0);
    const fourth = root.getByRole('button', {name: 'Remove Example Bank 4'});
    await expect(fourth).toBeFocused();
    await errorReply(page, `${API_URL}/bank-imports/layouts/${LAYOUTS[3].id}`, {
      method: 'DELETE',
      times: 1,
    });
    await fourth.press('Enter');
    await expect(yours.nth(3).getByRole('alert')).toContainText("Couldn't");
    await fourth.press('Enter');
    await expect(yours).toHaveCount(11);
    await expect(root.getByRole('button', {name: 'Remove Example Bank 5'})).toBeFocused();
  });

test('files Wisp can read that were closed stay closed when the step comes back', async ({
  page,
}) => {
  await page.setViewportSize({width: 1480, height: 682});
  await mockFileImport(page, {uploads: [refused({code: 'pdf_not_supported', file: 1})]});
  await page.goto('/add-data?step=file');
  const {root, back} = addDataPage(page);
  const fold = root.getByRole('button', {name: 'Which files can Wisp read?'});
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await statementImport(page).fileInput.setInputFiles([statementFile('statement.pdf', 'PDF')]);
  await root.getByRole('button', {name: 'Tell us your bank'}).click();
  await expect(fold).toHaveCount(0);
  await back.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
});

for (const {width, height, rowsInView} of [
  {width: 1480, height: 682, rowsInView: true},
  {width: 390, height: 844, rowsInView: false},
])
  test(`at ${width}px, checking the columns asks for the currency and the bank before the rows`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height});
    await mockFileImport(page, {
      mapper: true,
      uploads: [refused({code: 'layout_unknown', file: 1})],
      proposals: [
        proposed(
          layoutProposal({
            currencyNeeded: true,
            dateExample: dateExample('03/04/2026', {
              'DD/MM/YYYY': '2026-04-03',
              'MM/DD/YYYY': '2026-03-04',
            }),
            dateCheck: {written: '03/04/2026', date: '2026-04-03'},
            endCheck: 'lastAmount',
            mapping: {...layoutProposal().mapping, dateFormat: 'DD/MM/YYYY'},
          }),
        ),
      ],
    });
    await page.goto('/add-data?step=file');
    const {root} = addDataPage(page);
    await statementImport(page).fileInput.setInputFiles([statementFile('export.csv', 'example')]);
    await root.getByRole('button', {name: 'Work out the columns'}).click();
    const check = columnCheck(page);
    await expect(check.rows).toHaveCount(7);
    await animationsSettled(root);
    const inOrder = [check.currency, check.bank, check.howRead, check.rows.first()];
    const tops = (await Promise.all(inOrder.map(boxOf))).map(({y}) => y);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    const question = await boxOf(check.dateQuestion.group);
    expect(question.y).toBeLessThan(tops[3]);
    const firstRow = await boxOf(check.rows.first());
    expect(firstRow.y + firstRow.height <= height).toBe(rowsInView);
  });
