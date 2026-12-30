import type {Page} from '@playwright/test';

import {HOME_NOW, standingOutHome} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {transactionDetails} from '../../parts/transaction-details';
import {failChunkLoad, loseConnection} from '../../utils/api-mocks';
import {documentRequests} from '../../utils/documents';
import {expectLoaded} from '../../utils/layout';
import {toasts} from '../../utils/toasts';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const TRANSACTION_CODE = '**/assets/transaction-content-*.js';
const SHEET_CODE = '**/assets/details-parts-*.js';
const isPage = (url: URL) => ['/', '/transactions'].includes(url.pathname);
const failure = (page: Page) => page.getByText("Couldn't load the details");

async function openHome(page: Page) {
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');
  await expectLoaded(page.getByRole('main'));
  return home(page)
    .latest.getByRole('link', {name: /Example Gym/})
    .first();
}

for (const {width, over} of [
  {width: 390, over: 'Home'},
  {width: 1440, over: 'Transactions'},
])
  test(`at ${width}px details whose code can't be reached say so over ${over}, open with Try again, and close back to their row`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 800});
    const errors: string[] = [];
    page.on('pageerror', ({message}) => errors.push(message));
    const documents = documentRequests(page);
    await bankData(standingOutHome());
    await loseConnection(page, TRANSACTION_CODE);
    await loseConnection(page, isPage, {method: 'HEAD'});
    const row = await openHome(page);
    const details = transactionDetails(page);

    await row.click();
    await expect(failure(page)).toBeVisible();
    await expect(page.getByRole('main', {includeHidden: true})).toHaveCount(1);
    await page.unroute(TRANSACTION_CODE);
    await page.getByRole('button', {name: 'Try again'}).click();
    await expect(details.facts).toContainText('3 Nov');
    await expect(failure(page)).toHaveCount(0);
    await expect(details.root.locator(':focus')).toHaveCount(1);
    await details.close.click();
    await expect(page).toHaveURL('/');
    await expect(row).toBeFocused();
    expect(documents).toEqual(['/']);
    expect(errors).toEqual([]);
  });

test('details whose code is gone from the server reload the page once, then say so', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 800});
  const documents = documentRequests(page);
  await bankData(standingOutHome());
  await failChunkLoad(page, TRANSACTION_CODE);
  const row = await openHome(page);
  await row.click();
  await expect.poll(() => documents).toEqual(['/', '/']);
  await expect(failure(page)).toBeVisible();
  await transactionDetails(page).close.click();
  await expect(page).toHaveURL('/');
  await expect(row).toBeFocused();
  expect(documents).toEqual(['/', '/']);
});

test("a sheet whose own code can't be reached leaves the page as it was with a notice, and opens on a later press", async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 800});
  const documents = documentRequests(page);
  await bankData(standingOutHome());
  await loseConnection(page, SHEET_CODE);
  await loseConnection(page, isPage, {method: 'HEAD'});
  const row = await openHome(page);
  await row.click();
  await expect(toasts(page)).toContainText("Couldn't open the details");
  await expect(page).toHaveURL('/');
  await expect(row).toBeVisible();

  await page.unroute(SHEET_CODE);
  await row.click();
  await expect(transactionDetails(page).facts).toContainText('3 Nov');
  expect(documents).toEqual(['/']);
});
