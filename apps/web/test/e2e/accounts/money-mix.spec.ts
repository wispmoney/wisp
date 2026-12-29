import type {Page} from '@playwright/test';
import type {
  ReportingCurrencyUpdateRequest,
  TestBankAccountInput,
  TestBankDataRequest,
  TestBankDataResponse,
  UpdateBankAccountRequest,
} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, accountsPage, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {
  errorReply,
  holdRequests,
  mockBankRefresh,
  transformBankConnections,
} from '../../utils/api-mocks';
import {expectNoAmounts, hideAmountsElsewhere} from '../../utils/hidden-amounts';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  brokenAmounts,
  expectNoHorizontalOverflow,
  expectTextInside,
  expectTheme,
  pageScroller,
  storeTheme,
  wheelIntoView,
} from '../../utils/layout';
import {reconnect} from '../../utils/requests';
import {EXAMPLE_IBAN, daysAgo} from '../../utils/statement-files';

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;

const BANK = 'Example Bank';
const current: TestBankAccountInput = {
  name: 'Example Current',
  cashAccountType: 'CACC',
  balance: '600.00',
};
const savings: TestBankAccountInput = {
  name: 'Example Savings',
  cashAccountType: 'SVGS',
  balance: '1300.00',
};
const dollars: TestBankAccountInput = {
  name: 'Example Dollars',
  cashAccountType: 'CACC',
  currency: 'USD',
  balance: '110.00',
};

test.use({serviceWorkers: 'block'});

test.beforeEach(async ({page}) => {
  await mockBankRefresh(page);
});

async function openAccounts(page: Page, bankData: BankData, accounts: TestBankAccountInput[]) {
  const created = await bankData({bankName: BANK, accounts});
  await page.goto('/accounts');
  const shown = accountsPage(page);
  await expect(shown.accounts).toHaveCount(accounts.length);
  return {...shown, created};
}

async function withDollarsWorth(page: Page, inEuros: string | null) {
  await transformBankConnections(page, (connections) =>
    connections.map((connection) => ({
      ...connection,
      bankAccounts: connection.bankAccounts.map((account) =>
        account.currency === 'USD' ? {...account, currentBalanceInBaseCurrency: inEuros} : account,
      ),
    })),
  );
  const chosen = await page.request.put(`${API_URL}/reporting-currency`, {
    data: {currency: 'EUR'} satisfies ReportingCurrencyUpdateRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(chosen.ok()).toBe(true);
}

test('beside the list, each account has its share of the total, and opening one takes the place of the shares until it closes', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await withDollarsWorth(page, '100.00');
  const {mix, mixRows, mixBars, totalFigure, panel, closePanel, accounts} = await openAccounts(
    page,
    bankData,
    [current, savings, dollars],
  );

  await expect(totalFigure).toHaveText('€2,000.00');
  await expect(mixRows).toHaveText([
    /Example Savings65\.0%$/,
    /Example Current30\.0%$/,
    /Example Dollars5\.0%$/,
  ]);
  await expect(mix.getByTestId('account-bank-logo')).toHaveCount(3);
  const bars = await Promise.all((await mixBars.all()).map(boxOf));
  const filled = await Promise.all((await mixBars.locator('> span').all()).map(boxOf));
  for (const [index, share] of [0.65, 0.3, 0.05].entries()) {
    expect(bars[index]).toMatchObject({x: bars[0].x, width: bars[0].width});
    expect(filled[index].x).toBe(bars[0].x);
    expect(filled[index].width / bars[0].width).toBeCloseTo(share, 2);
  }
  await expectAccessible(page);

  await animationsSettled(mix);
  const listed = await Promise.all((await accounts.all()).map(boxOf));
  const row = mixRows.filter({hasText: 'Example Current'});
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('heading', {name: 'Example Current'})).toBeVisible();
  await expect(mix).toBeHidden();
  await animationsSettled(panel);
  expect(await Promise.all((await accounts.all()).map(boxOf))).toEqual(listed);

  await closePanel.click();
  await expect(panel).toBeHidden();
  await expect(row).toBeFocused();
  expect(await Promise.all((await accounts.all()).map(boxOf))).toEqual(listed);
});

