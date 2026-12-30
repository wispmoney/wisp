import type {Page} from '@playwright/test';

import {HOME_NOW, standingOutHome} from '../../data/home-bank-data.data';
import {accountsPage, expect, home, merchantPanel, test} from '../../fixtures';
import {transactionDetails} from '../../parts/transaction-details';
import {boxOf, expectLoaded, layoutShifts} from '../../utils/layout';
import {allRecurring, detail, row as seriesRow} from '../../utils/upcoming';

test.use({timezoneId: 'Europe/Amsterdam'});

const latestGym = (page: Page) =>
  home(page)
    .latest.getByRole('link', {name: /Example Gym/})
    .first();

async function openHome(page: Page) {
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');
  await expectLoaded(page.getByRole('main'));
}

for (const {device, viewport, over} of [
  {device: 'phone', viewport: {width: 390, height: 700}, over: '/'},
  {device: 'desktop', viewport: {width: 1440, height: 700}, over: '/transactions'},
])
  test(`on a ${device}, details opened from Home go on to others and Back, survive a reload, and close back to the row on Home`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize(viewport);
    await bankData(standingOutHome());
    await openHome(page);
    const row = latestGym(page);
    await row.focus();
    const before = await boxOf(row);
    await row.press('Enter');

    const details = transactionDetails(page);
    const isOver = () => expect.poll(() => new URL(page.url()).pathname).toBe(over);
    await expect(details.facts).toContainText('3 Nov');
    await expect(details.back).toHaveCount(0);
    await isOver();

    const next = details.aroundRows.filter({hasText: '27 Oct'});
    await next.click();
    await expect(details.facts).toContainText('27 Oct');
    await isOver();
    await details.back.click();
    await expect(details.facts).toContainText('3 Nov');
    await expect(next).toBeFocused();
    await expect(details.back).toHaveCount(0);

    await page.goForward();
    await expect(details.facts).toContainText('27 Oct');
    await details.close.click();
    await expect(page).toHaveURL('/');
    await expect(details.root).toHaveCount(0);
    await expect(row).toBeFocused();
    await expect.poll(async () => layoutShifts(before, await boxOf(row))).toEqual([]);

    await row.press('Enter');
    await next.click();
    await expect(details.facts).toContainText('27 Oct');
    await page.reload();
    await expect(details.facts).toContainText('27 Oct');
    await expect(details.back).toBeVisible();
    await isOver();
    await details.close.click();
    await expect(page).toHaveURL('/');
    await expect(details.root).toHaveCount(0);
    await expect(row).toBeFocused();
    await expect(row).toBeInViewport();
  });

for (const width of [390, 1440])
  test(`at ${width} px, a merchant opened from a payment on Home goes on to another payment, one step at a time, and returns to the first by the row that names it`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width, height: 700});
    await bankData(standingOutHome());
    await openHome(page);
    const row = latestGym(page);
    await row.click();
    const payment = transactionDetails(page);
    const merchant = merchantPanel(page);
    await expect(payment.facts).toContainText('3 Nov');
    await payment.merchant.click();
    await expect(merchant.kind).toBeFocused();
    await merchant.interval('Year').click();
    const other = merchant.rows.filter({hasText: '20 Oct'});
    await other.click();
    await expect(payment.facts).toContainText('20 Oct');
    await payment.back.click();
    await expect(other).toBeFocused();
    await expect(merchant.interval('Year')).toHaveAttribute('aria-selected', 'true');

    await merchant.rows.filter({hasText: 'This one'}).click();
    await expect(payment.facts).toContainText('3 Nov');
    await expect(payment.back).toHaveCount(0);
    await expect(payment.merchant).toBeFocused();
    await payment.merchant.click();
    await expect(merchant.kind).toBeVisible();
    await merchant.close.click();
    await expect(page).toHaveURL('/');
    await expect(merchant.root).toHaveCount(0);
    await expect(row).toBeFocused();
  });

for (const {width, over} of [
  {width: 390, over: '/'},
  {width: 1440, over: '/upcoming'},
])
  test(`at ${width} px, a recurring payment opened from Home goes on to a payment and its merchant, survives a reload, and closes back to its row on Home`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width, height: 700});
    await bankData(standingOutHome());
    await openHome(page);
    const row = home(page)
      .section('Upcoming')
      .getByRole('link', {name: /^Example Mobile/});
    await row.focus();
    const before = await boxOf(row);
    await row.press('Enter');
    const series = detail(page);
    const payment = transactionDetails(page);
    const listed = series.getByRole('list', {name: 'Payments to Example Mobile'});
    const first = listed.getByRole('link').first();
    await expect(first).toBeVisible();
    await expect(series.getByRole('button', {name: 'Back', exact: true})).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(over);

    await first.click();
    await expect(payment.step).toHaveText('Transaction');
    await payment.merchant.click();
    await expect(merchantPanel(page).kind).toBeVisible();
    await page.goBack();
    await expect(payment.merchant).toBeFocused();
    await page.reload();
    await expect(payment.merchant).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(over);
    await payment.series.click();
    await expect(first).toBeVisible();
    await expect(series.getByRole('button', {name: 'Back', exact: true})).toHaveCount(0);

    await series.getByRole('button', {name: 'Close', exact: true}).click();
    await expect(page).toHaveURL('/');
    await expect(series).toHaveCount(0);
    await expect(row).toBeFocused();
    await expect(row).toBeInViewport();
    expect((await boxOf(row)).height).toBe(before.height);
  });

