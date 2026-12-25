import type {Page} from '@playwright/test';
import type {
  BankConnectionAspsp,
  BankConnectionAuthorizationResponse,
  TestBankDataRequest,
} from '@wisp/contracts';

import {API_URL, accountsPage, addDataPage, expect, sidebar, test} from '../../fixtures';
import {
  bankProvider,
  errorReply,
  fulfillJson,
  fulfillRedirect,
  holdRequests,
  mockApi,
} from '../../utils/api-mocks';
import {animationsSettled, boxOf} from '../../utils/layout';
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

async function openConfirm(page: Page) {
  await addDataPage(page).openConnect();
  return chooseBank(page);
}

async function chooseBank(page: Page) {
  const addData = addDataPage(page);
  await addData.root.getByRole('option', {name: BANK.name}).click();
  await expect(addData.heading('Connect Example Bank')).toBeFocused();
  return addData;
}

async function backFromBank(page: Page, result: 'cancelled' | 'no_accounts') {
  await page.goto('/help');
  await expect(page.getByRole('heading', {level: 1, name: 'Help'})).toBeVisible();
  await page.evaluate(
    (bank) => sessionStorage.setItem('wisp-connecting-bank', JSON.stringify(bank)),
    BANK,
  );
  await page.goto(`/accounts?result=${result}`);
  return addDataPage(page);
}

const START_FAILED = "Couldn't add the bank connection. Try again in a moment.";

test.describe('Connect a bank from Add data', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block'});

  test('hands off to the bank, whose return says what was connected and leads back to where Add data was opened', async ({
    page,
    baseURL,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    const authorizations = await mockConnect(page, baseURL, () => 'connected', bankData);
    await page.goto('/trends');

    await page.getByRole('main').getByRole('button', {name: 'Connect a bank instead'}).click();
    const addData = await chooseBank(page);
    await addData.root.getByRole('button', {name: 'Continue to Example Bank'}).click();
    await expect(addData.heading('Example Bank connected')).toBeFocused();
    expect(authorizations).toEqual([{aspspName: 'Example Bank', aspspCountry: 'NL'}]);
    await expect(
      addData.root.getByRole('list', {name: 'Accounts'}).getByRole('listitem'),
    ).toHaveText(/Example Holder/);
    await expect(addData.root.getByRole('status')).toContainText('Transactions received');

    await page.reload();
    await expect(addData.heading('Example Bank connected')).toBeVisible();
    await addData.root.getByRole('button', {name: 'Back to Trends'}).click();
    await expect(page).toHaveURL('/trends');
    await expect(addData.root).toHaveCount(0);
    await sidebar(page).link('Accounts').click();
    await expect(
      accountsPage(page).bank('Example Bank').getByText('Synced just now'),
    ).toBeVisible();
  });

  test('back from the bank unfinished, says nothing was connected and tries the same bank again, through a failed start', async ({
    page,
    baseURL,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    const authorizations = await mockConnect(page, baseURL, () => 'error', bankData);

    const addData = await backFromBank(page, 'cancelled');
    await expect(addData.heading("You didn't finish at Example Bank")).toBeFocused();
    const said = addData.root.getByText(
      "You left Example Bank's website before approving access. Nothing was connected.",
    );
    await expect(said).toBeVisible();

    await errorReply(page, `${API_URL}/bank-connections/authorize`, {
      times: 1,
      body: {statusCode: 500, message: 'Internal server error'},
    });
    const again = addData.root.getByRole('button', {name: 'Try again'});
    const before = await boxOf(again);
    await again.click();
    await expect(addData.root.getByRole('alert')).toHaveText(START_FAILED);
    await expect(again).toBeFocused();
    expect(await boxOf(again)).toEqual(before);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);

    await again.click();
    await expect(addData.heading("Example Bank didn't connect")).toBeVisible();
    await expect(addData.root).toContainText(
      "Couldn't finish the connection. Nothing was connected.",
    );
    await expect(
      addData.root.getByRole('button', {name: 'Import a statement instead'}),
    ).toBeVisible();
    expect(authorizations).toEqual([{aspspName: 'Example Bank', aspspCountry: 'NL'}]);
  });

  test('back from the bank without accounts, says nothing was connected, and choosing the bank again connects it', async ({
    page,
    baseURL,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    const authorizations = await mockConnect(page, baseURL, () => 'connected', bankData);

    const addData = await backFromBank(page, 'no_accounts');
    await expect(addData.heading("Example Bank didn't share any accounts")).toBeFocused();
    await expect(addData.root).toContainText(
      'Nothing was connected. Try again and choose at least one account to share.',
    );
    await addData.root.getByRole('button', {name: 'Choose another bank'}).click();
    await expect(addData.heading('Find your bank')).toBeFocused();
    await addData.root.getByRole('option', {name: BANK.name}).click();
    await addData.root.getByRole('button', {name: 'Continue to Example Bank'}).click();

    await expect(addData.heading('Example Bank connected')).toBeVisible();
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
      await addDataPage(page).connect.click();
      await expect(addDataPage(page).heading('Find your bank')).toBeVisible();
      expect(refused.held).toHaveLength(1);
    } finally {
      refused();
    }
    await expect(page).toHaveURL('/login');
    await expect(page.getByText('Your session has expired')).toBeVisible();
  });

  for (const width of [390, 1440])
    test(`at ${width}px, Continue says it is on its way and holds Back, then says in place that it failed`, async ({
      page,
      baseURL,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 900});
      await mockConnect(page, baseURL, () => 'connected', bankData);
      await errorReply(page, `${API_URL}/bank-connections/authorize`, {
        body: {statusCode: 500, message: 'Internal server error'},
      });
      await page.goto('/accounts');
      const {root, back, heading} = await openConfirm(page);
      const title = heading('Connect Example Bank');
      const button = root.getByRole('button', {name: /^(Continue to|Taking you to|Try again)/});
      const boxes = () => Promise.all([back, title, button].map(boxOf));
      await animationsSettled(root);
      const before = await boxes();

      const release = await holdRequests(page, `${API_URL}/bank-connections/authorize`);
      try {
        await button.click();
        await expect(button).toHaveAccessibleName('Taking you to Example Bank…');
        await expect(button).toBeFocused();
        await expect(back).toHaveAttribute('aria-disabled', 'true');
        await back.press('Enter');
        await button.focus();
        await expect(title).toBeVisible();
        expect(await boxes()).toEqual(before);
      } finally {
        release();
      }
      await expect(root.getByRole('alert')).toHaveText(START_FAILED);
      await expect(button).toHaveAccessibleName('Try again');
      await expect(button).toBeFocused();
      expect(await boxes()).toEqual(before);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
    });

  test('a hand-off that fails to start after the person left says so in a notice', async ({
    page,
    baseURL,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await mockConnect(page, baseURL, () => 'connected', bankData);
    await errorReply(page, `${API_URL}/bank-connections/authorize`, {
      body: {statusCode: 500, message: 'Internal server error'},
    });
    await page.goto('/accounts');
    const {root} = await openConfirm(page);
    const release = await holdRequests(page, `${API_URL}/bank-connections/authorize`);
    try {
      await root.getByRole('button', {name: 'Continue to Example Bank'}).click();
      await expect.poll(() => release.held.length).toBe(1);
      await page.goBack();
      await page.goBack();
      await page.goBack();
      await expect(root).toBeHidden();
    } finally {
      release();
    }
    const failed = toasts(page).filter({hasText: "Couldn't add the bank connection"});
    await expect(failed).toHaveText("Couldn't add the bank connectionTry again in a moment.");
  });
});