test('with a balance below zero there is no bar, and each account has its amount instead of a share, hidden with every other amount and account number', async ({
  page,
  bankData,
}) => {
  await withDollarsWorth(page, '100.00');
  const {mixRows, mixBars} = await openAccounts(page, bankData, [
    {...current, alias: `Example ${EXAMPLE_IBAN}`, balance: '-40.00'},
    savings,
    dollars,
  ]);
  await expect(mixRows).toHaveText([
    /Example Savings€1,300\.00$/,
    /Example Dollars€100\.00$/,
    new RegExp(`Example ${EXAMPLE_IBAN}-€40\\.00$`),
  ]);
  await expect(mixBars).toHaveCount(0);

  await hideAmountsElsewhere(page);
  await expect(mixRows).toContainText(['••••', '••••', '••••']);
  await expectNoAmounts(page);
});

test('Back from the transactions of an account opened from the shares leads to its row there once it closes', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  const {mixRows, panel, closePanel, transactionsOf} = await openAccounts(page, bankData, [
    {
      ...current,
      transactionsFetchedThrough: daysAgo(0),
      transactions: [
        {amount: '-5.00', bookingDate: daysAgo(2), description: 'Example Shop'},
        {amount: '-7.00', bookingDate: daysAgo(40), description: 'Example Kiosk'},
      ],
    },
    savings,
  ]);
  const row = mixRows.filter({hasText: 'Example Current'});
  await row.click();
  await transactionsOf(panel).click();
  await expect(page.getByRole('heading', {name: 'Transactions', level: 1})).toBeVisible();
  await page.goBack();
  await expect(panel.getByRole('heading', {name: 'Example Current'})).toBeVisible();
  await closePanel.click();
  await expect(panel).toBeHidden();
  await expect(row).toBeFocused();
});

for (const {when, breaks} of [
  {when: 'offline', breaks: (page: Page) => page.context().setOffline(true)},
  {
    when: 'after a failed refresh',
    breaks: async (page: Page) => {
      await errorReply(page, `${API_URL}/bank-connections`);
      const failed = page.waitForResponse(
        (response) => response.url() === `${API_URL}/bank-connections` && response.status() === 500,
      );
      await reconnect(page);
      await failed;
    },
  },
])
  test(`${when}, the shares stay and open their account`, async ({page, bankData}) => {
    await page.setViewportSize({width: 1440, height: 900});
    const {mix, mixRows, panel, closePanel} = await openAccounts(page, bankData, [
      current,
      savings,
    ]);
    const shares = [/Example Savings68\.4%$/, /Example Current31\.6%$/];
    await expect(mixRows).toHaveText(shares);
    await breaks(page);
    await mixRows.first().click();
    await expect(panel.getByRole('heading', {name: 'Example Savings'})).toBeVisible();
    await closePanel.click();
    await expect(mix).toBeVisible();
    await expect(mixRows).toHaveText(shares);
  });

test('when only one account can be counted it has its amount, without a share or a bar, and the others stand below with the reason', async ({
  page,
  bankData,
}) => {
  await withDollarsWorth(page, null);
  const {mixRows, mixBars} = await openAccounts(page, bankData, [
    {...savings, balance: undefined},
    dollars,
    current,
  ]);
  await expect(mixRows).toHaveText([
    /Example Current€600\.00$/,
    /Example SavingsNo balance known—$/,
    /Example DollarsNot counted, because an exchange rate for USD is missing—$/,
  ]);
  await expect(mixBars).toHaveCount(0);
});

test('one shown account has no shares', async ({page, bankData}) => {
  const {mix, created} = await openAccounts(page, bankData, [current, savings]);
  await expect(mix).toBeVisible();
  const hidden = await page.request.patch(
    `${API_URL}/bank-connections/${created.connectionId}/accounts/${created.bankAccounts[1].id}`,
    {data: {isHidden: true} satisfies UpdateBankAccountRequest, headers: APP_ORIGIN_HEADERS},
  );
  expect(hidden.ok()).toBe(true);
  await page.reload();
  await expect(accountsPage(page).accounts).toHaveCount(1);
  await expect(mix).toBeHidden();
});

test('on a phone the shares stand under the banks, and closing an account opened there comes back to its row', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 600});
  const {mix, mixRows, accounts, panel} = await openAccounts(page, bankData, [current, savings]);
  const lastBankRow = await boxOf(accounts.last());
  expect((await boxOf(mix)).y).toBeGreaterThanOrEqual(lastBankRow.y + lastBankRow.height);

  const row = mixRows.last();
  await wheelIntoView(page, row);
  const scroller = pageScroller(page);
  await row.click();
  await expect(panel).toBeVisible();
  await animationsSettled(panel);
  const top = await scroller.evaluate((element) => element.scrollTop);
  expect(top).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(row).toBeFocused();
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(top);
});

