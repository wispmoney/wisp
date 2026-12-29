import type {Page} from '@playwright/test';

import {HOME_NOW, homeBankData, paid, withIban, withIbans} from '../../data/home-bank-data.data';
import {fetchedThrough, onDay, payments} from '../../data/recurring-bank-data.data';
import {
  accountsPage,
  expect,
  statementImport,
  test,
  transactionDetails,
  transactionRow,
} from '../../fixtures';
import {filterPanel} from '../../parts/filter-panel';
import {transactionList} from '../../parts/transaction-list';
import {errorReply, holdRequests} from '../../utils/api-mocks';
import {
  expectNoAmounts,
  hideAmountsElsewhere,
  setAmountsHidden,
  showAmountsElsewhere,
} from '../../utils/hidden-amounts';
import {boxOf, expectLoaded, layoutShifts} from '../../utils/layout';
import {sent} from '../../utils/sent-requests';
import {EXAMPLE_IBAN, camt053, statementFile} from '../../utils/statement-files';
import {toasts} from '../../utils/toasts';
import {chooseCategory} from '../../utils/transaction-details';
import {type BankData, merchantIdOf} from '../../utils/trends';
import {cancelSwitch, detail, openSeries} from '../../utils/upcoming';

const NUMBER = '0417164300';
const WRITTEN = /[€$£]\s?\d/;

const recordAmounts = (page: Page) =>
  page.addInitScript((source) => {
    const seen: string[] = [];
    Object.assign(window, {amountsSeen: seen});
    const written = new RegExp(source);
    new MutationObserver(() => {
      for (const part of document.body?.children ?? []) {
        const isFrame = part.id === 'opening';
        const text = isFrame ? (part as HTMLElement).innerText : part.textContent;
        const [amount] = text.match(written) ?? [];
        if (amount) seen.push(amount);
      }
    }).observe(document, {childList: true, subtree: true, characterData: true});
  }, WRITTEN.source);

test('hiding amounts changes another open tab where it stands, and a reload never shows one', async ({
  page,
  context,
  bankData,
}) => {
  const bank = homeBankData();
  const [account, ...rest] = bank.accounts;
  await bankData({...bank, accounts: [{...account, alias: NUMBER}, ...rest]});
  await context.clock.setFixedTime(HOME_NOW);
  const other = await context.newPage();
  await other.setViewportSize({width: 1000, height: 500});
  await other.goto('/');
  const main = other.getByRole('main');
  await expect(main).toContainText(WRITTEN);
  await expect(main).toContainText(NUMBER);
  await expectLoaded(other);
  await other.mouse.move(400, 400);
  await other.mouse.wheel(0, 200);
  const scroller = other.locator('[data-page-scroller]');
  const scrolled = () => scroller.evaluate(({scrollTop}) => scrollTop);
  await expect.poll(scrolled).toBe(200);

  await page.goto('/settings/preferences');
  const hide = page.getByRole('switch', {name: 'Hide amounts'});
  await expect(hide).not.toBeChecked();
  await hide.click();
  await expect(hide).toBeChecked();

  await expect(main).toContainText('€••••');
  await expect(main).toContainText('••4300');
  await expect(main).not.toContainText(NUMBER);
  await expectNoAmounts(other);
  expect(await scrolled()).toBe(200);

  await recordAmounts(other);
  await other.reload();
  await expect(main).toContainText('€••••');
  await expectNoAmounts(other);
  expect(await other.evaluate(() => Reflect.get(window, 'amountsSeen') as string[])).toEqual([]);

  await hide.click();
  await expect(main).toContainText(WRITTEN);
});

