import type {Page} from '@playwright/test';

import {OCTOBER_NOW, lateSavingsHome, paid} from '../../data/home-bank-data.data';
import {TRIP, periodListsBankData, tagged} from '../../data/spending-bank-data.data';
import {expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {staggerHome} from '../../utils/api-mocks';
import {boxOf, expectLoaded, layoutShifts, setTextSize} from '../../utils/layout';
import {movedPlaces, placedOn, recordPlaces} from '../../utils/placed';
import {
  byCategory,
  chosenAddress,
  groupBy,
  listedDates,
  showTab,
  spent,
  spentFigure,
} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const chooser = (page: Page) => page.getByRole('button', {name: /^Accounts, /});
const accountsOf = (page: Page) =>
  JSON.parse(new URL(page.url()).searchParams.get('accounts') ?? 'null') as string[] | null;

const chosenIn = (page: Page) =>
  JSON.parse(new URL(page.url()).searchParams.get('bankAccountIds') ?? 'null') as string[] | null;

test.beforeEach(async ({page, bankData}) => {
  await page.clock.setFixedTime(OCTOBER_NOW);
  for (const bank of lateSavingsHome()) await bankData(bank);
});

for (const width of [390, 1440])
  test(`at ${width}px a late account is named and left out, and every link keeps the chosen accounts`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/trends');
    const {amount, chart, delta, label} = spent(page);
    const showAll = page.getByRole('link', {name: 'Show all accounts'});
    const leaveOut = page.getByRole('button', {name: 'Leave out Savings'});
    await expect(page.getByRole('main')).toContainText('Savings has no data after 2 Oct');
    await expect(label).toHaveText('Spent so far, to 2 Oct');
    await expect(amount).toHaveText('€965.00');
    await expect(delta).toHaveText('€15.00 more than usual Usual €950.00');
    await expect(chooser(page)).toHaveAccessibleName('Accounts, all');

    const places = async () => [(await boxOf(label)).y, (await boxOf(chart)).y];
    const before = await places();
    await leaveOut.click();
    await expect(amount).toHaveText('€1,109.09');
    expect(layoutShifts(before, await places())).toEqual([]);
    await expect(showAll).toBeFocused();
    await expect(chooser(page)).toHaveAccessibleName('Accounts, 1 chosen');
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
    await listed(() =>
      byCategory(page)
        .getByRole('link', {name: /^Groceries/})
        .click(),
    );
    await page.goBack();
    const missing = page.getByRole('link', {name: '1 transaction not counted yet'});
    await listed(() => missing.click());
    await expect(page.getByText('Example Travel Shop')).toBeVisible();
    await page.goBack();
    await expect(missing).toBeFocused();
    const every = page.getByRole('link', {name: /^Every transaction in October/});
    expect(await listedDates(page, () => every.click())).toEqual(['2026-10-01', '2026-10-31']);
    expect(chosenIn(page)).toEqual([current]);
    await page.goBack();
    await expect(every).toBeFocused();

    await page.goBack();
    await expect(leaveOut).toBeFocused();
    await expect(amount).toHaveText('€965.00');
  });

test('the account chooser counts only the ticked accounts', async ({page}) => {
  await page.goto('/trends?period=2026-09-01');
  await expect(spent(page).amount).toHaveText('€1,180.70');
  await chooser(page).click();
  const choices = page.getByRole('dialog', {name: 'Accounts'});
  await choices.getByRole('button', {name: /^Current account/}).click();
  await choices.getByRole('button', {name: 'Show 1 account'}).click();
  await expect(spentFigure(page)).toContainText('€0.00');
  await expect(page.getByRole('main')).toContainText('No spending in this period.');
  expect(accountsOf(page)).toHaveLength(1);
});

test('Cash flow says it knows all accounts only, and offers the month for all of them', async ({
  page,
}) => {
  await page.goto('/trends');
  await page.getByRole('button', {name: 'Leave out Savings'}).click();
  await expect(chooser(page)).toHaveAccessibleName('Accounts, 1 chosen');
  await page.goto(`/trends?period=2026-09-01&${chosenAddress(accountsOf(page)!)}`);
  await showTab(page, 'Cash flow').click();
  const unknown = page.getByRole('region', {name: 'No cash flow for this choice yet'});
  await expect(unknown).toContainText(
    'Cash flow shows whole calendar months and years, for all accounts.',
  );
  await unknown.getByRole('link', {name: 'Show September 2026 for all accounts'}).click();
  await expect(page.getByRole('region', {name: 'Left over in September 2026'})).toContainText('€');
  await expect(chooser(page)).toHaveAccessibleName('Accounts, all');
  await page.goBack();
  await expect(unknown).toBeVisible();
});

const STAGGER: [string, number][] = [
  ['**/recurring-series/changes?**', 100],
  ['**/bank-transactions/one-off-purchases?**', 200],
  ['**/bank-transactions/period-spending?**', 300],
  ['**/merchants/ranking?**', 400],
  ['**/bank-connections', 500],
  ['**/bank-connections/coverage?**', 600],
  ['**/bank-transactions/spending-pace?**', 900],
];

for (const {width, by, text} of [
  {width: 390, by: 'category', text: '100%'},
  {width: 390, by: 'merchant', text: '150%'},
  {width: 1440, by: 'category', text: '100%'},
])
  test(`at ${width}px and ${text} text nothing readable by ${by} moves on a first visit or the next one, with the total answering last`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await bankData(periodListsBankData());
    await setTextSize(page, text);
    await page.setViewportSize({width, height: 900});
    await page.clock.install({time: OCTOBER_NOW});
    await recordPlaces(page);
    (await staggerHome(page, STAGGER)).release();
    const url = `/trends?period=2026-03-01&by=${by}`;
    const visit = async () => {
      await page.goto(url);
      await expect(spent(page).delta).toContainText('counts from');
      await expect(
        page.getByRole('region', {name: 'Recurring changes'}).getByRole('listitem'),
      ).toHaveCount(3);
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

for (const width of [390, 1440])
  test(`at ${width}px a first visit shows no word beside the total before the note on a late account, and no tab before it is known whether there are tags`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(20_000);
    await bankData({
      accounts: [
        {
          transactionsFetchedThrough: '2026-10-14',
          transactions: [tagged(paid('2026-10-01', '-5.00', 'Example Kiosk', 'EATING_OUT'), TRIP)],
        },
      ],
    });
    await page.setViewportSize({width, height: 900});
    await page.clock.install({time: OCTOBER_NOW});
    await recordPlaces(page);
    (await staggerHome(page, [...STAGGER, ['**/tags', 1100]])).release();
    await page.goto('/trends');
    await expect(groupBy(page, 'Tag')).toBeVisible();
    await expect(spentFigure(page)).toContainText('Savings has no data after 2 Oct');
    await expectLoaded(page);
    const placed = await placedOn(page);
    const besideTotal = placed.filter(({what}) => what.startsWith('Spent in October 2026: '));
    const note = besideTotal.find(({what}) => what.includes('no data after'))!;
    expect(besideTotal.filter(({frame}) => frame < note.frame)).toEqual([]);
    const tabs = placed.filter(({what}) => /: button (Category|Merchant|Tag)$/.test(what));
    expect(tabs.map(({places}) => places.length)).toEqual([1, 1, 1]);
    expect(new Set(tabs.map(({frame}) => frame)).size).toBe(1);
    expect(await movedPlaces(page)).toEqual([]);
  });
