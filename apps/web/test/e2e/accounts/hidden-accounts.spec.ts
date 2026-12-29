import type {TestBankAccountInput, UpdateBankAccountRequest} from '@wisp/contracts';

import {API_URL, accountsPage, expect, test} from '../../fixtures';
import {errorReply, holdRequests, mockBankRefresh} from '../../utils/api-mocks';
import {animationsSettled, boxOf, pageScroller, wheelIntoView, wheelPage} from '../../utils/layout';
import {sent} from '../../utils/sent-requests';

const BANK = 'Example Bank';
const checking: TestBankAccountInput = {
  name: 'Example Checking',
  cashAccountType: 'CACC',
  maskedIdentifier: 'NL** **** **** 1234',
  balance: '1234.56',
};
const savings: TestBankAccountInput = {
  name: 'Example Savings',
  cashAccountType: 'SVGS',
  maskedIdentifier: 'NL** **** **** 5678',
  balance: '100.44',
};

test.use({serviceWorkers: 'block'});

test.beforeEach(async ({page}) => {
  await mockBankRefresh(page);
});

test('hides an account from its panel with the total dropping, lists it under Hidden accounts, and shows it again', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData({
    bankName: BANK,
    accounts: [checking, {...savings, alias: 'Holiday savings'}],
  });
  const updates = sent(page, 'PATCH', /^\/bank-connections\/[^/]+\/accounts\/[^/]+$/);
  await page.goto(`/accounts?accountId=${bankAccounts[1].id}`);
  const accounts = accountsPage(page);
  const {panel} = accounts;
  await expect(panel.getByRole('heading', {name: 'Holiday savings'})).toBeVisible();
  await expect(accounts.totalFigure).toHaveText('€1,335.00');

  await expect(accounts.hideSwitch).not.toBeChecked();
  await errorReply(page, `${API_URL}/bank-connections/*/accounts/*`, {method: 'PATCH', times: 1});
  await accounts.hideSwitch.click();
  await expect(panel.getByRole('alert')).toHaveText("Couldn't hide it. Try again.");
  await expect(accounts.hideSwitch).not.toBeChecked();
  await expect(accounts.hideSwitch).toBeFocused();
  await accounts.hideSwitch.click();
  await expect(accounts.hideSwitch).toBeChecked();
  await expect(panel.getByRole('alert')).toBeEmpty();
  expect(updates).toEqual([
    {isHidden: true},
    {isHidden: true},
  ] satisfies UpdateBankAccountRequest[]);
  await expect(accounts.totalFigure).toHaveText('€1,234.56');
  await expect(accounts.hiddenList.getByRole('button', {name: /^Holiday savings/})).toBeVisible();
  await expect(accounts.account('Holiday savings')).toHaveCount(1);

  await accounts.hideSwitch.click();
  await expect(accounts.hideSwitch).not.toBeChecked();
  await expect(accounts.hiddenAccounts).toHaveCount(0);
  await expect(accounts.totalFigure).toHaveText('€1,335.00');
  expect(updates[updates.length - 1]).toEqual({isHidden: false});
});

test('the switch that hides an account keeps what is below it in place while offline and while saving', async ({
  page,
  context,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const {bankAccounts} = await bankData({bankName: BANK, accounts: [checking, savings]});
  await page.goto(`/accounts?accountId=${bankAccounts[1].id}`);
  const accounts = accountsPage(page);
  const {panel} = accounts;
  await expect(panel.getByText('No transactions yet', {exact: true})).toBeVisible();
  await wheelIntoView(page, accounts.hideSwitch);
  await animationsSettled(panel);
  const below = panel.getByRole('button', {name: `Remove ${BANK}`});
  const fromSwitch = async () => (await boxOf(below)).y - (await boxOf(accounts.hideSwitch)).y;
  const distance = await fromSwitch();
  await context.setOffline(true);
  await expect(accounts.hideSwitch).toHaveAccessibleDescription(/Connect to save/);
  expect(await fromSwitch()).toBeCloseTo(distance, 1);
  await context.setOffline(false);
  await expect(accounts.hideSwitch).toBeEnabled();
  const release = await holdRequests(page, `${API_URL}/bank-connections/*/accounts/*`, {
    method: 'PATCH',
    times: 1,
  });
  try {
    await accounts.hideSwitch.click();
    await expect(accounts.hideSwitch).toHaveAccessibleDescription('Saving…');
    expect(await fromSwitch()).toBeCloseTo(distance, 1);
  } finally {
    release();
  }
  await expect(accounts.hideSwitch).toBeChecked();
  expect(await fromSwitch()).toBeCloseTo(distance, 1);
});

test('a hidden account opens under Hidden accounts, and closing it focuses its row, or the list it is in once that is folded', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData({
    bankName: BANK,
    accounts: [checking, {...savings, hidden: true}],
  });
  await page.goto(`/accounts?accountId=${bankAccounts[1].id}`);
  const accounts = accountsPage(page);
  const {panel} = accounts;
  const hiddenRow = accounts.hiddenList.getByRole('button', {name: /^Example Savings/});
  await expect(panel.getByRole('heading', {name: 'Example Savings'})).toBeVisible();
  await expect(hiddenRow).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(hiddenRow).toBeFocused();

  await hiddenRow.click();
  await expect(page).toHaveURL(/\/accounts\?accountId=/);
  await expect(panel.locator('[data-layer=panel]')).toHaveCSS('transition-property', /opacity/);
  await accounts.hiddenAccounts.click();
  await expect(hiddenRow).toHaveCount(0);
  await accounts.closePanel.click();
  await expect(panel).toHaveCount(0);
  await expect(accounts.hiddenAccounts).toBeFocused();
});

test('closing an account that was hidden from its details focuses the row now in its old place without moving the page, and after Forward the folded list it is in', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 600});
  const names = Array.from(
    {length: 12},
    (_, index) => `Example ${String.fromCharCode(65 + index)}`,
  );
  await bankData({bankName: BANK, accounts: names.map((name) => ({...checking, name}))});
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  await wheelIntoView(page, accounts.account(names[0]));
  await accounts.account(names[0]).click();
  await animationsSettled(accounts.panel);
  await accounts.hideSwitch.click();
  await expect(accounts.hiddenList.getByRole('listitem')).toHaveCount(1);
  const next = accounts.account(names[1]);
  await animationsSettled(accounts.main);
  const {y} = await boxOf(next);
  await accounts.closePanel.click();
  await expect(accounts.panel).toHaveCount(0);
  await expect(next).toBeFocused();
  await expect(next).toBeInViewport({ratio: 1});
  expect(Math.abs((await boxOf(next)).y - y)).toBeLessThan(1);

  await page.goForward();
  await expect(accounts.panel.getByRole('heading', {name: names[0]})).toBeVisible();
  await expect(accounts.hiddenList).toBeVisible();
  await accounts.hiddenAccounts.click();
  await expect(accounts.hiddenList).toHaveCount(0);
  const partlyUnderEdge = 600 - 12;
  const folded = accounts.hiddenAccounts;
  await wheelPage(pageScroller(page), (await boxOf(folded)).y - partlyUnderEdge);
  await expect
    .poll(async () => Math.abs((await boxOf(folded)).y - partlyUnderEdge))
    .toBeLessThan(2);
  const place = (await boxOf(folded)).y;
  await animationsSettled(accounts.panel);
  await accounts.closePanel.click();
  await expect(accounts.panel).toHaveCount(0);
  await expect(folded).toBeFocused();
  expect(Math.abs((await boxOf(folded)).y - place)).toBeLessThan(1);
});
