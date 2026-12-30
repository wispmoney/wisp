import type {Locator, Page} from '@playwright/test';

import {OCTOBER_NOW} from '../../data/home-bank-data.data';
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

async function importWithMissingDays(
  page: Page,
  names = ['Daily', 'Shared'],
  sharedFrom = '2026-01-01',
) {
  const late = camt053({
    iban: THIRD_IBAN,
    entries: [entry('2026-01-01', '1.00'), entry('2026-10-08', '-20.00')],
  });
  await importStatements(page.request, [statementFile('late.xml', late)]);
  await nameNewAccounts(page.request, ['Savings']);
  const accounts: string[] = [];
  for (const [i, {iban, firstDay, lastDay}] of [
    {iban: EXAMPLE_IBAN, firstDay: '2026-01-01', lastDay: '2026-10-09'},
    {iban: OTHER_IBAN, firstDay: sharedFrom, lastDay: '2026-10-10'},
  ].entries()) {
    const before = camt053({
      iban,
      opening: '4000.00',
      closing: '3960.00',
      entries: [entry(firstDay, '1.00'), entry(lastDay, '-41.00')],
    });
    const after = camt053({
      iban,
      opening: '936.00',
      closing: '906.50',
      entries: [entry('2026-10-12', '0.50'), entry('2026-10-14', '-30.00')],
    });
    await importStatements(page.request, [
      statementFile(`before-${i}.xml`, before),
      statementFile(`after-${i}.xml`, after),
    ]);
    accounts.push(...(await nameNewAccounts(page.request, [names[i]])));
  }
  return accounts;
}

const listOf = (page: Page) => page.getByRole('dialog', {name: WORDS}).getByRole('listitem');
const LONG_NAMES = ['first', 'second'].map(
  (end) =>
    `Mammoth Community Household Maintenance Membership Women Warehouse Commemoration Management, ${end}`,
);
const cutTexts = (rows: Locator) =>
  rows.locator('span').evaluateAll((texts: HTMLElement[]) =>
    texts
      .filter((text) => {
        const {offsetHeight: height} = text;
        text.style.webkitLineClamp = 'none';
        return text.offsetHeight > height;
      })
      .map((text) => text.textContent),
  );
const DAYS = ['10 – 11 Oct', '11 Oct'];

for (const {width, text, hasTouch} of [
  {width: 320, text: '150%', hasTouch: true},
  {width: 390, text: '100%', hasTouch: true},
  {width: 1440, text: '100%', hasTouch: false},
])
  test.describe(`at ${width}px and ${text} text`, () => {
    test.use({viewport: {width, height: 1000}, hasTouch});

    test('leaving out the late account counts the accounts with missing days in one line that opens their list of whole names, and moves nothing', async ({
      page,
      freshAccount: _account,
    }) => {
      await importWithMissingDays(page, LONG_NAMES);
      await page.clock.setFixedTime(OCTOBER_NOW);
      await setTextSize(page, text);
      await page.goto('/');
      const {chart, delta, heldBack, spending} = home(page);
      const toChart = async () =>
        (await boxOf(chart)).y - (await boxOf(spending.getByRole('heading', {name: 'Spending'}))).y;
      await expect(heldBack).toBeVisible();
      await expectLoaded(page);
      const before = await toChart();
      await heldBack.getByRole('button', {name: 'Leave out Savings'}).click();
      await expect(delta).toHaveText(`Not compared with usual ${WORDS}`);
      expect(await toChart()).toBeCloseTo(before, 0);

      const line = delta.getByRole('button', {name: WORDS});
      await line.click();
      await expect(listOf(page)).toHaveText(LONG_NAMES.map((name, i) => `${name}${DAYS[i]}`));
      expect(await cutTexts(listOf(page))).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(line).toBeFocused();
    });
  });

for (const {report, path} of [
  {report: 'Spending', path: '/trends?'},
  {report: 'Income', path: '/trends?view=income&'},
  {report: 'Left over', path: '/trends?view=left-over&'},
  {report: 'a category', path: '/trends/categories/UNCATEGORIZED?'},
])
  test(`${report} opens the same list of accounts with missing days`, async ({
    page,
    freshAccount: _account,
  }) => {
    const accounts = await importWithMissingDays(page);
    await page.clock.setFixedTime(OCTOBER_NOW);
    await page.goto(
      `${path}period=2026-10-01&accounts=${encodeURIComponent(JSON.stringify(accounts))}`,
    );
    const line = page.getByRole('main').getByRole('button', {name: WORDS});
    await line.click();
    await expect(listOf(page)).toHaveText(
      ['Daily', 'Shared'].map((name, i) => `${name}${DAYS[i]}`),
    );
    await page.keyboard.press('Escape');
    await expect(line).toBeFocused();
  });

