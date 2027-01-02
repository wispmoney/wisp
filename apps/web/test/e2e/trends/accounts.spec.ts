import type {Locator, Page} from '@playwright/test';
import type {Account, TestBankTransactionInput} from '@wisp/contracts';

import {OCTOBER_NOW, lateSavingsHome, paid} from '../../data/home-bank-data.data';
import {TRIP, periodListsBankData, tagged} from '../../data/spending-bank-data.data';
import {expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {
  fulfillJson,
  holdRequests,
  rateLimited,
  stackSetting,
  staggerHome,
} from '../../utils/api-mocks';
import {boxOf, expectLoaded, layoutShifts, setTextSize} from '../../utils/layout';
import {movedPlaces, placedOn, recordPlaces} from '../../utils/placed';
import {
  byCategory,
  categoryRows,
  chosenAddress,
  groupBy,
  listedDates,
  spent,
  spentFigure,
  viewed,
} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const chooser = (page: Page) => page.getByRole('button', {name: /^Filter by account/});
const chipParts = (chip: Locator) => [
  chip.getByRole('button', {name: /, edit account$/}),
  chip.getByRole('button', {name: /^Remove account, /}),
];
const accountsOf = (page: Page) =>
  JSON.parse(new URL(page.url()).searchParams.get('accounts') ?? 'null') as string[] | null;

const chosenIn = (page: Page) =>
  JSON.parse(new URL(page.url()).searchParams.get('bankAccountIds') ?? 'null') as string[] | null;

test.beforeEach(async ({page, bankData}) => {
  await page.clock.setFixedTime(OCTOBER_NOW);
  for (const bank of lateSavingsHome()) await bankData(bank);
});

for (const width of [390, 1440])
  test(`at ${width}px a late account is named and left out, and the links to transactions keep the chosen accounts`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/trends');
    const {amount, chart, delta, label} = spent(page);
    const chosenAccounts = page.getByRole('button', {name: /, edit account$/});
    const leaveOut = page.getByRole('button', {name: 'Leave out Savings'});
    await expect(page.getByRole('main')).toContainText('Savings has no data after 2 Oct');
    await expect(label).toHaveText('Spent so far, to 2 Oct');
    await expect(amount).toHaveText('€965.00');
    await expect(delta).toHaveText('€15.00 more than usual Usual by 2 Oct €950.00');
    await expect(chooser(page)).toHaveAccessibleName('Filter by account');

    const places = async () => [(await boxOf(label)).y, (await boxOf(chart)).y];
    await expectLoaded(page);
    const before = await places();
    await leaveOut.click();
    await expect(amount).toHaveText('€1,109.09');
    await expectLoaded(page);
    expect(layoutShifts(before, await places())).toEqual([]);
    await expect(chosenAccounts).toBeFocused();
    await expect(chooser(page)).toHaveAccessibleName('Filter by account, 1 chosen');
    const [current] = accountsOf(page)!;
    await expect(byCategory(page).getByRole('listitem').first()).toContainText('€950.00');
    await expectAccessible(page);

    const listed = async (open: () => Promise<void>) => {
      expect(await listedDates(page, open)).toEqual(['2026-10-01', '2026-10-14']);
      expect(chosenIn(page)).toEqual([current]);
    };
    await listed(() => amount.click());
    await page.goBack();
    await expect(amount).toBeFocused();
    const missing = page.getByRole('link', {name: "1 transaction isn't in EUR totals"});
    await listed(() => missing.click());
    await expect(page.getByText('Example Travel Shop')).toBeVisible();
    await page.goBack();
    await expect(missing).toBeFocused();

    await page.goBack();
    await expect(leaveOut).toBeFocused();
    await expect(amount).toHaveText('€965.00');

    await page.goto(`/trends?view=balance&${chosenAddress([current])}`);
    const balance = viewed(page, 'balance');
    await balance.chart.press('ArrowLeft');
    await balance.dayLink.click();
    await expect(page).toHaveURL(/\/transactions\?/);
    expect(chosenIn(page)).toEqual([current]);
  });