test('no amount shows in what opens over a page while amounts are hidden', async ({
  page,
  bankData,
}) => {
  await bankData(homeBankData());
  await page.clock.setFixedTime(HOME_NOW);
  await setAmountsHidden(page);

  await page.goto('/');
  await page.getByRole('button', {name: 'Day by day'}).first().click();
  await expect(page.getByRole('table').first()).toBeVisible();
  await expectNoAmounts(page);

  await page.goto('/upcoming');
  await openSeries(page, 'Example Housing');
  await expect(detail(page).getByRole('term').filter({hasText: 'Per year'})).toBeVisible();
  await expectNoAmounts(page);

  await page.goto('/transactions');
  await page
    .getByRole('button', {name: /^Example Housing/})
    .first()
    .click();
  const details = transactionDetails(page).root;
  await expect(details).toBeVisible();
  await expectLoaded(details);
  await expectNoAmounts(page);
});

test('a tab that is still starting follows a choice made in another tab', async ({
  page,
  context,
  bankData,
}) => {
  await bankData(homeBankData());
  await context.clock.setFixedTime(HOME_NOW);
  await page.goto('/settings/preferences');
  const hide = page.getByRole('switch', {name: 'Hide amounts'});
  await expect(hide).not.toBeChecked();
  const starting = await context.newPage();
  const release = await holdRequests(starting, '**/assets/routes-*.js');
  try {
    await starting.goto('/', {waitUntil: 'commit'});
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    await hide.click();
    await expect(hide).toBeChecked();
  } finally {
    release();
  }
  await expect(starting.getByRole('main')).toContainText('€••••');
  await expectNoAmounts(starting);
});

test("a merchant's filter, chip and bank details show only the end of an account number in the bank's own text", async ({
  page,
  bankData,
}) => {
  await bankData(
    withIbans(
      fetchedThrough('2026-11-05', [paid('2026-11-02', '-35.00', 'Example Bookshop', 'SHOPPING')]),
    ),
  );
  await page.clock.setFixedTime(HOME_NOW);
  await setAmountsHidden(page);
  const shown = 'Example Bookshop ••4300';
  await page.goto(
    `/transactions?merchantGroup=${await merchantIdOf(page, withIban('Example Bookshop'))}`,
  );
  await expect(transactionList(page).chips).toHaveText([shown]);
  await filterPanel(page).trigger.click();
  await expect(filterPanel(page).facet('Merchant')).toHaveText(`Merchant${shown}`);
  await expectNoAmounts(page);
  await filterPanel(page).close();

  await transactionRow(page, shown).open.click();
  const details = transactionDetails(page);
  await details.bankDetails.click();
  await expect(details.bankFact('Payment reference')).toHaveText('Example reference ••4300');
  await expectNoAmounts(page);
});

async function joinedPayments(page: Page, bankData: BankData) {
  await bankData(
    fetchedThrough('2026-10-15', [
      ...payments(
        withIban('Example Motion'),
        'HEALTH',
        onDay(['2026-01', '2026-02', '2026-03'], 11).map((date) => [date, '-24.00']),
      ),
      ...payments(
        `${withIban('Example Motion')} Exampletown`,
        'HEALTH',
        onDay(['2026-07', '2026-08', '2026-09', '2026-10'], 12).map((date) => [date, '-25.00']),
      ),
    ]),
  );
  await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
}

const joinedSwitch = (page: Page, older: string) =>
  detail(page).getByRole('switch', {name: `Count ${older} as the same payment`});

