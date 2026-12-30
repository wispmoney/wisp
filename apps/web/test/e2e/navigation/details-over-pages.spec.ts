import type {Page} from '@playwright/test';

import {HOME_NOW, standingOutHome} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {transactionDetails} from '../../parts/transaction-details';
import {boxOf, expectLoaded, layoutShifts} from '../../utils/layout';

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
