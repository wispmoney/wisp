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
import {holdRequests, mockBankRefresh, transformBankConnections} from '../../utils/api-mocks';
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
  const {mix, mixRows, totalFigure, panel, closePanel, accounts} = await openAccounts(
    page,
    bankData,
    [current, savings, dollars],
  );

  await expect(totalFigure).toHaveText('€2,000.00');
  await expect(mixRows).toHaveText([
    /^Example Savings65\.0%$/,
    /^Example Current30\.0%$/,
    /^Example Dollars5\.0%$/,
  ]);
  await expectAccessible(page);

  await animationsSettled(mix);
  const listed = await Promise.all((await accounts.all()).map(boxOf));
  const row = mixRows.filter({hasText: 'Example Current'});
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('heading', {name: 'Example Current'})).toBeVisible();
  await expect(mix).toBeHidden();
  expect(await Promise.all((await accounts.all()).map(boxOf))).toEqual(listed);

  await closePanel.click();
  await expect(panel).toBeHidden();
  await expect(row).toBeFocused();
  expect(await Promise.all((await accounts.all()).map(boxOf))).toEqual(listed);
});

test('with a balance below zero, each account has its amount in the main currency instead of a share', async ({
  page,
  bankData,
}) => {
  await withDollarsWorth(page, '100.00');
  const {mixRows} = await openAccounts(page, bankData, [
    {...current, balance: '-40.00'},
    savings,
    dollars,
  ]);
  await expect(mixRows).toHaveText([
    /^Example Savings€1,300\.00$/,
    /^Example Dollars€100\.00$/,
    /^Example Current-€40\.00$/,
  ]);
});

test('accounts without a balance or an exchange rate stand last with the reason', async ({
  page,
  bankData,
}) => {
  await withDollarsWorth(page, null);
  const {mixRows} = await openAccounts(page, bankData, [
    {...savings, balance: undefined},
    dollars,
    current,
  ]);
  await expect(mixRows).toHaveText([
    /^Example Current100\.0%$/,
    /^Example SavingsNo balance known—$/,
    /^Example DollarsNot counted, because an exchange rate for USD is missing—$/,
  ]);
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