for (const width of [390, 1480])
  test(`at ${width}px chosen accounts are a filter chip on Trends, in a category and on Home, which opens the chooser and is removed without moving the figures`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    const chip = page.getByRole('group', {name: 'Filters in force'});
    const [edit, remove] = chipParts(chip);
    const layer = page.getByRole('dialog', {name: 'Accounts', exact: true});
    const period = page.getByRole('button', {name: /^Period, /});
    for (const {path, after} of [
      {path: '/trends', after: chooser(page)},
      {path: '/trends/categories/GROCERIES', after: chooser(page)},
      {path: '/', after: period},
    ]) {
      await page.goto(path);
      await page.getByRole('button', {name: 'Leave out Savings'}).click();
      await expect(chip).toHaveText('Current account');
      await edit.click();
      await layer.getByRole('button', {name: /^Current account/}).click();
      await layer.getByRole('button', {name: /^Savings/}).click();
      await layer.getByRole('button', {name: 'Show 1 account'}).click();
      await expect(chip).toHaveText('Savings');
      await expect(edit).toBeFocused();
      await remove.click();
      await expect(chip).toHaveCount(0);
      await expect(after).toBeFocused();
      expect(accountsOf(page)).toBeNull();
      await page.goBack();
      await expect(chip).toHaveText('Savings');
      await expect(edit).toBeFocused();
    }
  });

test('the account chooser says how far an account runs only once that is known, and nothing when it failed to load', async ({
  page,
  bankData,
}) => {
  await bankData({
    statementFiles: true,
    accounts: [{alias: 'Example Card', transactionsFetchedThrough: '2026-10-01', balance: '10.00'}],
  });
  await bankData({
    bankName: 'Example Synced Bank',
    syncedAt: '2026-10-10T11:00:00.000Z',
    accounts: [{alias: 'Example Checking', balance: '10.00'}],
  });
  await stackSetting(page, '**/accounts/me', async (route) => {
    const response = await route.fetch();
    const account = (await response.json()) as Account;
    await fulfillJson<Account>(route, {...account, bankSyncEnabled: false}, response);
  });
  let failing = true;
  await rateLimited(page, '**/bank-connections/coverage?**', {when: () => failing});
  const release = await holdRequests(page, '**/bank-connections/coverage?**');
  try {
    await page.goto('/trends');
    await chooser(page).click();
    const choices = page.getByRole('dialog', {name: 'Accounts'});
    const card = choices.getByRole('button', {name: /Example Card/});
    const synced = choices.getByRole('button', {name: /^Example Checking/});
    await expect(card).toBeVisible();
    await expect(card).not.toContainText('Imported');
    release();
    await expect(card).toContainText('Imported');
    await expect(synced).toContainText('Example Synced Bank');
    await expect(choices).not.toContainText(/Up to|No transactions yet/i);

    failing = false;
    await page.reload();
    await chooser(page).click();
    await expect(card).toContainText('Imported · up to 1 Oct');
    await expect(synced).toContainText('Example Synced Bank · Up to 10 Oct');
  } finally {
    release();
  }
});

test('the account chooser counts only the ticked accounts', async ({page}) => {
  await page.goto('/trends?period=2026-09-01');
  await expect(spent(page).amount).toHaveText('€1,180.70');
  await chooser(page).click();
  const choices = page.getByRole('dialog', {name: 'Accounts'});
  await choices.getByRole('button', {name: /^Current account/}).click();
  await choices.getByRole('button', {name: 'Show 1 account'}).click();
  await expect(spentFigure(page)).toContainText('€0.00');
  await expect(page.getByRole('main')).toContainText('No spending in this period');
  expect(accountsOf(page)).toHaveLength(1);
});

const STAGGER: [string, number][] = [
  ['**/bank-transactions/period-spending?**', 300],
  ['**/merchants/ranking?**', 400],
  ['**/bank-connections', 500],
  ['**/bank-connections/coverage?**', 600],
  ['**/bank-transactions/spending-pace?**', 900],
];

const PERIOD_SPENDING = '**/bank-transactions/period-spending?**';
const TOTAL = '**/bank-transactions/spending-pace?**';
const TAG_SPENDING = '**/tags/spending?**';

for (const {width, by, text, last, late, after} of [
  {width: 390, by: 'category', text: '100%', last: 'the total', late: TOTAL, after: 900},
  {width: 390, by: 'merchant', text: '150%', last: 'the total', late: TOTAL, after: 900},
  {width: 1440, by: 'category', text: '100%', last: 'the total', late: TOTAL, after: 900},
  {
    width: 320,
    by: 'category',
    text: '150%',
    last: 'the categories',
    late: PERIOD_SPENDING,
    after: 1400,
  },
  {width: 390, by: 'tag', text: '100%', last: 'the tags', late: '**/tags', after: 1400},
  {width: 320, by: 'tag', text: '100%', last: 'their spending', late: TAG_SPENDING, after: 1400},
])
  test(`at ${width}px and ${text} text nothing readable by ${by} moves on a first visit or the next one, with ${last} answering last`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await bankData(periodListsBankData());
    await setTextSize(page, text);
    await page.setViewportSize({width, height: 900});
    await page.clock.install({time: OCTOBER_NOW});
    await recordPlaces(page);
    (
      await staggerHome(page, [...STAGGER.filter(([read]) => read !== late), [late, after]])
    ).release();
    const url = `/trends?period=2026-03-01&by=${by}`;
    const visit = async () => {
      await page.goto(url);
      await expect(spent(page).delta).toContainText(/counts? from/);
      await expectLoaded(page);
      const [tabs, total] = await Promise.all([
        boxOf(page.getByRole('main').getByRole('tablist').first()),
        boxOf(spent(page).label),
      ]);
      expect(total.y - tabs.y - tabs.height, 'no room for a note of today').toBeLessThan(40);
      return movedPlaces(page);
    };
    expect(await visit(), 'first visit').toEqual([]);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
      .toContain('"coverage"');
    expect(await visit(), 'next visit').toEqual([]);
  });

