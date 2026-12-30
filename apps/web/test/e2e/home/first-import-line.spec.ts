import type {Account, BankTransactionReviewCounts} from '@wisp/contracts';

import {
  API_URL,
  addDataPage,
  duplicates,
  expect,
  home,
  statementImport,
  test,
} from '../../fixtures';
import {
  EMPTY_REVIEW_COUNTS,
  aiReply,
  fulfillJson,
  holdRequests,
  stackSetting,
} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {boxOf} from '../../utils/layout';
import {skipClock} from '../../utils/clock';
import {REVIEW_COUNTS, importedLine, isSortedRows, sortedRows} from '../../utils/first-import';
import {EXAMPLE_IBAN, camt053, statementFile} from '../../utils/statement-files';

const STATEMENT = camt053({
  entries: [
    {amount: '-12.50', day: '2017-10-02', info: 'Example Shop'},
    {amount: '2500.00', day: '2026-04-04', info: 'Example Employer'},
    {amount: '-4.20', day: '2026-05-10', info: 'Example Cafe'},
  ],
});

test.describe('What the first import brought', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

  test('a first import that finishes with Home open says how many came in there, and how many are sorted once sorting is done', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 320, height: 800});
    await page.clock.install();
    let counts = EMPTY_REVIEW_COUNTS;
    await aiReply(page, REVIEW_COUNTS, (route) =>
      fulfillJson<BankTransactionReviewCounts>(route, counts),
    );
    const asked = await sortedRows(page, {placed: 3});
    const release = await holdRequests(page, `${API_URL}/bank-imports`, {method: 'POST'});
    await page.goto('/');
    await page.getByRole('main').getByRole('button', {name: 'Add a statement'}).click();
    const addData = addDataPage(page);
    const files = statementImport(page);
    await addData.root.getByRole('option', {name: 'ABN AMRO'}).click();
    let countsAfter: Awaited<ReturnType<typeof holdRequests>> | undefined;
    try {
      await files.fileInput.setInputFiles([statementFile('statement.xml', STATEMENT)]);
      await files.confirm();
      await expect(addData.heading('Building your Home')).toBeVisible();
      await addData.leave();
      await expect(home(page).emptyStateTitle).toBeVisible();
      countsAfter = await holdRequests(page, REVIEW_COUNTS);
    } finally {
      release();
    }
    const line = importedLine(page);
    await expect(line).toHaveText('3 transactions from 104 months');
    await expect.poll(() => countsAfter.held.length).toBeGreaterThan(0);
    await nextFrames(page);
    expect(asked).toEqual([]);

    const waiting = {waiting: 1, waitingUntil: '2030-01-02', waitingLast: '2030-01-02'};
    counts = {...EMPTY_REVIEW_COUNTS, ...waiting, categorizing: 2};
    countsAfter();
    await expect(line).toHaveText('3 transactions from 104 months');
    expect(asked).toEqual([]);

    counts = {...EMPTY_REVIEW_COUNTS, ...waiting, uncategorized: 1};
    const read = page.waitForResponse(REVIEW_COUNTS);
    await skipClock(page, '02:00');
    await (await read).finished();
    await nextFrames(page);
    expect(asked).toEqual([]);

    const firstWords = () =>
      line.evaluate((element) => {
        const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!;
        const range = document.createRange();
        range.setStart(text, 0);
        range.setEnd(text, '3 transactions from 104 months'.length);
        const {x, y, width, height} = range.getBoundingClientRect();
        const whole = element.getBoundingClientRect();
        return {x, y: y - whole.y, width, height, whole: whole.height};
      });
    const before = await firstWords();
    counts = EMPTY_REVIEW_COUNTS;
    await skipClock(page, '02:00');
    await expect(line).toHaveText('3 transactions from 104 months, sorted into categories');
    expect(await firstWords()).toEqual(before);
    await page.setViewportSize({width: 390, height: 844});
    const box = await boxOf(line);
    const words = {top: box.y + box.height - before.whole, bottom: box.y + box.height};
    const above = await boxOf(home(page).phoneBalance);
    const below = await boxOf(home(page).spending);
    expect(words.top - above.y - above.height).toBeGreaterThanOrEqual(16);
    expect(below.y - words.bottom).toBeLessThan(40);
  });

  test('possible duplicates answered in the result count on the first Home, which claims no sorting when nothing was sorted', async ({
    page,
    bankData,
  }) => {
    await bankData({
      bankName: 'Example Bank',
      accounts: [
        {
          name: 'Example Holder',
          iban: EXAMPLE_IBAN,
          cashAccountType: 'CACC',
          transactions: [
            {
              amount: '12.00',
              bookingDate: '2026-10-02',
              description: 'Example Refund',
              entryReference: 'BANK-1',
            },
          ],
        },
      ],
    });
    await stackSetting(
      page,
      `${API_URL}/accounts/me`,
      async (route) => {
        const response = await route.fetch();
        const account = (await response.json()) as Account;
        await fulfillJson<Account>(route, {...account, setupDoneAt: null}, response);
      },
      {method: 'GET'},
    );
    await aiReply(page, REVIEW_COUNTS, (route) =>
      fulfillJson<BankTransactionReviewCounts>(route, EMPTY_REVIEW_COUNTS),
    );
    await page.goto('/add-data?step=file&bank=abn-amro');
    const files = statementImport(page);
    await files.fileInput.setInputFiles([
      statementFile(
        'statement.xml',
        camt053({
          entries: [
            {amount: '12.00', day: '2026-10-02', info: 'Example Refund', reference: 'FILE-1'},
            {amount: '-3.10', day: '2026-10-03', info: 'Example Bakery', reference: 'FILE-2'},
          ],
        }),
      ),
    ]);
    await files.confirm();
    await files.sheet.getByRole('button', {name: /^1 possible duplicate/}).click();
    const review = duplicates(page);
    await review.separate.click();
    await review.save.click();
    await expect(addDataPage(page).heading('Statement imported')).toBeVisible();
    const sorted = page.waitForResponse((response) => isSortedRows(new URL(response.url())));
    await files.done.click();
    const line = importedLine(page);
    await expect(line).toHaveText(/^2 transactions/);
    await (await sorted).finished();
    await nextFrames(page);
    await expect(line).toHaveText('2 transactions');
  });
});