test('while the accounts load, grey rows stand where the shares will', async ({page, bankData}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await bankData({bankName: BANK, accounts: [current, savings]});
  const release = await holdRequests(page, `${API_URL}/bank-connections`);
  try {
    await page.goto('/accounts');
    const {loading, mix, mixRows} = accountsPage(page);
    await expect(loading).toBeVisible();
    const bones = mix.locator('[data-bone-row]');
    await expect(bones).toHaveCount(2);
    const waiting = await Promise.all((await bones.all()).map(boxOf));
    release();
    await expect(mixRows).toHaveCount(2);
    expect(await Promise.all((await mixRows.all()).map(boxOf))).toEqual(waiting);
  } finally {
    release();
  }
});

test('after a visit with a balance below zero, the grey rows stand without a bar where the amounts will', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  const {loading, mix, mixRows} = await openAccounts(page, bankData, [
    {...current, balance: '-40.00'},
    savings,
  ]);
  await expect(mixRows).toHaveCount(2);
  await page.addInitScript(() => localStorage.removeItem('wisp-offline-cache'));
  const release = await holdRequests(page, `${API_URL}/bank-connections`);
  try {
    await page.reload();
    await expect(loading).toBeVisible();
    const bones = mix.locator('[data-bone-row]');
    await expect(bones).toHaveCount(2);
    const waiting = await Promise.all((await bones.all()).map(boxOf));
    release();
    await expect(mixRows).toHaveCount(2);
    expect(await Promise.all((await mixRows.all()).map(boxOf))).toEqual(waiting);
  } finally {
    release();
  }
});

test('an account opened from the shares and closed in a narrower window has its row in view', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 600});
  const {mixRows, panel} = await openAccounts(page, bankData, [current, savings]);
  const row = mixRows.last();
  await row.click();
  await expect(panel).toBeVisible();
  await page.setViewportSize({width: 390, height: 600});
  await animationsSettled(panel);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport();
});

test('an account opened from a row cut off at the top of the shares has that row whole once it closes', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 600});
  const {mixRows, panel, closePanel} = await openAccounts(
    page,
    bankData,
    Array.from({length: 20}, (_, index) => ({...current, alias: `Example ${index}`})),
  );
  await expect(mixRows).toHaveCount(20);
  const row = mixRows.nth(3);
  const top = await boxOf(mixRows.first());
  const {y, height} = await boxOf(row);
  const middle = top.x + top.width / 2;
  await page.mouse.move(middle, top.y + height);
  await page.mouse.wheel(0, y - top.y + height / 2);
  await expect.poll(async () => (await boxOf(row)).y).toBeLessThan(top.y - height / 4);
  expect((await boxOf(row)).y).toBeGreaterThan(top.y - (height * 3) / 4);
  await page.mouse.click(middle, top.y + height / 8);
  await expect(panel).toBeVisible();
  await closePanel.click();
  await expect(panel).toBeHidden();
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport({ratio: 1});
});

const LONG = 'Gezamenlijke huishoudrekening voor vaste lasten, boodschappen en vakanties';
const UNBROKEN = 'NL91ABNA0417164300NL91ABNA0417164300GB82WEST12345698765432';

for (const {width, theme} of [
  {width: 320, theme: 'dark'},
  {width: 390, theme: 'light'},
  {width: 1000, theme: 'dark'},
  {width: 1440, theme: 'light'},
] as const)
  test(`ten accounts with long names keep their shares whole at ${width}px in ${theme}, also with 150% text`, async ({
    page,
    bankData,
  }, testInfo) => {
    await page.setViewportSize({width, height: 900});
    await storeTheme(page, theme);
    const {mix, mixRows} = await openAccounts(
      page,
      bankData,
      Array.from({length: 10}, (_, index) => ({
        ...current,
        name: 'Example Holder',
        alias: `${index % 2 ? UNBROKEN : LONG} ${index}`,
        balance: (987_654_321 / 2 ** index).toFixed(2),
      })),
    );
    await expectTheme(page, theme);
    const check = async () => {
      await expect(mixRows).toHaveCount(10);
      for (const row of await mixRows.all()) await expectTextInside(row);
      expect(await brokenAmounts(mix)).toEqual([]);
      await expectNoHorizontalOverflow(page);
    };
    await check();
    await wheelIntoView(page, mixRows.last());
    await page.screenshot({path: testInfo.outputPath(`mix-${width}-${theme}.png`)});
    await atLargeText(page, async () => {
      await check();
      await page.screenshot({path: testInfo.outputPath(`mix-${width}-${theme}-large.png`)});
    });
  });
