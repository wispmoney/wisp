import type {Page} from '@playwright/test';
import type {Account} from '@wisp/contracts';

import {API_URL, expect, loginForm, sidebar, test, transactionList} from '../../fixtures';
import {fulfillJson, outsideService, worstCaseReply} from '../../utils/api-mocks';
import {addHistory} from '../../utils/app-shell';
import {documentRequests} from '../../utils/documents';
import {
  atLargeText,
  atUsualText,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectTheme,
  storeTheme,
} from '../../utils/layout';

const LONG_ADDRESS = `/${'an-address-nobody-made-'.repeat(12)}`;

const message = (page: Page, title: string) => {
  const main = page.getByRole('main');
  return {
    title: page.getByRole('heading', {level: 1}),
    announced: main.getByRole('status').or(main.getByRole('alert')).filter({hasText: title}),
    address: main.getByText(`404 · ${LONG_ADDRESS}`),
    symbol: main.locator('img').filter({visible: true}),
    home: main.getByRole('link', {name: 'Back to Home'}),
    reload: main.getByRole('button', {name: 'Reload'}),
  };
};

test.use({serviceWorkers: 'block'});

for (const {width, at, text, theme} of [
  {width: 320, at: atLargeText, text: '150%', theme: 'light'},
  {width: 390, at: atUsualText, text: 'usual', theme: 'dark'},
  {width: 1440, at: atUsualText, text: 'usual', theme: 'light'},
] as const)
  test(`signed out at ${width}px with ${text} text, an unknown address shows the ${theme} symbol, the whole address and a way to Home`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 800});
    await storeTheme(page, theme);
    await page.goto(LONG_ADDRESS);
    await expectTheme(page, theme);
    const {title, announced, address, symbol, home} = message(page, "This page doesn't exist");
    await at(page, async () => {
      await expect(title).toHaveText("This page doesn't exist");
      await expect(announced).toBeVisible();
      await expect(address).toBeVisible();
      await expect(symbol).toHaveCount(1);
      await expectNoHorizontalOverflow(page);
    });
    await home.press('Enter');
    await expect(loginForm(page).heading).toBeVisible();
  });

test('signed in, an unknown address shows its message in the app, whose navigation still works', async ({
  page,
  bankData,
}) => {
  await addHistory(page, bankData);
  await page.goto(LONG_ADDRESS);
  const {title, address, home} = message(page, "This page doesn't exist");
  await expect(title).toHaveText("This page doesn't exist");
  await expect(address).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await sidebar(page).item('Transactions').click();
  await expect(transactionList(page).title).toBeVisible();
  await page.goBack();
  await home.click();
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/(?:\?|$)/);
});

test('a page that breaks says so in the app: other pages open without a reload, and Reload opens it once it works', async ({
  page,
  bankData,
}) => {
  await addHistory(page, bankData);
  let isBroken = true;
  await outsideService(page, '**/assets/upcoming-*.js', (route) =>
    isBroken
      ? route.fulfill({
          contentType: 'text/javascript',
          body: "throw new Error('Example page error')",
        })
      : route.fallback(),
  );
  await page.goto('/');
  await expectLoaded(page);
  const documents = documentRequests(page);
  const {title, announced, home, reload} = message(page, 'This page stopped working');
  await sidebar(page).item('Upcoming').click();
  await expect(title).toHaveText('This page stopped working');
  await expect(announced).toBeVisible();

  await sidebar(page).item('Transactions').click();
  await expect(transactionList(page).title).toBeVisible();
  await sidebar(page).item('Upcoming').click();
  await expect(title).toHaveText('This page stopped working');
  await home.press('Enter');
  await expect(sidebar(page).current).toHaveText(/^Home/);
  expect(documents).toEqual([]);

  await sidebar(page).item('Upcoming').click();
  isBroken = false;
  await reload.click();
  await expect(title).toHaveText('Upcoming');
  expect(documents).toEqual(['/upcoming']);
});

test('an error outside every page shows the same message alone, and Back to Home opens Wisp again', async ({
  page,
  freshAccount: _account,
}) => {
  let isBroken = true;
  await worstCaseReply(page, `${API_URL}/accounts/me`, async (route) => {
    if (!isBroken) return route.fallback();
    const response = await route.fetch();
    const account = (await response.json()) as Account;
    await fulfillJson<Account>(route, Object.assign(account, {name: 1}), response);
  });
  await page.goto('/upcoming');
  const {title, symbol, reload} = message(page, 'This page stopped working');
  await expect(title).toHaveText('This page stopped working');
  await expect(symbol).toHaveCount(1);
  await expect(reload).toBeVisible();
  await expect(sidebar(page).navigation).toHaveCount(0);

  isBroken = false;
  await page.getByRole('button', {name: 'Back to Home'}).click();
  await expect(sidebar(page).current).toHaveText(/^Home/);
});