test('Accounts hides its totals, balances, lines and tables, and a balance below zero shows no minus', async ({
  page,
  bankData,
}) => {
  const payments = [
    paid('2026-08-03', '-20.00', 'Example Shop', 'SHOPPING'),
    paid('2026-10-03', '-30.00', 'Example Shop', 'SHOPPING'),
  ];
  const account = {transactionsFetchedThrough: '2026-11-05', transactions: payments};
  await bankData(
    withIbans({
      bankName: 'Example Bank',
      syncedAt: '2026-11-05T09:00:00.000Z',
      accounts: [
        {...account, alias: 'Example Checking', balance: '1000.00'},
        {...account, alias: 'Example Card', balance: '-250.00'},
      ],
    }),
  );
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/accounts');
  const {total, panel, ...accounts} = accountsPage(page);
  const headerTotal = page.getByTestId('accounts-header-total');
  const card = accounts.account('Example Card');
  await expect(accounts.totalFigure).toHaveText('€750.00');
  await expect(headerTotal).toHaveAttribute('data-total', '€750.00');
  await expect(card).toContainText('-€250.00');
  await expect(accounts.balanceNote(total)).toHaveText(/^€\d.* less than on [^€]+$/);

  await hideAmountsElsewhere(page);
  await expect(headerTotal).toHaveAttribute('data-total', '€••••');
  await expect(card).toHaveText(/Example Card ••4300.*[^-]€••••$/);
  await expect(accounts.balanceNote(total)).toHaveText(/^Less than on /);
  await expectNoAmounts(page);

  const line = accounts.balanceLine(total);
  await line.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(line).toHaveAttribute('aria-valuetext', /, amount hidden$/);
  await expect(accounts.readLabel(total)).toHaveText(/^Total balance on /);
  await expectNoAmounts(page);
  await accounts.openTable(total).click();
  await expect(accounts.balanceTable).toContainText('€••••');
  await expectNoAmounts(page);
  await page.keyboard.press('Escape');

  await card.click();
  await expect(accounts.panelBalance).toHaveText('€••••');
  await expect(accounts.balanceNote(panel)).toHaveText(/^Less than on /);
  await expect(accounts.transactionsOf(panel)).toBeVisible();
  await expectNoAmounts(page);
});

test('quick search shows no amount and only the end of an account number, also when another tab hides amounts while it is open', async ({
  page,
  bankData,
}) => {
  await bankData(
    withIbans(
      fetchedThrough('2026-11-05', [paid('2026-11-02', '-35.00', 'Example Bookshop', 'SHOPPING')]),
    ),
  );
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', {level: 1})).toBeVisible();
  await page.keyboard.press('/');
  const search = page.getByRole('dialog', {name: 'Search'});
  await search.getByRole('searchbox').fill('Bookshop');
  const merchant = search.getByRole('group', {name: 'Merchants'}).getByRole('link');
  await expect(merchant).toContainText(withIban('Example Bookshop'));
  await expect(search).toContainText('€35.00');
  await hideAmountsElsewhere(page);
  await expect(merchant).toContainText('Example Bookshop ••4300');
  await expectNoAmounts(page);
});

test('linking, unlinking and cancelling a recurring payment say only the end of an account number in its names', async ({
  page,
  bankData,
}) => {
  await setAmountsHidden(page);
  await joinedPayments(page, bankData);
  await page.goto('/upcoming');
  await openSeries(page, 'Example Motion ••4300 Exampletown');
  const joined = joinedSwitch(page, 'Example Motion ••4300');
  await joined.click();
  await expect(toasts(page)).toContainText('Kept apart from Example Motion ••4300.');
  await expectNoAmounts(page);
  await joined.click();
  await expect(toasts(page)).toContainText('Counted with Example Motion ••4300 again.');
  await expectNoAmounts(page);
  await cancelSwitch(page).click();
  await expect(toasts(page)).toContainText(
    'Example Motion ••4300 Exampletown is marked as cancelled.',
  );
  await expectNoAmounts(page);
});

test('a notice that stands goes, and a failure that stands shows only the end of an account number, once another tab hides amounts', async ({
  page,
  bankData,
}) => {
  await joinedPayments(page, bankData);
  await page.goto('/upcoming');
  await openSeries(page, `${withIban('Example Motion')} Exampletown`);
  let failing = true;
  await errorReply(page, /\/recurring-series\/[^/]+\/continuation/, {when: () => failing});
  await joinedSwitch(page, withIban('Example Motion')).click();
  const alert = detail(page).getByRole('alert').filter({hasText: /./});
  await expect(alert).toHaveText(
    `Couldn't keep it apart from ${withIban('Example Motion')}. Try again.`,
  );
  await hideAmountsElsewhere(page);
  await expect(alert).toHaveText("Couldn't keep it apart from Example Motion ••4300. Try again.");
  await expectNoAmounts(page);

  failing = false;
  await showAmountsElsewhere(page);
  await joinedSwitch(page, withIban('Example Motion')).click();
  await expect(toasts(page)).toContainText(`Kept apart from ${withIban('Example Motion')}.`);
  await hideAmountsElsewhere(page);
  await expect(toasts(page)).toBeHidden();
  await expectNoAmounts(page);
});

