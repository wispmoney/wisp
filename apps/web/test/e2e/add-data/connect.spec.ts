import type {Locator, Page} from '@playwright/test';
import type {
  BankConnectionAspsp,
  BankConnectionAuthorizationResponse,
  TestBankDataRequest,
} from '@wisp/contracts';

import {API_URL, accountsPage, addDataSheet, expect, sidebar, test} from '../../fixtures';
import {
  bankProvider,
  errorReply,
  fulfillJson,
  fulfillRedirect,
  holdRequests,
  mockApi,
} from '../../utils/api-mocks';
import {skipClock} from '../../utils/clock';
import {boxOf} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';

const BANK = {name: 'Example Bank', country: 'NL'};
const AUTHORIZATION_URL = 'https://bank.example.test/authorize';

async function mockConnect(
  page: Page,
  baseURL: string | undefined,
  result: () => string,
  bankData: (data: TestBankDataRequest) => Promise<unknown>,
) {
  await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', [BANK]);
  const authorizations: unknown[] = [];
  await bankProvider(page, `${API_URL}/bank-connections/authorize`, (route) => {
    authorizations.push(route.request().postDataJSON());
    return fulfillJson<BankConnectionAuthorizationResponse>(
      route,
      {authorizationUrl: AUTHORIZATION_URL},
      201,
    );
  });
  await bankProvider(page, AUTHORIZATION_URL, async (route) => {
    const answer = result();
    if (answer === 'connected')
      await bankData({bankName: BANK.name, accounts: [{name: 'Example Holder'}]});
    return fulfillRedirect(route, new URL(`/accounts?result=${answer}`, baseURL).toString());
  });
  return authorizations;
}

const confirmStep = (page: Page) =>
  addDataSheet(page)
    .root.locator('[data-radix-scroll-area-viewport]')
    .filter({has: page.getByRole('button', {name: 'Continue to Example Bank'})});

const overflows = (viewport: Locator) =>
  viewport.evaluate((element) => element.scrollHeight > element.clientHeight);

