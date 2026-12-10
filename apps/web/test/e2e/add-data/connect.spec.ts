import type {Page} from '@playwright/test';
import type {BankConnection} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {API_URL, expect, test} from '../../fixtures';
import {mockAccountsApi} from '../../utils/accounts';
import {fulfillJson, fulfillRedirect, mockJson} from '../../utils/api-mocks';
import {routeMockedBankApp} from '../../utils/bank-connections';
import {boxOf} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';

const BANK = {name: 'Example Bank', country: 'NL', logoUrl: null};
const AUTHORIZATION_URL = 'https://bank.example.test/authorize';

async function mockConnect(page: Page, baseURL: string | undefined, result: () => string) {
  await routeMockedBankApp(page, baseURL);
  let connections: BankConnection[] = [];
  await mockAccountsApi(page, () => ({connections, imports: []}));
  await mockJson(page, '**/bank-connections/aspsps', [BANK]);
  const authorizations: unknown[] = [];
  await page.route(`${API_URL}/bank-connections/authorize`, (route) => {
    authorizations.push(route.request().postDataJSON());
    return fulfillJson(route, {authorizationUrl: AUTHORIZATION_URL}, 201);
  });
  await page.route(AUTHORIZATION_URL, (route) => {
    const answer = result();
    if (answer === 'connected')
      connections = [
        {
          ...MOCK_CONNECTION,
          aspspName: BANK.name,
          lastSyncedAt: new Date().toISOString(),
          lastSuccessfulSyncAt: new Date().toISOString(),
        },
      ];
    return fulfillRedirect(route, new URL(`/accounts?result=${answer}`, baseURL).toString());
  });
  return authorizations;
}

async function connectFromAddData(page: Page) {
  await page.getByTestId('app-sidebar').getByRole('button', {name: 'Add data'}).click();
  const sheet = page.getByTestId('add-data-sheet');
  await expect(sheet.getByRole('heading', {name: 'Add data'})).toBeVisible();
  await sheet.getByRole('button', {name: /^Connect a bank/}).click();
  await expect(sheet.getByRole('heading', {name: 'Connect a bank'})).toBeVisible();
  await sheet.getByRole('button', {name: 'Example Bank', exact: true}).click();
  await expect(sheet.getByRole('heading', {name: 'Connect Example Bank'})).toBeVisible();
  await sheet.getByRole('button', {name: 'Continue to Example Bank'}).click();
  return sheet;
}