test('the rows of Transactions show and hide amounts and account numbers with another tab', async ({
  page,
  bankData,
}) => {
  await bankData(
    withIbans(
      fetchedThrough('2026-11-05', [paid('2026-11-02', '-35.00', 'Example Bookshop', 'SHOPPING')]),
    ),
  );
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/transactions');
  const row = transactionList(page).rows.filter({hasText: 'Example Bookshop'});
  await expect(row).toContainText('€35.00');
  await hideAmountsElsewhere(page);
  await expect(row).toContainText('Example Bookshop ••4300');
  await expectNoAmounts(page);

  await page.reload();
  await expect(row).toContainText('Example Bookshop ••4300');
  await showAmountsElsewhere(page);
  await expect(row).toContainText('€35.00');
  await expect(row).toContainText(withIban('Example Bookshop'));
});

test("a merchant's first payment names it with only the end of its account number", async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(
    withIbans(
      fetchedThrough('2026-11-05', [paid('2026-11-02', '-35.00', 'Example Bookshop', 'SHOPPING')]),
    ),
  );
  await setAmountsHidden(page);
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  await expect(transactionDetails(page).around).toContainText(
    'First payment to Example Bookshop ••4300.',
  );
  await expectNoAmounts(page);
});

test("a transaction's details hide the amounts around it, in its bank details and in the effect of a new category", async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(
    withIbans(
      fetchedThrough(
        '2026-11-05',
        payments(
          'Example Motion',
          'HEALTH',
          [
            ['2026-10-29', '-12.99'],
            ['2026-09-29', '-11.49'],
            ['2026-08-29', '-12.99'],
            ['2026-07-29', '-12.99'],
            ['2026-06-29', '-12.99'],
          ],
          {instructedAmount: '15.00', instructedCurrency: 'USD'},
        ),
      ),
    ),
  );
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await expect(details.aroundRows.first()).toContainText('€1.50 more than before');
  await expect(details.merchant).toContainText(withIban('Example Motion'));
  await details.bankDetails.click();
  await expect(details.bankFact('Original amount')).toHaveText('15.00 USD');

  await hideAmountsElsewhere(page);
  await expect(details.amount).toHaveText('-€••••');
  await expect(details.aroundRows).toHaveText([
    '29 OctThis one · More than before-€••••Original amount -$••••',
    '29 SepLess than before-€••••Original amount -$••••',
    '29 Aug-€••••Original amount -$••••',
  ]);
  await expect(details.merchant).toContainText('Example Motion ••4300');
  await expect(details.bankFact('Original amount')).toHaveText('•••• USD');
  await expectNoAmounts(page);

  await chooseCategory(page, 'Groceries');
  await expect(details.effect).toContainText('€•••• becomes €••••');
  await expect(details.similar).toContainText('-€••••');
  await expectNoAmounts(page);
});