const newcomer = (...transactions: TestBankTransactionInput[]) => ({
  accounts: [{transactionsFetchedThrough: '2026-10-14', transactions}],
});
const kiosk = paid('2026-10-01', '-5.00', 'Example Kiosk', 'EATING_OUT');
const tabsOn = async (page: Page) =>
  (await placedOn(page)).filter(({what}) => /: button (Category|Merchant|Tag)$/.test(what));

for (const width of [390, 1440]) {
  test(`at ${width}px a first visit shows no word beside the total before the note on a late account`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.clock.install({time: OCTOBER_NOW});
    await recordPlaces(page);
    (await staggerHome(page, STAGGER)).release();
    await page.goto('/trends');
    await expect(spentFigure(page)).toContainText('Savings has no data after 2 Oct');
    await expectLoaded(page);
    const besideTotal = (await placedOn(page)).filter(({what}) =>
      what.startsWith('Spent in October 2026: '),
    );
    const note = besideTotal.find(({what}) => what.includes('no data after'))!;
    expect(besideTotal.filter(({frame}) => frame < note.frame)).toEqual([]);
    expect(await movedPlaces(page)).toEqual([]);
  });

  test(`at ${width}px a first visit shows the tabs together once the tags are known`, async ({
    page,
    bankData,
  }) => {
    await bankData(newcomer(tagged(kiosk, TRIP)));
    await page.setViewportSize({width, height: 900});
    await page.clock.install({time: OCTOBER_NOW});
    await recordPlaces(page);
    (await staggerHome(page, [...STAGGER, ['**/tags', 1100]])).release();
    await page.goto('/trends');
    await expect(groupBy(page, 'Tag')).toBeVisible();
    await expectLoaded(page);
    const tabs = await tabsOn(page);
    expect(tabs.map(({places}) => places.length)).toEqual([1, 1, 1]);
    expect(new Set(tabs.map(({frame}) => frame)).size).toBe(1);
  });
}

for (const width of [390, 1000, 1440])
  test(`at ${width}px an address by tag of an owner without tags shows no tab or heading until that is known, and the categories from the start on the next visit`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.clock.install({time: OCTOBER_NOW});
    await recordPlaces(page);
    const {state, release} = await staggerHome(page, [...STAGGER, ['**/tags', 1300]]);
    const visit = async () => {
      await page.goto('/trends?by=tag');
      await expect(categoryRows(page).first()).toBeVisible();
      await expect.poll(() => state.pending).toBe(0);
      await expectLoaded(page);
      await expect(groupBy(page, 'Tag')).toHaveCount(0);
      const placed = await placedOn(page);
      expect(placed.filter(({what}) => /h2 By (merchant|tag)$|button Tag$/.test(what))).toEqual([]);
      expect((await tabsOn(page)).map(({places}) => places.length)).toEqual([1, 1]);
    };
    try {
      release();
      await visit();
      await page.goto('/trends?by=tag');
      await expect(groupBy(page, 'Category')).toBeVisible();
      expect(state.pending, 'the tags have not answered').toBeGreaterThan(0);
      await visit();
    } finally {
      release();
    }
  });

test('while the tags do not answer, an address by tag shows its tabs after two seconds', async ({
  page,
}) => {
  await page.clock.install({time: OCTOBER_NOW});
  const release = await holdRequests(page, '**/tags');
  try {
    await page.goto('/trends?by=tag');
    await expect(spent(page).amount).toBeVisible();
    await expect(page.getByRole('tablist', {name: 'Group by'})).toHaveCount(0);
    await page.clock.fastForward(2000);
    await expect(groupBy(page, 'Tag')).toHaveAttribute('aria-selected', 'true');
  } finally {
    release();
  }
});