test.describe('Connect a bank from Add data', () => {
  test.use({storageState: {cookies: [], origins: []}, serviceWorkers: 'block'});

  test('hands off to the bank from any page, and its accounts show on Accounts synced just now', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    const authorizations = await mockConnect(page, baseURL, () => 'connected');
    await page.goto('/settings/profile');

    await connectFromAddData(page);
    await expect(page).toHaveURL(/\/accounts$/);
    expect(authorizations).toEqual([{aspspName: 'Example Bank', aspspCountry: 'NL'}]);
    await expect(page.getByText('Bank connection added')).toBeVisible();
    await expect(page.getByTestId('add-data-sheet')).toHaveCount(0);
    const bank = page.getByRole('region', {name: 'Example Bank'});
    await expect(
      bank.getByTestId(`account-row-${MOCK_CONNECTION.bankAccounts[0].id}`),
    ).toBeVisible();
    await expect(bank.getByTestId('account-freshness')).toHaveText('Synced just now');
  });

  test('back from the bank unfinished or without accounts, the sheet says nothing was connected and tries the same bank again, through a failed start', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    const answers = ['cancelled', 'error', 'no_accounts', 'connected'];
    const authorizations = await mockConnect(page, baseURL, () => answers.shift()!);
    await page.goto('/settings/profile');

    await connectFromAddData(page);
    await expect(page).toHaveURL(/\/accounts$/);
    const sheet = page.getByTestId('add-data-sheet');
    await expect(
      sheet.getByRole('heading', {name: "You didn't finish at Example Bank"}),
    ).toBeVisible();
    await expect(sheet.getByRole('alert')).toHaveText(
      "Nothing was connectedYou left Example Bank's site before approving access.",
    );
    await expect(page.getByTestId(/^account-row-/)).toHaveCount(0);

    let failStart = true;
    await page.route(`${API_URL}/bank-connections/authorize`, (route) => {
      if (!failStart) return route.fallback();
      failStart = false;
      return fulfillJson(route, {message: 'Internal server error'}, 500);
    });
    await sheet.getByRole('button', {name: 'Try again'}).click();
    const startFailed = "Couldn't add the bank connection. Try again in a moment.";
    await expect(sheet.getByRole('alert')).toHaveText([
      startFailed,
      "Nothing was connectedYou left Example Bank's site before approving access.",
    ]);
    expect(await countAfterToasts(page, page.getByText(startFailed))).toBe(1);
    expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);

    await sheet.getByRole('button', {name: 'Try again'}).click();
    await expect(sheet.getByRole('heading', {name: "Example Bank didn't connect"})).toBeVisible();
    await expect(sheet.getByRole('alert')).toContainText("Couldn't finish the connection");
    expect(await countAfterToasts(page, page.getByText("Couldn't finish the connection"))).toBe(1);
    await expect(sheet.getByRole('button', {name: 'Import a file instead'})).toBeVisible();
    await sheet.getByRole('button', {name: 'Try again'}).click();
    await expect(
      sheet.getByRole('heading', {name: "Example Bank didn't share any accounts"}),
    ).toBeVisible();
    await expect(sheet.getByRole('alert')).toHaveText(
      'Nothing was connectedTry again and choose at least one account to share.',
    );
    expect(
      await countAfterToasts(page, page.getByText('choose at least one account to share')),
    ).toBe(1);
    await expect(page.getByTestId(/^account-row-/)).toHaveCount(0);
    await sheet.getByRole('button', {name: 'Choose another bank'}).click();
    await expect(sheet.getByRole('heading', {name: 'Connect a bank'})).toBeVisible();
    await sheet.getByRole('button', {name: 'Example Bank', exact: true}).click();
    await sheet.getByRole('button', {name: 'Continue to Example Bank'}).click();

    await expect(page.getByText('Bank connection added')).toBeVisible();
    expect(authorizations).toHaveLength(4);
  });

  test('a hand-off that fails to start says so on the bank step while the sheet is open, also after a failed bank list refresh, or as a toast once it has closed', async ({
    page,
    baseURL,
    browserName,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await mockConnect(page, baseURL, () => 'connected');
    let hold: Promise<void> | null = null;
    let release!: () => void;
    await page.route(`${API_URL}/bank-connections/authorize`, async (route) => {
      await hold;
      return fulfillJson(route, {message: 'Internal server error'}, 500);
    });
    let listFails = false;
    await page.route('**/bank-connections/aspsps', (route) =>
      listFails ? fulfillJson(route, {message: 'Unavailable'}, 500) : route.fallback(),
    );
    await page.clock.install();
    await page.goto('/settings/profile');

    await page.getByTestId('app-sidebar').getByRole('button', {name: 'Add data'}).click();
    const sheet = page.getByTestId('add-data-sheet');
    await sheet.getByRole('button', {name: /^Connect a bank/}).click();
    await sheet.getByRole('button', {name: 'Example Bank', exact: true}).click();
    await expect(sheet.getByRole('heading', {name: 'Connect Example Bank'})).toBeVisible();

    // The bank list is kept for an hour; a refresh after that fails while the chosen bank is on screen.
    listFails = true;
    await page.clock.fastForward('01:01:00');
    const refresh = page.waitForResponse('**/bank-connections/aspsps');
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    expect((await refresh).status()).toBe(500);
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
    await expect(sheet.getByText("Couldn't load banks")).toHaveCount(0);
    const continueButton = sheet.getByRole('button', {name: 'Continue to Example Bank'});
    await continueButton.click();

    const failure = "Couldn't add the bank connection. Try again in a moment.";
    await expect(sheet.getByRole('alert')).toHaveText(failure);
    await expect(continueButton).toBeEnabled();
    expect(await countAfterToasts(page, page.getByText(failure))).toBe(1);
    expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);
    await expect(sheet.getByRole('heading', {name: 'Connect Example Bank'})).toBeVisible();

    // On a short window the step scrolls, and the wheel brings Continue and the line under it into view.
    await page.setViewportSize({width: 1440, height: 320});
    const step = sheet.getByTestId('bank-connection-confirm-scroll-area');
    const viewport = step.locator('[data-radix-scroll-area-viewport]');
    await expect
      .poll(() => viewport.evaluate((element) => element.scrollHeight > element.clientHeight))
      .toBe(true);
    await step.hover();
    await page.mouse.wheel(0, 1000);
    await expect
      .poll(() =>
        viewport.evaluate(
          (element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 1,
        ),
      )
      .toBe(true);
    const [shown, action] = await Promise.all([boxOf(viewport), boxOf(continueButton)]);
    expect(action.y).toBeGreaterThanOrEqual(shown.y);
    expect(action.y + action.height).toBeLessThanOrEqual(shown.y + shown.height);
    // A finger scrolls it too, back to the top. Touches go through Chromium's DevTools protocol.
    if (browserName === 'chromium') {
      const touch = await page.context().newCDPSession(page);
      await touch.send('Emulation.setTouchEmulationEnabled', {enabled: true});
      const x = shown.x + shown.width / 2;
      const [from, to] = [shown.y + 20, shown.y + shown.height - 20];
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{x, y: from}],
      });
      for (let move = 1; move <= 10; move++) {
        await touch.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{x, y: from + ((to - from) * move) / 10}],
        });
        await page.evaluate(() => new Promise(requestAnimationFrame));
      }
      await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
      await touch.send('Emulation.setTouchEmulationEnabled', {enabled: false});
      await expect
        .poll(() => viewport.evaluate((element) => element.scrollTop))
        .toBeLessThan(
          await viewport.evaluate((element) => element.scrollHeight - element.clientHeight),
        );
    }
    await page.setViewportSize({width: 1440, height: 900});

    hold = new Promise<void>((resolve) => (release = resolve));
    try {
      await continueButton.click();
      await expect(sheet.getByRole('alert')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
    } finally {
      release();
    }
    const failedToast = page
      .locator('[data-sonner-toast]')
      .filter({hasText: "Couldn't add the bank connection"});
    await expect(failedToast).toHaveText("Couldn't add the bank connectionTry again in a moment.");
    expect(await countAfterToasts(page, failedToast)).toBe(1);
  });
});
