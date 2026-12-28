import type {Page} from '@playwright/test';

import {OCTOBER_NOW, lateSavingsHome} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {boxOf, expectLoaded, setTextSize} from '../../utils/layout';
import {
  EXAMPLE_IBAN,
  OTHER_IBAN,
  THIRD_IBAN,
  camt053,
  importStatements,
  nameNewAccounts,
  statementFile,
} from '../../utils/statement-files';

test.use({timezoneId: 'Europe/Amsterdam'});

const WORDS = '2 accounts have no data for some days';
const entry = (day: string, amount: string) => ({day, amount, info: 'Example Market'});

async function importWithMissingDays(page: Page) {
  const late = camt053({
    iban: THIRD_IBAN,
    entries: [entry('2026-09-01', '1.00'), entry('2026-10-08', '-20.00')],
  });
  await importStatements(page.request, [statementFile('late.xml', late)]);
  await nameNewAccounts(page.request, ['Savings']);
  await importStatements(
    page.request,
    [EXAMPLE_IBAN, OTHER_IBAN].flatMap((iban, account) => [
      statementFile(
        `before-${account}.xml`,
        camt053({
          iban,
          opening: '4000.00',
          closing: '3960.00',
          entries: [entry('2026-09-01', '1.00'), entry('2026-10-09', '-41.00')],
        }),
      ),
      statementFile(
        `after-${account}.xml`,
        camt053({
          iban,
          opening: '936.00',
          closing: '906.50',
          entries: [entry('2026-10-12', '0.50'), entry('2026-10-14', '-30.00')],
        }),
      ),
    ]),
  );
  await nameNewAccounts(page.request, ['Daily', 'Shared']);
}

for (const {width, text, hasTouch} of [
  {width: 320, text: '150%', hasTouch: true},
  {width: 390, text: '100%', hasTouch: true},
  {width: 1440, text: '100%', hasTouch: false},
])
  test.describe(`at ${width}px and ${text} text`, () => {
    test.use({viewport: {width, height: 1000}, hasTouch});

    test('leaving out the late account counts the accounts with missing days in one line, moves nothing, and the line opens the same list on every report', async ({
      page,
      freshAccount: _account,
    }) => {
      test.setTimeout(30_000);
      await importWithMissingDays(page);
      await page.clock.setFixedTime(OCTOBER_NOW);
      await page.goto('/');
      await setTextSize(page, text);
      const {chart, delta, heldBack, spending} = home(page);
      const toChart = async () =>
        (await boxOf(chart)).y - (await boxOf(spending.getByRole('heading', {name: 'Spending'}))).y;
      await expect(heldBack).toBeVisible();
      await expectLoaded(page);
      const before = await toChart();
      await heldBack.getByRole('button', {name: 'Leave out Savings'}).click();
      await expect(delta).toHaveText(`Not compared with usual. ${WORDS}`);
      expect(await toChart()).toBeCloseTo(before, 0);

      const accounts = new URL(page.url()).searchParams.get('accounts')!;
      const chosen = `period=2026-10-01&accounts=${encodeURIComponent(accounts)}`;
      for (const path of [
        `/?accounts=${encodeURIComponent(accounts)}`,
        `/trends?${chosen}`,
        `/trends?view=income&${chosen}`,
        `/trends?view=left-over&${chosen}`,
        `/trends/categories/UNCATEGORIZED?${chosen}`,
      ]) {
        await page.goto(path);
        await setTextSize(page, text);
        const line = page.getByRole('main').getByRole('button', {name: WORDS});
        await line.click();
        const list = page.getByRole('dialog', {name: WORDS});
        await expect(list.getByRole('listitem'), path).toHaveText([
          'Daily10 – 11 Oct',
          'Shared10 – 11 Oct',
        ]);
        await page.keyboard.press('Escape');
        await expect(line).toBeFocused();
      }
    });
  });

test('beside a wide page, a list of accounts starts where the words of its button start', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  const [current, savings] = lateSavingsHome();
  const old = {transactionsFetchedThrough: '2026-08-31', transactions: []};
  const card = {...savings.accounts[0], ...old, alias: 'Old card'};
  await bankData(current);
  await bankData({...savings, accounts: [...savings.accounts, card]});
  await page.clock.setFixedTime(OCTOBER_NOW);
  await page.goto('/');
  const {noRecentData} = home(page);
  const words = '2 accounts have no recent data';
  const start = (await boxOf(noRecentData.getByText(words))).x;
  await noRecentData.click();
  const list = page.getByRole('dialog', {name: words});
  await expect.poll(async () => (await boxOf(list)).x).toBeCloseTo(start, 0);
});