test('an account named after its number keeps that name while amounts are hidden: its field shows it only while edited, and an import renames nothing', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData({
    bankName: 'Example Bank',
    accounts: [{alias: NUMBER, iban: EXAMPLE_IBAN, balance: '100.00'}],
  });
  await setAmountsHidden(page);
  const renames: unknown[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && /\/bank-connections\/[^/]+\/accounts\//.test(request.url()))
      renames.push(request.postDataJSON());
  });
  await page.goto(`/accounts?accountId=${bankAccounts[0].id}`);
  const accounts = accountsPage(page);
  await accounts.edit('Name').click();
  const name = accounts.accountName;
  await expect(name).toHaveValue('••4300');
  await name.click();
  await expect(name).toHaveValue(NUMBER);
  await name.press('Tab');
  await expect(name).toHaveValue('••4300');

  await page.goto('/accounts');
  const files = statementImport(page);
  await files.open();
  await files.fileInput.setInputFiles(
    statementFile(
      'statement.xml',
      camt053({entries: [{amount: '-12.50', day: '2026-10-02', info: 'Example Shop'}]}),
    ),
  );
  const found = files.foundAccounts.getByRole('textbox', {name: 'Account name'});
  await expect(found).toHaveValue('••4300');
  await found.click();
  await expect(found).toHaveValue(NUMBER);
  await files.confirm();
  await expect(files.sheet.getByRole('heading', {name: 'Statement imported'})).toBeVisible();
  await expectNoAmounts(page);
  await files.done.click();
  await expect(files.sheet).toBeHidden();
  expect(renames).toEqual([]);
});

test('a saved balance is hidden again, also in the account it belongs to, and typing starts a new one', async ({
  page,
  freshAccount: _account,
}) => {
  await setAmountsHidden(page);
  await page.goto('/accounts');
  const files = statementImport(page);
  await files.open();
  await files.fileInput.setInputFiles(
    statementFile(
      'statement.xml',
      camt053({entries: [{amount: '-12.50', day: '2026-10-02', info: 'Example Shop'}]}),
    ),
  );
  await files.confirm();
  const field = files.balance.getByRole('textbox');
  await field.fill('1250.40');
  await expect(field).toHaveValue('1250.40');
  await field.press('Enter');
  await expect(files.balance.getByRole('status')).toHaveText('Saved');
  await expect(field).toHaveValue('');
  await expect(field).toHaveAttribute('placeholder', '••••');
  await expectNoAmounts(page);

  await field.press('Backspace');
  const longer = '1250.405';
  for (const [at, digit] of [...longer].entries()) {
    await field.press(digit);
    await expect(field).toHaveValue(longer.slice(0, at + 1));
  }
  await field.press('Backspace');
  await field.press('Backspace');
  await field.press('5');
  await field.press('Enter');
  await expect(files.balance.getByRole('status')).toHaveText('Saved');

  await files.done.click();
  const accounts = accountsPage(page);
  await page.goto('/accounts');
  await accounts.accounts.click();
  await accounts.edit('Balance').click();
  await expect(accounts.balanceToday).toHaveValue('');
  await expect(accounts.balanceToday).toHaveAttribute('placeholder', '••••');
  await expectNoAmounts(page);
  const saves = sent(page, 'PUT', /\/balance$/);
  await accounts.balanceToday.press('Enter');
  await expect(accounts.panel.getByRole('button', {name: 'Save balance'})).toBeDisabled();
  expect(saves).toEqual([]);
  await accounts.balanceToday.fill('99.10');
  await expect(accounts.balanceToday).toHaveValue('99.10');
});

test('a browser that refuses to store the choice leaves the switch off and says so in its row', async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 1280, height: 1000});
  await page.goto('/settings/preferences');
  const hide = page.getByRole('switch', {name: 'Hide amounts'});
  await expect(hide).not.toBeChecked();
  const place = await boxOf(hide);
  await page.evaluate(() => {
    const store = Reflect.get<Storage, 'setItem'>(Storage.prototype, 'setItem');
    let refusals = 1;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'wisp-hide-amounts' && refusals-- > 0)
        throw new DOMException('Full', 'QuotaExceededError');
      store.call(this, key, value);
    };
  });
  await hide.click();
  const refused = page
    .getByRole('alert')
    .filter({hasText: "Couldn't save the setting. Try again."});
  await expect(refused).toHaveCount(1);
  await expect(hide).toHaveAccessibleDescription(/Couldn't save the setting\. Try again\.$/);
  await expect(hide).not.toBeChecked();
  expect(layoutShifts(place, await boxOf(hide))).toEqual([]);
  await hide.click();
  await expect(hide).toBeChecked();
  await expect(refused).toHaveCount(0);
});
