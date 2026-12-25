import type {Page} from '@playwright/test';

import {OCTOBER_NOW, lateSavingsHome} from '../../data/home-bank-data.data';
import {expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {boxOf, layoutShifts} from '../../utils/layout';
import {byCategory, listedDates, showTab, spent, spentFigure} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const chooser = (page: Page) => page.getByRole('button', {name: /^Accounts, /});
const accountsOf = (page: Page) =>
  JSON.parse(new URL(page.url()).searchParams.get('accounts') ?? 'null') as string[] | null;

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
      expect(new URL(page.url()).searchParams.get('bankAccountIds')).toBe(
        JSON.stringify([current]),
      );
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

    await page.goBack();
    await expect(leaveOut).toBeFocused();
    await expect(amount).toHaveText('€965.00');
  });

test('the account chooser counts only the ticked accounts, and Cash flow says it knows all accounts only', async ({
  page,
}) => {
  await page.goto('/trends?period=2026-09-01');
  await expect(spent(page).amount).toHaveText('€1,180.70');
  await chooser(page).click();
  const choices = page.getByRole('dialog', {name: 'Accounts'});
  await choices.getByRole('button', {name: /^Current account/}).click();
  await choices.getByRole('button', {name: 'Show 1 account'}).click();
  await expect(spentFigure(page)).toContainText('€0.00');
  await expect(page.getByRole('main')).toContainText('No spending in this period.');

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
