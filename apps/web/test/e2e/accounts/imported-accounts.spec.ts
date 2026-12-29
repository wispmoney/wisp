import type {Page} from '@playwright/test';
import type {
  BankLogo,
  TestBankAccountInput,
  TestBankDataRequest,
  TestBankDataResponse,
  UpdateBankAccountRequest,
} from '@wisp/contracts';
import {format, subDays} from 'date-fns';

import {shortDate} from '../../../src/features/banking/utils/account-freshness';
import {API_URL, APP_ORIGIN_HEADERS, accountsPage, addDataPage, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {fulfillError, holdRequests, mockApi, mockBankRefresh} from '../../utils/api-mocks';
import {mockBankLogos} from '../../utils/bank-connections';
import {expectEscapeClears} from '../../utils/keyboard';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  heightsOf,
  setTextSize,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';

const BANK = 'Example Bank';
const LOGO_URL = 'https://enablebanking.com/brands/NL/Example-Bank/';
const ING_LOGO_URL = 'https://enablebanking.com/brands/NL/ING/';
const day = (daysAgo: number) => format(subDays(new Date(), daysAgo), 'yyyy-MM-dd');
const shortDay = (daysAgo: number) => shortDate(day(daysAgo));

const checking: TestBankAccountInput = {
  name: 'Example Checking',
  cashAccountType: 'CACC',
  maskedIdentifier: 'NL** **** **** 1234',
  balance: '1234.56',
};

async function patchAccount(page: Page, connectionId: string, accountId: string, body: object) {
  const response = await page.request.patch(
    `${API_URL}/bank-connections/${connectionId}/accounts/${accountId}`,
    {data: body satisfies UpdateBankAccountRequest, headers: APP_ORIGIN_HEADERS},
  );
  expect(response.ok()).toBe(true);
}

test.use({serviceWorkers: 'block'});

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;

async function importedAccounts(page: Page, bankData: BankData, otherOld: string[] = []) {
  await mockBankRefresh(page);
  await mockBankLogos(page, [
    {name: 'ING', country: 'NL', logoUrl: ING_LOGO_URL},
    {name: BANK, country: 'NL', logoUrl: LOGO_URL},
  ]);
  await mockApi<BankLogo>(page, `${API_URL}/bank-connections/aspsps/logos/**`, {url: LOGO_URL});
  await bankData({
    bankName: BANK,
    syncedAt: new Date(Date.now() - 150 * 60_000).toISOString(),
    accounts: [checking],
  });
  const imported = (name: string, coveredDaysAgo: number): TestBankAccountInput => ({
    name,
    transactionsFetchedThrough: day(coveredDaysAgo),
    transactions: [{amount: '-5.00', bookingDate: day(coveredDaysAgo + 20)}],
  });
  const files = await bankData({
    statementFiles: true,
    accounts: [
      imported('Example Card', 400),
      imported('Example Wallet', 40),
      imported('Example Pocket', 5),
      ...otherOld.map((name) => imported(name, 60)),
    ],
  });
  const [card, wallet, pocket, ...others] = files.bankAccounts;
  await patchAccount(page, files.connectionId, card.id, {bankName: 'example bank'});
  for (const {id} of [wallet, ...others])
    await patchAccount(page, files.connectionId, id, {bankName: 'ING'});
  return {pocketId: pocket.id};
}

test('lists imported accounts under their bank or Unknown bank, says how far an old one runs, and offers to add a newer statement where nothing syncs', async ({
  page,
  bankData,
}) => {
  await importedAccounts(page, bankData, ['Example Purse']);
  await page.goto('/accounts');

  const accounts = accountsPage(page);
  const example = accounts.bank(BANK);
  await expect(example.getByText(/Synced|No updates/)).toHaveCount(0);
  await expect(example.getByRole('listitem')).toHaveCount(2);
  await expect(accounts.account('Example Card')).toContainText(`Imported · up to ${shortDay(400)}`);
  await expect(example.getByText(/nothing after/i)).toHaveCount(0);
  await expect(example.getByRole('button', {name: 'Add a newer statement'})).toHaveCount(0);
  const ing = accounts.bank('ING');
  await expect(
    accounts.account('Example Wallet').getByTestId('account-bank-logo').locator('img:visible'),
  ).toHaveAttribute('src', ING_LOGO_URL);
  const oldLines = [
    `Example Purse · nothing after ${shortDay(60)}`,
    `Example Wallet · nothing after ${shortDay(40)}`,
  ];
  await expect(ing.getByText(/up to/)).toHaveCount(0);
  const addNewer = (line: string) =>
    ing.getByRole('button', {name: 'Add a newer statement', description: line});
  await expect(ing.getByText(/nothing after/i)).toHaveCount(oldLines.length);
  for (const line of oldLines) {
    await expect(ing.getByText(line)).toBeVisible();
    await expect(addNewer(line)).toBeVisible();
  }
  const unknownBank = accounts.bank('Unknown bank');
  await expect(accounts.account('Example Pocket')).toContainText('Imported');
  await expect(unknownBank.getByText(/nothing after/i)).toHaveCount(0);
  await expect(accounts.banks.last()).toHaveAccessibleName('Unknown bank');
  await expect(accounts.attention).toHaveCount(0);

  await addNewer(oldLines[1]).click();
  await expect(addDataPage(page).heading('Find your bank')).toBeFocused();
  await addDataPage(page).root.getByRole('button', {name: 'Accounts', exact: true}).click();
  await expect(addNewer(oldLines[1])).toBeFocused();
});

test('an opened account says how far its statements run only once that is known', async ({
  page,
  bankData,
}) => {
  await importedAccounts(page, bankData);
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  await accounts.account('Example Wallet').click();
  await expect(accounts.property('Status')).toContainText('Up to');
  const release = await holdRequests(page, '**/bank-connections/coverage?**');
  try {
    await page.reload();
    await expect(accounts.property('Type')).toBeVisible();
    await expect(accounts.property('Status')).toHaveText('');
    release();
    await expect(accounts.property('Status')).toContainText('Up to');
  } finally {
    release();
  }
});

test('the action for an old imported account stands beside its words on a computer, and whole below them on a phone', async ({
  page,
  bankData,
}) => {
  const longName = 'Example Purse for shared household costs';
  await importedAccounts(page, bankData, [longName]);
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto('/accounts');
  const ing = accountsPage(page).bank('ING');
  const lines = [longName, 'Example Wallet'].map((name) => {
    const words = ing.getByText(`${name} · nothing after`);
    return {words, action: words.locator('xpath=ancestor::*[.//button][1]').getByRole('button')};
  });
  const middleOf = ({y, height}: {y: number; height: number}) => y + height / 2;
  for (const {words, action} of lines)
    expect(middleOf(await boxOf(action))).toBeCloseTo(middleOf(await boxOf(words)), 0);

  for (const {width, text, mayStartEarlier} of [
    {width: 390, text: 100, mayStartEarlier: 0.5},
    {width: 320, text: 100, mayStartEarlier: 0.5},
    {width: 320, text: 150, mayStartEarlier: 51},
  ]) {
    await page.setViewportSize({width, height: 900});
    await setTextSize(page, `${text}%`);
    for (const {words, action} of lines) {
      const [wordsBox, box] = [await boxOf(words), await boxOf(action)];
      const {x} = await boxOf(action.locator('svg'));
      expect(box.y, `${width}px, ${text}%`).toBeGreaterThanOrEqual(wordsBox.y + wordsBox.height);
      expect(Math.abs(wordsBox.x - x)).toBeLessThanOrEqual(mayStartEarlier);
      expect(box.height, 'its label stays on one line').toBeLessThan(60);
    }
    await expectNoHorizontalOverflow(page);
  }
});

test('an account’s details say on one line how far its statements run, in the attention colour once that is long ago', async ({
  page,
  bankData,
}) => {
  await importedAccounts(page, bankData);
  await page.setViewportSize({width: 1480, height: 900});
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  const titleRows: number[] = [];
  for (const [name, status, colour] of [
    ['Example Pocket', `Up to ${shortDay(5)}`, 'ink'],
    ['Example Wallet', `Up to ${shortDay(40)}`, 'attention'],
  ] as const) {
    await accounts.account(name).click();
    await expect(accounts.property('Status')).toHaveText(status);
    await expect(accounts.property('Status').getByText(/^Up to/)).toHaveCSS(
      'color',
      await themeColour(page, colour),
    );
    await animationsSettled(accounts.panel);
    expect(new Set(await heightsOf(accounts.panel.locator('dl'))).size).toBe(1);
    const newer = accounts.panel.getByRole('button', {name: 'Add a newer statement'});
    await expect(newer).toHaveAttribute('data-variant', 'text');
    titleRows.push(...(await heightsOf(newer.locator('xpath=../..'))));
    await accounts.closePanel.click();
    await expect(accounts.panel).toBeHidden();
  }
  expect(new Set(titleRows).size).toBe(1);
});

test('changes an imported account’s bank from its panel, which moves it under that bank', async ({
  page,
  bankData,
}) => {
  const {pocketId} = await importedAccounts(page, bankData);
  await page.goto(`/accounts?accountId=${pocketId}`);
  const accounts = accountsPage(page);
  const ing = accounts.bank('ING');
  const staleLine = ing.getByText(`Example Wallet · nothing after ${shortDay(40)}`);
  await expect(accounts.panel).toContainText('Unknown bank');
  const bank = accounts.edit('Bank');
  await expect(bank).toHaveText('BankChoose a bank');
  await bank.click();
  const choices = accounts.panel.getByRole('option');
  const choice = (name: string) => accounts.panel.getByRole('option', {name, exact: true});
  await expect(choices).toHaveCount(2);
  await expect(choice(BANK).locator('img:visible')).toHaveAttribute('src', LOGO_URL);
  await expect(choice('ING').locator('img:visible')).toHaveAttribute('src', ING_LOGO_URL);
  const note = page.getByText(
    'Files you import into this account later need to come from this bank.',
  );
  await expect(note).toBeVisible();
  await accounts.findBank.fill('Example Savings Bank');
  await expect(accounts.panel).toContainText(
    'No bank called "Example Savings Bank"Use the name you typed, or try another word.',
  );
  await accounts.panel.getByRole('button', {name: 'Use "Example Savings Bank"'}).click();
  await expect(bank).toHaveText('BankExample Savings Bank');
  await expect(bank).toBeFocused();
  await expect(
    accounts.bank('Example Savings Bank').getByRole('button', {name: /^Example Pocket/}),
  ).toBeVisible();
  await expect(accounts.bank('Unknown bank')).toHaveCount(0);

  await bank.click();
  await choice('ING').click();
  await expect(ing.getByRole('button', {name: /^Example Pocket/})).toBeVisible();
  await expect(staleLine).toBeVisible();
  await expect(ing.getByRole('button', {name: 'Add a newer statement'})).toBeVisible();
  await expectAccessible(page);
});

test('finds a bank whatever its spaces and capitals, clears the search with Escape, says why its list is off while offline, and tries a typed bank again in the same place', async ({
  page,
  context,
  bankData,
}) => {
  const {pocketId} = await importedAccounts(page, bankData);
  await page.goto(`/accounts?accountId=${pocketId}`);
  const accounts = accountsPage(page);
  const {panel, findBank} = accounts;
  const use = panel.getByRole('button', {name: 'Use "Example Savings Bank"'});
  const note = panel.getByText('Files you import into this account later need to come from');
  await accounts.edit('Bank').click();
  await animationsSettled(panel);
  const search = await boxOf(findBank);
  await context.setOffline(true);
  await expect(panel.getByRole('status').filter({hasText: 'Connect to save'})).toBeVisible();
  expect(await boxOf(findBank)).toEqual(search);
  await context.setOffline(false);
  await findBank.fill('example  bank');
  await expect(panel.getByRole('option')).toHaveText([BANK]);
  await expectEscapeClears(findBank);

  await findBank.fill('Example Savings Bank');
  await context.setOffline(true);
  await expect(use).toBeDisabled();
  await context.setOffline(false);
  await expect(use).toBeEnabled();

  const release = await holdRequests(page, `${API_URL}/bank-connections/*/accounts/*`, {
    method: 'PATCH',
    times: 1,
    then: (route) => fulfillError(route, 500),
  });
  const {y} = await boxOf(note);
  try {
    await findBank.press('Enter');
    await expect.poll(() => release.held.length).toBe(1);
  } finally {
    release();
  }
  await expect(
    panel.getByRole('alert').filter({hasText: /Couldn't change the bank/}),
  ).toBeVisible();
  expect((await boxOf(note)).y).toBe(y);
  const again = panel.getByRole('button', {name: 'Try again'});
  expect((await boxOf(again)).y).toBeGreaterThan(y);
  await again.click();
  await expect(accounts.edit('Bank')).toHaveText('BankExample Savings Bank');
});
