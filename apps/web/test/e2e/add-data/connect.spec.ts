import type {Page} from '@playwright/test';
import type {BankConnection} from '@wisp/contracts';

import {MOCK_CONNECTION, TARGET_ASPSP} from '../../data/bank-connection.data';
import {
  API_URL,
  accountsPage,
  addDataPage,
  expect,
  loginForm,
  settingsDialog,
  sidebar,
  test,
} from '../../fixtures';
import {bankProvider, errorReply, holdRequests, mockBankConnections} from '../../utils/api-mocks';
import {
  AUTHORIZATION_URL,
  CONNECTING_BANK as BANK,
  keepConnectingBank,
  mockConnect,
} from '../../utils/bank-connections';
import {
  HOME_INDICATOR,
  animationsSettled,
  boxOf,
  scrollUnderFinger,
  setBottomInset,
} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {LOGIN_PAGE} from '../../utils/url';

const RETURNED = `/add-data?step=returned&result=connected&country=${BANK.country}&bank=${encodeURIComponent(BANK.name)}`;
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
  await keepConnectingBank(page, BANK);
  await page.goto(`/accounts?result=${result}`);
  return addDataPage(page);
}

const START_FAILED = "Couldn't add the bank connection. Try again in a moment.";
const RECONNECT_FAILED = "Couldn't reconnect the bank. Try again in a moment.";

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

    await page.getByRole('main').getByRole('button', {name: 'Connect a bank'}).click();
    const addData = await chooseBank(page);
    await expect(addData.root).toContainText(
      'Your bank sets the date. Wisp reminds you before then, and you can reconnect, even after it has ended. You can remove the bank at any time in Accounts.',
    );
    const markSizes = async () => {
      const bank = addData.root.getByTestId('account-bank-logo').first();
      const wisp = bank.locator('xpath=following-sibling::span[2]');
      await expect(wisp.locator('img')).toHaveCount(2);
      const boxes = await Promise.all([bank, wisp].map(boxOf));
      // WebKit: adds up to 0.00002 px of rounding to a size.
      return boxes.map(({width, height}) => [width, height].map((side) => side.toFixed(2)));
    };
    const [bankMark, wispMark] = await markSizes();
    expect(wispMark).toEqual(bankMark);
    await addData.root.getByRole('button', {name: 'Continue to Example Bank'}).click();
    await expect(addData.heading('Example Bank connected')).toBeFocused();
    expect(await markSizes()).toEqual([bankMark, wispMark]);
    expect(authorizations).toEqual([{aspspName: 'Example Bank', aspspCountry: 'NL'}]);
    await expect(
      addData.root.getByRole('list', {name: 'Accounts'}).getByRole('listitem'),
    ).toHaveText(/Example Holder••4300/);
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
    const said = addData.root.getByText('You left before approving access. Nothing was connected.');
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
    await expect(addData.root.getByRole('button', {name: 'Add a statement instead'})).toBeVisible();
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

  test('a bank left unfinished with Back is offered again as Resume, until logging out', async ({
    page,
    baseURL,
    bankData,
    freshAccount: account,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await mockConnect(page, baseURL, () => 'connected', bankData);
    await bankProvider(page, AUTHORIZATION_URL, (route) =>
      route.fulfill({contentType: 'text/html', body: '<p>Example bank</p>'}),
    );
    const connect = page.getByRole('main').getByRole('button', {name: 'Connect a bank'});
    await page.goto('/accounts');
    const addData = await openConfirm(page);
    await addData.root.getByRole('button', {name: 'Continue to Example Bank'}).click();
    await expect(page).toHaveURL(AUTHORIZATION_URL);
    await page.goBack();
    await expect(addData.heading('Connect Example Bank')).toBeVisible();
    await addData.leave();
    await connect.click();
    const resume = addData.root.getByRole('button', {name: /^Resume Example Bank/});
    await resume.click();
    await expect(addData.heading('Connect Example Bank')).toBeFocused();

    await page.goto('/settings/preferences');
    await settingsDialog(page).logOutButton.click();
    await expect(page).toHaveURL(LOGIN_PAGE);
    await loginForm(page).submitWith(account.email, account.password);
    await sidebar(page).link('Accounts').click();
    await connect.click();
    await expect(addData.heading('Find your bank')).toBeVisible();
    await expect(resume).toHaveCount(0);
  });

  test('back from the bank on a slow connection, the outcome is a notice for someone who already went on, and Back leads to where they were', async ({
    page,
    baseURL,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await mockConnect(page, baseURL, () => 'connected', bankData);
    const release = await holdRequests(page, '**/assets/add-data-steps-*.js', {
      then: (route) => route.continue(),
    });
    try {
      await backFromBank(page, 'cancelled');
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
      await expect(page).toHaveURL(/\/accounts$/);
      await sidebar(page).link('Trends').click();
      await expect(page).toHaveURL(/\/trends$/);
    } finally {
      release();
    }
    const outcome = toasts(page).filter({hasText: "You didn't finish at Example Bank"});
    await expect(outcome).toContainText('Nothing was connected.');
    await expect(page).toHaveURL(/\/trends$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/accounts$/);
  });

  for (const width of [390, 1440])
    test(`at ${width}px, a bank's three accounts and what is read of them show at once, and nothing moves while they are read`, async ({
      page,
      freshAccount: _account,
    }) => {
      test.setTimeout(40_000);
      await page.setViewportSize({width, height: 844});
      const accountsWith = (balance: string | null) =>
        [0, 1, 2].map((index) => ({
          ...MOCK_CONNECTION.bankAccounts[0],
          id: `00000000-0000-4000-8000-00000000009${index}`,
          name: `Example account ${index + 1}`,
          currentBalanceAmount: balance,
        }));
      let connection: BankConnection = {
        ...MOCK_CONNECTION,
        syncStatus: 'RUNNING',
        bankAccounts: accountsWith(null),
      };
      await mockBankConnections(page, () => [connection]);
      const release = await holdRequests(page, `${API_URL}/bank-connections`);
      const {root, heading} = addDataPage(page);
      const {name, country} = TARGET_ASPSP;
      const title = root.getByRole('heading', {level: 1});
      const stages = root.getByRole('listitem').filter({hasText: 'Access approved'});
      const leave = root.getByRole('button', {name: 'Go to Home'});
      const yourData = root.getByRole('button', {name: 'What happens with your data'});
      const places = async () => {
        await animationsSettled(root);
        const boxes = await Promise.all([title, stages, leave].map(boxOf));
        return boxes.map(({x, y}) => ({x, y}));
      };
      let held!: Awaited<ReturnType<typeof boxOf>>[];
      try {
        await page.goto(
          `/add-data?step=returned&result=connected&country=${country}&bank=${encodeURIComponent(name)}`,
        );
        await expect(heading('Reading your accounts')).toBeVisible();
        await animationsSettled(root);
        await expect(root.getByRole('listitem')).toHaveCount(0);
        await expect(yourData).toBeInViewport({ratio: 1});
        await leave.click({trial: true});
        held = await Promise.all([title, leave].map(boxOf));
      } finally {
        release();
      }
      const accounts = root.getByRole('list', {name: 'Accounts'}).getByRole('listitem');
      await expect(accounts).toHaveCount(3);
      await expect(root.getByRole('status')).toContainText('Your transactions come next');
      const before = await places();
      const [titleNow, , leaveNow] = before;
      expect([titleNow, leaveNow]).toEqual(held.map(({x, y}) => ({x, y})));

      connection = {
        ...MOCK_CONNECTION,
        lastSyncedAt: new Date().toISOString(),
        syncStatus: 'SUCCEEDED',
        bankAccounts: accountsWith('1234.56'),
      };
      await expect(heading(`${name} connected`)).toBeVisible({timeout: 20_000});
      expect(await places()).toEqual(before);
      await expect(yourData).toBeInViewport({ratio: 1});
      await leave.click();
      await expect(page).toHaveURL('/');
    });

  test('on a phone, the buttons after an unfinished connection stand still while Wisp checks whether importing is on', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    const release = await holdRequests(page, `${API_URL}/bank-imports`);
    const {root, heading} = addDataPage(page);
    const retry = root.getByRole('button', {name: 'Try again'});
    const importInstead = root.getByRole('button', {name: 'Add a statement instead'});
    let before!: Awaited<ReturnType<typeof boxOf>>;
    try {
      await page.goto(
        `/add-data?step=returned&result=cancelled&country=${BANK.country}&bank=${encodeURIComponent(BANK.name)}`,
      );
      await expect(heading(`You didn't finish at ${BANK.name}`)).toBeVisible();
      await animationsSettled(root);
      await expect(importInstead).toHaveCount(0);
      before = await boxOf(retry);
    } finally {
      release();
    }
    await expect(importInstead).toBeVisible();
    expect(await boxOf(retry)).toEqual(before);
  });

  const OLD_BANK = {
    saved: 'only another bank',
    aspspName: 'Example Old Bank',
    id: '00000000-0000-4000-8000-000000000095',
  };
  const SAME_BANK = {
    saved: 'this bank as it was before',
    aspspName: BANK.name,
    id: MOCK_CONNECTION.id,
  };
  const SUCCEEDS = {
    ends: 'SUCCEEDED' as const,
    says: /^Access approvedBalances receivedTransactions received$/,
  };
  const FAILS = {
    ends: 'FAILED' as const,
    says: /^Access approvedCouldn't get your transactions yet\./,
  };
  const IS_LIMITED = {
    ends: 'RATE_LIMITED' as const,
    says: /^Access approvedCouldn't get everything yet\. Wisp tries again by itself\.$/,
  };
  for (const {saved, aspspName, id, ends, says} of [
    {...OLD_BANK, ...SUCCEEDS},
    {...SAME_BANK, ...SUCCEEDS},
    {...SAME_BANK, ...FAILS},
    {...SAME_BANK, ...IS_LIMITED},
  ] as const)
    test(`with ${saved} in the saved list, nothing of the new connection counts as received until its own sync ends, which here ${ends}`, async ({
      page,
      freshAccount: _account,
    }) => {
      test.setTimeout(50_000);
      const old: BankConnection = {
        ...MOCK_CONNECTION,
        aspspName,
        aspspCountry: BANK.country,
        lastSyncedAt: '2026-11-12T09:00:00.000Z',
      };
      const added: BankConnection = {
        ...old,
        id,
        aspspName: BANK.name,
        syncStatus: 'QUEUED',
      };
      let connections = [old];
      let refuses = false;
      const refusals: string[] = [];
      await mockBankConnections(page, () => connections);
      await errorReply(page, `${API_URL}/bank-connections`, {
        status: 500,
        body: {statusCode: 500, message: 'Unavailable'},
        when: () => {
          if (refuses) refusals.push('refused');
          return refuses;
        },
      });
      await page.goto('/accounts');
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
        .toContain(aspspName);

      refuses = true;
      await page.goto(RETURNED);
      const {root, heading} = addDataPage(page);
      const accounts = root.getByRole('list', {name: 'Accounts'}).getByRole('listitem');
      await expect.poll(() => refusals.length).toBeGreaterThan(0);
      await expect(heading('Reading your accounts')).toBeVisible();
      await expect(root.getByText("Couldn't load your accounts")).toBeVisible();
      await expect(root.getByRole('button', {name: 'Try again'})).toBeVisible();
      await expect(accounts).toHaveCount(0);

      connections = [added];
      refuses = false;
      await expect(accounts).toHaveCount(2, {timeout: 20_000});
      await expect(heading('Reading your accounts')).toBeVisible();
      await expect(root.getByRole('status')).toHaveText(
        'Access approvedGetting your balancesYour transactions come next',
      );

      connections = [{...added, syncStatus: ends}];
      await expect(heading(`${BANK.name} connected`)).toBeVisible({timeout: 20_000});
      await expect(root.getByRole('status')).toHaveText(says);
    });

  const SYNCED = '2026-11-12T09:00:00.000Z';
  for (const {ends, lastSyncedAt, says} of [
    {...SUCCEEDS, lastSyncedAt: SYNCED},
    {...IS_LIMITED, ends: 'PARTIAL' as const, lastSyncedAt: SYNCED},
    {...IS_LIMITED, lastSyncedAt: null},
    {...FAILS, lastSyncedAt: null},
  ])
    test(`a first sync that ends ${ends} says what it brought beside the accounts`, async ({
      page,
      freshAccount: _account,
    }) => {
      await mockBankConnections(page, [
        {
          ...MOCK_CONNECTION,
          aspspName: BANK.name,
          aspspCountry: BANK.country,
          syncStatus: ends,
          lastSyncedAt,
        },
      ]);
      await page.goto(RETURNED);
      const {root, heading} = addDataPage(page);
      await expect(heading(`${BANK.name} connected`)).toBeVisible();
      await expect(root.getByRole('status')).toHaveText(says);
      await expect(root.getByRole('list', {name: 'Accounts'}).getByRole('listitem')).toHaveText([
        /1,234\.56$/,
        /100\.44$/,
      ]);
    });

  test('access that ended during the first sync says so and offers Reconnect, which goes to the bank after a failed start', async ({
    page,
    baseURL,
    bankData,
  }) => {
    const authorizations = await mockConnect(page, baseURL, () => 'connected', bankData);
    let isExpired = false;
    let whileValid: BankConnection['syncStatus'] = 'RUNNING';
    await mockBankConnections(page, () => [
      {
        ...MOCK_CONNECTION,
        aspspName: BANK.name,
        aspspCountry: BANK.country,
        lastSyncedAt: whileValid === 'SUCCEEDED' ? SYNCED : null,
        status: isExpired ? 'EXPIRED' : 'AUTHORIZED',
        syncStatus: isExpired ? 'EXPIRED' : whileValid,
      },
    ]);
    let refuses = true;
    await errorReply(page, `${API_URL}/bank-connections/authorize`, {
      body: {statusCode: 500, message: 'Internal server error'},
      when: () => refuses,
    });
    await page.goto(RETURNED);
    const {root, heading} = addDataPage(page);
    const leave = root.getByRole('button', {name: 'Go to Home'});
    await expect(heading('Reading your accounts')).toBeVisible();
    await animationsSettled(root);
    const place = await boxOf(leave);

    isExpired = true;
    await page.reload();
    await expect(heading(`Reconnect ${BANK.name}`)).toBeVisible();
    await animationsSettled(root);
    expect(await boxOf(leave)).toEqual(place);
    const ended = root.locator('[data-gives-way]', {
      hasText: 'Its access ended, so it no longer syncs',
    });
    await expect(root.getByRole('status')).toHaveText('Its access ended, so it no longer syncs');
    await expect(ended).toHaveCSS('opacity', '1');
    const reconnect = root.getByRole('button', {name: 'Reconnect'});
    const line = await boxOf(root.getByRole('status'));
    const before = await boxOf(reconnect);
    await reconnect.click();
    const retry = root.getByRole('button', {name: 'Try again'});
    await expect(retry).toBeFocused();
    await expect(root.getByRole('status').getByRole('alert')).toHaveText(RECONNECT_FAILED);
    await expect(ended).toHaveCSS('opacity', '0');
    expect(await boxOf(root.getByRole('status'))).toEqual(line);
    expect(await boxOf(retry)).toEqual(before);
    expect(await boxOf(leave)).toEqual(place);

    refuses = false;
    isExpired = false;
    whileValid = 'SUCCEEDED';
    await retry.click();
    await expect(heading(`${BANK.name} connected`)).toBeVisible();
    expect(authorizations).toEqual([{aspspName: BANK.name, aspspCountry: BANK.country}]);
    await leave.click();
    await expect(page).toHaveURL('/');
  });

  test('a reconnection that fails to start after the person left says so in a notice', async ({
    page,
    baseURL,
    bankData,
  }) => {
    await mockConnect(page, baseURL, () => 'connected', bankData);
    await mockBankConnections(page, () => [
      {
        ...MOCK_CONNECTION,
        aspspName: BANK.name,
        aspspCountry: BANK.country,
        lastSyncedAt: null,
        status: 'EXPIRED',
        syncStatus: 'EXPIRED',
      },
    ]);
    await errorReply(page, `${API_URL}/bank-connections/authorize`, {
      body: {statusCode: 500, message: 'Internal server error'},
    });
    await page.goto(RETURNED);
    const {root} = addDataPage(page);
    const leave = root.getByRole('button', {name: 'Go to Home'});
    await leave.click();
    await expect(page).toHaveURL('/');
    await page.goBack();
    const release = await holdRequests(page, `${API_URL}/bank-connections/authorize`);
    try {
      await root.getByRole('button', {name: 'Reconnect'}).click();
      await expect.poll(() => release.held.length).toBe(1);
      await page.goForward();
      await expect(root).toBeHidden();
    } finally {
      release();
    }
    const failed = toasts(page).filter({hasText: "Couldn't reconnect the bank"});
    await expect(failed).toHaveText("Couldn't reconnect the bankTry again in a moment.");
  });

  test('on a short touch screen, a finger scrolls the bank step to Continue', async ({
    page,
    baseURL,
    browserName,
    bankData,
  }) => {
    test.skip(browserName !== 'chromium', "Only Chromium's DevTools protocol sends touches.");
    await mockConnect(page, baseURL, () => 'connected', bankData);
    await page.setViewportSize({width: 568, height: 320});
    await page.goto('/accounts');
    const {root} = await openConfirm(page);
    const next = root.getByRole('button', {name: 'Continue to Example Bank'});
    await animationsSettled(root);
    await expect(next).not.toBeInViewport({ratio: 1});
    await expect(async () => {
      await scrollUnderFinger(page, {x: 0, y: 0, width: 568, height: 320}, browserName);
      await expect(next).toBeInViewport({ratio: 1, timeout: 500});
    }).toPass();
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
    await expect(page.getByText('You were logged out')).toBeVisible();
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

  test('on a phone, a start that keeps failing says so without scrolling the step', async ({
    page,
    baseURL,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 640});
    await mockConnect(page, baseURL, () => 'connected', bankData);
    await errorReply(page, `${API_URL}/bank-connections/authorize`, {
      body: {statusCode: 500, message: 'Internal server error'},
    });
    await page.goto('/accounts');
    const {root, heading} = await openConfirm(page);
    await animationsSettled(root);
    const title = heading('Connect Example Bank');
    const before = await boxOf(title);
    const button = root.getByRole('button', {name: /^(Continue to|Try again)/});
    for (const name of ['Continue to Example Bank', 'Try again', 'Try again']) {
      await expect(button).toHaveAccessibleName(name);
      const answered = page.waitForResponse(`${API_URL}/bank-connections/authorize`);
      const {x, y} = await boxOf(button);
      await page.mouse.click(x + 20, y + 20);
      await answered;
      await expect(root.getByRole('alert')).toHaveText(START_FAILED);
      await expect(root.getByRole('alert')).toBeInViewport({ratio: 1});
      expect(await boxOf(title)).toEqual(before);
    }
  });

  test.describe('on a touch phone', () => {
    test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

    test('the whole Continue button takes a press, and the register link under it has 44 px', async ({
      page,
      baseURL,
      browserName,
      bankData,
    }) => {
      test.skip(browserName === 'firefox', 'Playwright: Firefox has no isMobile.');
      await mockConnect(page, baseURL, () => 'connected', bankData);
      await page.goto('/accounts');
      const {root} = await openConfirm(page);
      await animationsSettled(root);
      const next = await boxOf(root.getByRole('button', {name: 'Continue to Example Bank'}));
      const link = await boxOf(root.getByRole('link', {name: 'Enable Banking Oy'}));
      const x = link.x + link.width / 2;
      const hits = (ys: number[]) =>
        page.evaluate(
          ({x, ys}) =>
            ys.map((y) => document.elementFromPoint(x, y)?.closest('a, button')?.textContent),
          {x, ys},
        );
      const middle = link.y + link.height / 2;
      expect(await hits([next.y + 1, next.y + next.height - 1])).toEqual(
        Array(2).fill(expect.stringContaining('Continue to Example Bank')),
      );
      expect(await hits([middle - 21, middle + 21])).toEqual(Array(2).fill('Enable Banking Oy'));
    });
  });

  test('on a phone with a home indicator, Continue and the line under it stand above its area', async ({
    page,
    baseURL,
    browserName,
    bankData,
  }) => {
    test.skip(browserName !== 'chromium', "Only Chromium's DevTools protocol sets a safe area.");
    await page.setViewportSize({width: 390, height: 640});
    await setBottomInset(page, HOME_INDICATOR);
    await mockConnect(page, baseURL, () => 'connected', bankData);
    await page.goto('/accounts');
    const {root} = await openConfirm(page);
    await animationsSettled(root);
    for (const part of [
      root.getByRole('button', {name: 'Continue to Example Bank'}),
      root.getByRole('paragraph').filter({hasText: 'Enable Banking Oy'}),
    ]) {
      await expect(part).toBeInViewport({ratio: 1});
      const {y, height} = await boxOf(part);
      expect(y + height).toBeLessThanOrEqual(640 - HOME_INDICATOR);
    }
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
      await expect(root).toBeHidden();
    } finally {
      release();
    }
    const failed = toasts(page).filter({hasText: "Couldn't add the bank connection"});
    await expect(failed).toHaveText("Couldn't add the bank connectionTry again in a moment.");
  });
});