const openTrends = (view: string) => async (page: Page, accounts: string[]) => {
  await page.goto(
    `/trends?${view}period=2026-10-01&accounts=${encodeURIComponent(JSON.stringify(accounts))}`,
  );
};

for (const {report, open} of [
  {
    report: 'Home',
    open: async (page: Page) => {
      await page.goto('/');
      await home(page).heldBack.getByRole('button', {name: 'Leave out Savings'}).click();
      await expect(home(page).delta).toContainText(WORDS);
    },
  },
  {report: 'Spending', open: openTrends('')},
  {report: 'Income', open: openTrends('view=income&')},
])
  test(`on ${report} at 320px and 150% text, a day without data names its one account or counts more and opens their names, and moves nothing`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 320, height: 1000});
    const accounts = await importWithMissingDays(page, LONG_NAMES);
    await page.clock.setFixedTime(OCTOBER_NOW);
    await setTextSize(page, '150%');
    await open(page, accounts);
    const chart = page.getByRole('main').getByRole('slider');
    await chart.press('Home');
    for (let day = 1; day < 9; day++) await chart.press('ArrowRight');
    await expect(chart).toHaveAttribute('aria-valuetext', /^9 October/);
    await expectLoaded(page);
    const {y} = await boxOf(chart);
    await chart.press('ArrowRight');
    await expect(
      page.getByText(`${LONG_NAMES[0]} has no data for 10 – 11 Oct`).filter({visible: true}),
    ).toBeVisible();
    expect((await boxOf(chart)).y).toBeCloseTo(y, 0);
    await chart.press('ArrowRight');
    const words = '2 accounts have no data for 11 Oct';
    const line = page.getByRole('button', {name: words});
    await expect(line).toBeVisible();
    expect((await boxOf(chart)).y).toBeCloseTo(y, 0);
    await line.click();
    const list = page.getByRole('dialog', {name: words});
    await expect(list.getByRole('listitem')).toHaveText(LONG_NAMES);
  });

for (const {width, text} of [
  {width: 390, text: '150%'},
  {width: 1480, text: '100%'},
])
  test(`at ${width}px and ${text} text, accounts that started later and accounts without some days share one line, which lists both apart`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width, height: 1000});
    const accounts = await importWithMissingDays(page, LONG_NAMES, '2026-10-03');
    await page.clock.setFixedTime(OCTOBER_NOW);
    await setTextSize(page, text);
    const chosen = (ids: string[]) =>
      `interval=month&period=2026-10-01&accounts=${encodeURIComponent(JSON.stringify(ids))}`;
    const line = page
      .getByRole('main')
      .getByRole('button', {name: /start later or have days missing$/});
    const list = page.getByRole('dialog', {name: /start later or have days missing$/});
    for (const path of [
      '/trends?',
      '/trends?view=income&',
      '/trends?view=left-over&',
      '/trends/categories/UNCATEGORIZED?',
    ]) {
      await page.goto(`${path}${chosen(accounts)}`);
      await expect(line).toHaveText('2 accounts start later or have days missing');
      await expect(page.getByRole('button', {name: /count from|some days/})).toHaveCount(0);
      await line.click();
      await expect(list.getByRole('heading', {level: 3})).toHaveText([
        'Data starts later',
        'No data for some days',
      ]);
      await expect(list.getByRole('listitem')).toHaveText([
        `${LONG_NAMES[1]}From 3 Oct`,
        `${LONG_NAMES[0]}${DAYS[0]}`,
        `${LONG_NAMES[1]}${DAYS[1]}`,
      ]);
      expect(await cutTexts(list.getByRole('listitem'))).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(line).toBeFocused();
      await page.goto(`${path}${chosen([accounts[1]])}`);
      await expect(
        page.getByText(`${LONG_NAMES[1]} has no data for 11 Oct`).filter({visible: true}),
      ).toBeVisible();
      await expect(line).toHaveCount(0);
    }
  });