const scrolledToEnd = (viewport: Locator) =>
  viewport.evaluate(
    (element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 1,
  );

async function shownIn(viewport: Locator, action: Locator) {
  const [shown, box] = await Promise.all([boxOf(viewport), boxOf(action)]);
  return box.y >= shown.y && box.y + box.height <= shown.y + shown.height;
}

async function connectFromAddData(page: Page) {
  await sidebar(page).addData.click();
  const sheet = addDataSheet(page).root;
  await expect(sheet.getByRole('heading', {name: 'Add data'})).toBeVisible();
  await sheet.getByRole('button', {name: /^Connect a bank/}).click();
  await expect(sheet.getByRole('heading', {name: 'Connect a bank'})).toBeVisible();
  await sheet.getByRole('button', {name: 'Example Bank', exact: true}).click();
  await expect(sheet.getByRole('heading', {name: 'Connect Example Bank'})).toBeVisible();
  await sheet.getByRole('button', {name: 'Continue to Example Bank'}).click();
  return sheet;
}

async function backFromBank(page: Page, result: 'cancelled' | 'no_accounts') {
  await page.goto('/help');
  await expect(page.getByRole('heading', {level: 1, name: 'Help'})).toBeVisible();
  await page.evaluate(
    (bank) => sessionStorage.setItem('wisp-connecting-bank', JSON.stringify(bank)),
    BANK,
  );
  await page.goto(`/accounts?result=${result}`);
  return addDataSheet(page).root;
}

test.describe('Connect a bank from Add data', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block'});

  test('hands off to the bank, and its accounts show on Accounts synced just now', async ({
    page,
    baseURL,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    const authorizations = await mockConnect(page, baseURL, () => 'connected', bankData);
    await page.goto('/accounts');

    await connectFromAddData(page);
    await expect(page).toHaveURL(/\/accounts$/);
    expect(authorizations).toEqual([{aspspName: 'Example Bank', aspspCountry: 'NL'}]);
    await expect(page.getByText('Bank connection added')).toBeVisible();
    await expect(addDataSheet(page).root).toHaveCount(0);
    const bank = accountsPage(page).bank('Example Bank');
    await expect(bank.getByRole('button', {name: /^Example Holder/})).toBeVisible();
    await expect(bank.getByText('Synced just now')).toBeVisible();
  });

  test('back from the bank unfinished, the sheet says nothing was connected and tries the same bank again, through a failed start', async ({
    page,
    baseURL,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    const authorizations = await mockConnect(page, baseURL, () => 'error', bankData);

    const sheet = await backFromBank(page, 'cancelled');
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(
      sheet.getByRole('heading', {name: "You didn't finish at Example Bank"}),
    ).toBeVisible();
    await expect(sheet.getByRole('alert')).toHaveText(
      "Nothing was connectedYou left Example Bank's site before approving access.",
    );
    await expect(accountsPage(page).accounts).toHaveCount(0);

    await errorReply(page, `${API_URL}/bank-connections/authorize`, {
      times: 1,
      body: {statusCode: 500, message: 'Internal server error'},
    });
    await sheet.getByRole('button', {name: 'Try again'}).click();
    const startFailed = "Couldn't add the bank connection. Try again in a moment.";
    await expect(sheet.getByRole('alert')).toHaveText([
      startFailed,
      "Nothing was connectedYou left Example Bank's site before approving access.",
    ]);
    expect(await countAfterToasts(page, page.getByText(startFailed))).toBe(1);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);

    await sheet.getByRole('button', {name: 'Try again'}).click();
    await expect(sheet.getByRole('heading', {name: "Example Bank didn't connect"})).toBeVisible();
    await expect(sheet.getByRole('alert')).toContainText("Couldn't finish the connection");
    expect(await countAfterToasts(page, page.getByText("Couldn't finish the connection"))).toBe(1);
    await expect(sheet.getByRole('button', {name: 'Import a file instead'})).toBeVisible();
    expect(authorizations).toEqual([{aspspName: 'Example Bank', aspspCountry: 'NL'}]);
  });

  test('back from the bank without accounts, the sheet says nothing was connected, and choosing the bank again connects it', async ({
    page,
    baseURL,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    const authorizations = await mockConnect(page, baseURL, () => 'connected', bankData);

    const sheet = await backFromBank(page, 'no_accounts');
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(
      sheet.getByRole('heading', {name: "Example Bank didn't share any accounts"}),
    ).toBeVisible();
    await expect(sheet.getByRole('alert')).toHaveText(
      'Nothing was connectedTry again and choose at least one account to share.',
    );
    expect(
      await countAfterToasts(page, page.getByText('choose at least one account to share')),
    ).toBe(1);
    await expect(accountsPage(page).accounts).toHaveCount(0);
    await sheet.getByRole('button', {name: 'Choose another bank'}).click();
    await expect(sheet.getByRole('heading', {name: 'Connect a bank'})).toBeVisible();
    await sheet.getByRole('button', {name: 'Example Bank', exact: true}).click();
    await sheet.getByRole('button', {name: 'Continue to Example Bank'}).click();

    await expect(page.getByText('Bank connection added')).toBeVisible();
    expect(authorizations).toEqual([{aspspName: 'Example Bank', aspspCountry: 'NL'}]);
  });

  test('a session refused by the bank list leads from Connect a bank to the login page, also when Home asked for the list first', async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await bankData({
      statementFiles: true,
      accounts: [{name: 'Example Card', bankName: 'ING', balance: '10.00'}],
    });
    const refused = await holdRequests(page, '**/bank-connections/aspsps', {
      then: (route) => route.fulfill({status: 401}),
    });
    try {
      await page.goto('/');
      await expect.poll(() => refused.held.length).toBe(1);
      await page.getByRole('main').getByRole('button', {name: 'Add data'}).click();
      await addDataSheet(page)
        .root.getByRole('button', {name: /^Connect a bank/})
        .click();
      await expect(addDataSheet(page).root.getByRole('heading', {name: /bank/i})).toBeVisible();
      expect(refused.held).toHaveLength(1);
    } finally {
      refused();
    }
    await expect(page).toHaveURL('/login');
    await expect(page.getByText('Your session has expired')).toBeVisible();
  });

  test('a hand-off that fails to start says so on the bank step while the sheet is open, also after a failed bank list refresh, or as a toast once it has closed', async ({
    page,
    baseURL,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await mockConnect(page, baseURL, () => 'connected', bankData);
    await errorReply(page, `${API_URL}/bank-connections/authorize`, {
      body: {statusCode: 500, message: 'Internal server error'},
    });
    await page.clock.install();
    await page.goto('/accounts');

    await sidebar(page).addData.click();
    const sheet = addDataSheet(page).root;
    await sheet.getByRole('button', {name: /^Connect a bank/}).click();
    await sheet.getByRole('button', {name: 'Example Bank', exact: true}).click();
    await expect(sheet.getByRole('heading', {name: 'Connect Example Bank'})).toBeVisible();

    await errorReply(page, '**/bank-connections/aspsps', {
      body: {statusCode: 500, message: 'Unavailable'},
    });
    await skipClock(page, '01:01:00');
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
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await expect(sheet.getByRole('heading', {name: 'Connect Example Bank'})).toBeVisible();

    await page.setViewportSize({width: 1440, height: 320});
    const viewport = confirmStep(page);
    await expect.poll(() => overflows(viewport)).toBe(true);
    await viewport.hover();
    await page.mouse.wheel(0, 1000);
    await expect.poll(() => scrolledToEnd(viewport)).toBe(true);
    expect(await shownIn(viewport, continueButton)).toBe(true);
    await page.setViewportSize({width: 1440, height: 900});

    const release = await holdRequests(page, `${API_URL}/bank-connections/authorize`);
    try {
      await continueButton.click();
      await expect(sheet.getByRole('alert')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
    } finally {
      release();
    }
    const failedToast = toasts(page).filter({hasText: "Couldn't add the bank connection"});
    await expect(failedToast).toHaveText("Couldn't add the bank connectionTry again in a moment.");
    expect(await countAfterToasts(page, failedToast)).toBe(1);
  });

  test('on a short touch screen, a finger scrolls the bank step to Continue', async ({
    page,
    baseURL,
    browserName,
    bankData,
  }) => {
    test.skip(browserName !== 'chromium', "Touches are sent with Chromium's DevTools protocol.");
    await mockConnect(page, baseURL, () => 'connected', bankData);
    await page.setViewportSize({width: 1440, height: 320});
    await page.goto('/accounts');
    await sidebar(page).addData.click();
    const sheet = addDataSheet(page).root;
    await sheet.getByRole('button', {name: /^Connect a bank/}).click();
    await sheet.getByRole('button', {name: 'Example Bank', exact: true}).click();
    const viewport = confirmStep(page);
    await expect.poll(() => overflows(viewport)).toBe(true);

    const touch = await page.context().newCDPSession(page);
    await touch.send('Emulation.setTouchEmulationEnabled', {enabled: true});
    const shown = await boxOf(viewport);
    const x = shown.x + shown.width / 2;
    const [from, to] = [shown.y + shown.height - 20, shown.y + 20];
    await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y: from}]});
    for (let move = 1; move <= 10; move++) {
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{x, y: from + ((to - from) * move) / 10}],
      });
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
    await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});

    await expect.poll(() => scrolledToEnd(viewport)).toBe(true);
    expect(
      await shownIn(viewport, sheet.getByRole('button', {name: 'Continue to Example Bank'})),
    ).toBe(true);
  });
});