for (const width of [390, 1440])
  test(`at ${width} px, a recurring payment opened from all recurring goes back to the list on its row, and Close leaves both`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 700});
    await bankData(standingOutHome());
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/upcoming');
    await expectLoaded(page.getByRole('main'));
    const opener = page.getByRole('button', {name: 'All recurring', exact: true});
    await opener.click();
    const row = seriesRow(allRecurring(page), 'Example Mobile').getByRole('button').first();
    await row.click();
    await expect(detail(page)).toContainText('Example Mobile');
    await detail(page).getByRole('button', {name: 'Back', exact: true}).click();
    await expect(row).toBeFocused();
    await row.click();
    await detail(page).getByRole('button', {name: 'Close', exact: true}).click();
    await expect(detail(page)).toHaveCount(0);
    await expect(allRecurring(page)).toHaveCount(0);
    await expect(page).toHaveURL('/upcoming');
    await expect(opener).toBeFocused();
  });

for (const {width, over} of [
  {width: 390, over: '/trends'},
  {width: 1440, over: '/accounts'},
])
  test(`at ${width} px, an account opened from the balance in Trends goes on to a transaction and Back, and closes back to its row`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 700});
    await bankData(standingOutHome());
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/trends?view=balance');
    await expectLoaded(page.getByRole('main'));
    const row = page.getByRole('region', {name: 'By account'}).getByRole('link').first();
    await row.focus();
    const before = await boxOf(row);
    await row.press('Enter');
    const {panel, closePanel, edit} = accountsPage(page);
    const recent = panel.getByRole('region', {name: 'Transactions'}).getByRole('listitem');
    const second = recent.nth(1).getByRole('link');
    await expect(second).toBeVisible();
    await expect(panel.getByRole('button', {name: 'Back', exact: true})).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(over);

    await second.click();
    const payment = transactionDetails(page);
    await expect(payment.step).toHaveText('Transaction');
    expect(new URL(page.url()).pathname).toBe(over);
    await payment.back.click();
    await expect(second).toBeFocused();
    await edit('Name').click();
    await panel.getByRole('button', {name: 'Back', exact: true}).click();
    await expect(edit('Name')).toBeFocused();

    await closePanel.click();
    await expect(page).toHaveURL('/trends?view=balance');
    await expect(panel).toHaveCount(0);
    await expect(row).toBeFocused();
    await expect.poll(async () => layoutShifts(before, await boxOf(row))).toEqual([]);
  });

test('details opened from Home on a phone keep an unsaved note when the window widens onto their own page, and close back to Home', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 700});
  await bankData(standingOutHome());
  await openHome(page);
  const row = latestGym(page);
  await row.click();
  const details = transactionDetails(page);
  await details.note.click();
  await details.noteText.fill('Paid for two');
  await expect(page).toHaveURL(/\/\?/);

  await page.setViewportSize({width: 1440, height: 700});
  await expect(page).toHaveURL(/\/transactions\?.*transactionId=/);
  await expect(details.noteText).toHaveValue('Paid for two');
  await page.setViewportSize({width: 390, height: 700});
  await expect(details.noteText).toHaveValue('Paid for two');
  await details.back.click();
  await details.close.click();
  await expect(page).toHaveURL('/');
  await expect(row).toBeFocused();
});

for (const width of [390, 1440])
  test(`at ${width} px, an address copied from open details shows them on their own page, and closing them stays there`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 700});
    await bankData(standingOutHome());
    await openHome(page);
    await latestGym(page).click();
    const details = transactionDetails(page);
    await expect(details.facts).toContainText('3 Nov');
    const copied = page.url();

    const other = await page.context().newPage();
    await other.setViewportSize({width, height: 700});
    await other.clock.setFixedTime(HOME_NOW);
    await other.goto(copied);
    const opened = transactionDetails(other);
    await expect(opened.facts).toContainText('3 Nov');
    await expect(other).toHaveURL(/\/transactions\?transactionId=[\w-]+$/);
    await expect(other).toHaveTitle('Transactions · Wisp');
    await expect(opened.back).toHaveCount(0);
    await opened.close.click();
    await expect(opened.root).toHaveCount(0);
    await expect(other).toHaveURL('/transactions');
  });
