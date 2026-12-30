import type {Page} from '@playwright/test';

import {HOME_NOW, standingOutHome} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {transactionDetails} from '../../parts/transaction-details';
import {failChunkLoad, holdRequests, loseConnection} from '../../utils/api-mocks';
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
    const code = await holdRequests(page, TRANSACTION_CODE, {then: (route) => route.continue()});
    await page.getByRole('button', {name: 'Try again'}).click();
    code();
    await expect(details.facts).toContainText('3 Nov');
    await expect(failure(page)).toHaveCount(0);
    await expect(details.root.locator(':focus')).toHaveCount(1);
    await details.close.click();
    await expect(page).toHaveURL('/');
    await expect(row).toBeFocused();
    expect(documents).toEqual(['/']);
    expect(errors).toEqual([]);
  });

test('details whose code is gone from the server reload the page once, also with Try again pressed meanwhile, then say so, and stay once they are there', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 800});
  const documents = documentRequests(page);
  await bankData(standingOutHome());
  await failChunkLoad(page, TRANSACTION_CODE);
  const firstAnswers = await holdRequests(page, isPage, {method: 'HEAD'});
  const row = await openHome(page);
  await row.click();
  await expect(failure(page)).toBeVisible();
  const refused = page.waitForResponse(TRANSACTION_CODE);
  await page.getByRole('button', {name: 'Try again'}).click();
  await refused;
  firstAnswers();
  await expect.poll(() => documents).toEqual(['/', '/']);
  await expect(failure(page)).toBeVisible();

  const serverAnswers = await holdRequests(page, isPage, {method: 'HEAD'});
  await page.getByRole('button', {name: 'Try again'}).click();
  await expect.poll(() => serverAnswers.held.length).toBeGreaterThan(0);
  await page.unroute(TRANSACTION_CODE);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(transactionDetails(page).facts).toContainText('3 Nov');
  const answered = page.waitForResponse((response) => response.request().method() === 'HEAD');
  serverAnswers();
  await answered;
  await transactionDetails(page).close.click();
  await expect(page).toHaveURL('/');
  await expect(row).toBeFocused();
  expect(documents).toEqual(['/', '/']);
});

test('a sheet whose own code is gone from the server reloads the page once, also when the answer comes after the details closed, and opens once it is there', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 800});
  const documents = documentRequests(page);
  await bankData(standingOutHome());
  await failChunkLoad(page, SHEET_CODE);
  const serverAnswers = await holdRequests(page, isPage, {method: 'HEAD'});
  const row = await openHome(page);
  await row.click();
  await expect(toasts(page)).toContainText("Couldn't open the details");
  await expect(page).toHaveURL('/');
  expect(documents).toEqual(['/']);
  serverAnswers();
  await expect.poll(() => documents).toEqual(['/', '/']);

  await expectLoaded(page.getByRole('main'));
  await row.click();
  await expect(toasts(page)).toContainText("Couldn't open the details");
  await expect(page).toHaveURL('/');
  await page.unroute(SHEET_CODE);
  await row.click();
  await expect(transactionDetails(page).facts).toContainText('3 Nov');
  expect(documents).toEqual(['/', '/']);
});

test("a sheet whose own code can't be reached leaves the page as it was with a notice, also after a reload, and opens on a later press", async ({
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

  await loseConnection(page, SHEET_CODE);
  await transactionDetails(page).merchant.click();
  await expect(page).toHaveURL(/open=merchant/);
  await page.reload();
  await expect(toasts(page)).toContainText("Couldn't open the details");
  await expect(page).toHaveURL('/');
});
