import type {Locator, Page} from '@playwright/test';
import {
  REPORTING_CURRENCIES,
  type ReportingCurrency,
  type TestBankDataRequest,
  type TestBankDataResponse,
} from '@wisp/contracts';
import {addDays, format, subMonths} from 'date-fns';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountsPage,
  expect,
  home,
  loginForm,
  settingsDialog,
  test,
} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {chooseDeleteEverything} from '../../utils/bank-connections';
import {watchConnections} from '../../utils/bank-refresh';
import {boxOf, expectNoHorizontalOverflow, layoutShifts} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';

const currencyList = (page: Page) => page.getByRole('dialog', {name: 'Main currency'});
const mainCurrency = (page: Page) =>
  settingsDialog(page).root.getByRole('combobox', {name: 'Main currency'});
const currencyPicker = (setup: Locator) =>
  setup.getByRole('button', {name: /^(Choose a currency|[A-Z]{3} · )/});
const searchCurrencies = (list: Locator) =>
  list.getByRole('searchbox', {name: 'Search currencies'});

const QUESTION = 'Which currency should Wisp use for totals?';

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const daysAgo = (days: number) => format(addDays(new Date(), -days), 'yyyy-MM-dd');

function accountIn(currency: string, spends = 1) {
  return {
    name: `Example ${currency} account`,
    currency,
    transactions: Array.from({length: spends}, (_, index) => ({
      amount: '-12.99',
      bookingDate: daysAgo(index + 1),
      currency,
      description: 'Example Shop',
    })),
  };
}

const connectIn = (bankData: BankData, bankName: string, currency: string, spends = 1) =>
  bankData({bankName, accounts: [accountIn(currency, spends)]});

function monthlyStatement({
  iban,
  bic,
  currency,
  name,
}: Record<'iban' | 'bic' | 'currency' | 'name', string>) {
  const next = addDays(new Date(), 5);
  const entries = [5, 4, 3, 2, 1].map((months) => {
    const day = format(subMonths(next, months), 'yyyy-MM-dd');
    return (
      `<Ntry><Amt Ccy="${currency}">12.99</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts>` +
      `<BookgDt><Dt>${day}</Dt></BookgDt><ValDt><Dt>${day}</Dt></ValDt>` +
      `<BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>CCRD</Cd><SubFmlyCd>POSD</SubFmlyCd></Fmly></Domn></BkTxCd>` +
      `<AddtlNtryInf>${name}</AddtlNtryInf></Ntry>`
    );
  });
  return Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt>` +
      `<GrpHdr><MsgId>EXAMPLE</MsgId><CreDtTm>2026-03-11T00:00:00</CreDtTm></GrpHdr>` +
      `<Stmt><Id>EXAMPLE-${currency}</Id><Acct><Id><IBAN>${iban}</IBAN></Id><Ccy>${currency}</Ccy>` +
      `<Svcr><FinInstnId><BIC>${bic}</BIC></FinInstnId></Svcr></Acct>${entries.join('')}</Stmt>` +
      `</BkToCstmrStmt></Document>`,
  );
}

test.describe('choosing the main currency', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  test('the Main currency row says how long to wait when its read is rate-limited', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.route(`${API_URL}/reporting-currency`, (route) =>
      fulfillJson(route, {retryAfterSeconds: 30}, 429),
    );
    await page.goto('/help');
    await page.getByRole('link', {name: 'Settings', exact: true}).click();

    await expect(settingsDialog(page).root).toContainText(
      "Main currencyCouldn't load. Too many requests for now. Try again in about 30 seconds.",
    );
    expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);
  });

  test('asks on Accounts which currency totals use, keeps the pick through a refetch and a failed save, and saves it', async ({
    page,
    bankData,
  }) => {
    await bankData({bankName: 'Example Bank', accounts: [accountIn('EUR'), accountIn('GBP', 3)]});
    const connections = await watchConnections(page);
    connections.change = () => ({syncStatus: 'RUNNING'});
    const saved: string[] = [];
    let failSaves = 1;
    let reads = 0;
    await page.route(`${API_URL}/reporting-currency`, async (route) => {
      if (route.request().method() !== 'PUT') {
        reads++;
        return route.fallback();
      }
      if (failSaves-- > 0)
        return fulfillJson(route, {statusCode: 500, message: 'Internal server error'}, 500);
      saved.push((route.request().postDataJSON() as {currency: string}).currency);
      return route.fallback();
    });
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/accounts');

    const setup = page.getByRole('region', {name: QUESTION});
    await expect(setup).toContainText('Your accounts are in EUR and GBP.');
    const title = await boxOf(page.getByRole('heading', {name: 'Accounts', level: 1}));
    const box = await boxOf(setup);
    const firstBank = await boxOf(accountsPage(page).main.getByRole('region').nth(1));
    expect(box.y).toBeGreaterThan(title.y + title.height);
    expect(box.y + box.height).toBeLessThan(firstBank.y);

    const picker = currencyPicker(setup);
    await expect(picker).toHaveText('GBP · British Pound');
    await expect(setup.getByText('Suggested from your recent transactions.')).toBeVisible();
    const save = setup.getByRole('button', {name: /^Use [A-Z]{3}$/});
    await expect(save).toHaveText('Use GBP');

    await picker.click();
    const dialog = page.getByRole('dialog', {name: 'Main currency'});
    await expect(
      dialog.getByRole('region', {name: 'Your accounts'}).getByRole('button'),
    ).toHaveText([/^EUR\s*Euro$/, /^GBP\s*British Pound$/]);
    await searchCurrencies(dialog).fill('yen');
    await expect(dialog.getByRole('button', {name: 'JPY Japanese Yen'})).toBeVisible();
    await searchCurrencies(dialog).fill('');
    await dialog.getByRole('button', {name: 'EUR Euro'}).click();
    await expect(dialog).toBeHidden();
    await expect(picker).toHaveText('EUR · Euro');
    await expect(save).toHaveText('Use EUR');
    await expect(setup.getByText('Suggested from your recent transactions.')).toBeHidden();

    const readsBefore = reads;
    connections.change = null;
    await expect.poll(() => reads, {timeout: 10_000}).toBeGreaterThan(readsBefore);
    await expect(picker).toHaveText('EUR · Euro');

    await save.click();
    await expect(setup.getByRole('alert')).toHaveText("Couldn't save the currency. Try again.");
    expect(
      await countAfterToasts(page, page.getByText("Couldn't save the currency. Try again.")),
    ).toBe(1);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await expect(picker).toHaveText('EUR · Euro');

    await save.click();
    await expect(setup).toBeHidden();
    expect(saved).toEqual(['EUR']);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
  });

  test('asks again once Wisp can no longer convert into the chosen currency, suggesting another', async ({
    page,
    bankData,
  }) => {
    await connectIn(bankData, 'Example Bank', 'EUR');
    const saved: string[] = [];
    let state: ReportingCurrency = {
      currency: 'RUB',
      confirmed: false,
      setupRequired: true,
      currencyUnavailable: true,
      suggestion: 'EUR',
      connectedCurrencies: ['EUR'],
      options: [...REPORTING_CURRENCIES],
      recalculating: false,
    };
    await page.route(`${API_URL}/reporting-currency`, async (route) => {
      if (route.request().method() === 'PUT') {
        const {currency} = route.request().postDataJSON() as {currency: string};
        saved.push(currency);
        state = {
          ...state,
          currency,
          confirmed: true,
          setupRequired: false,
          currencyUnavailable: false,
          suggestion: null,
        };
      }
      return fulfillJson(route, state);
    });
    await page.goto('/accounts');

    const setup = page.getByRole('region', {name: QUESTION});
    await expect(setup).toContainText(
      "Wisp can't convert amounts into RUB, because the European Central Bank doesn't publish its exchange rates.",
    );
    await expect(currencyPicker(setup)).toHaveText('EUR · Euro');
    await expect(setup.getByText('Suggested from your recent transactions.')).toBeVisible();

    await page.goto('/settings/profile');
    await expect(mainCurrency(page)).toHaveText('RUB');
    await mainCurrency(page).click();
    const list = currencyList(page);
    await expect(list.getByRole('button', {name: 'EUR Euro'})).toBeVisible();
    await expect(list.locator('[aria-current="true"]')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.goto('/accounts');
    await setup.getByRole('button', {name: 'Use EUR'}).click();
    await expect(setup).toBeHidden();
    expect(saved).toEqual(['EUR']);
  });

  test('stops asking once the bank in the other currency is removed', async ({page, bankData}) => {
    await connectIn(bankData, 'Example Bank', 'EUR');
    await connectIn(bankData, 'Example Second Bank', 'GBP');
    await page.goto('/accounts');
    const setup = page.getByRole('region', {name: QUESTION});
    await expect(setup).toBeVisible();

    const accounts = accountsPage(page);
    await accounts.account('Example GBP account').click();
    await accounts.removeBank('Example Second Bank').click();
    const dialog = page.getByRole('dialog').filter({hasText: 'Delete everything'});
    await chooseDeleteEverything(dialog);
    await dialog.getByRole('button', {name: 'Delete permanently', exact: true}).click();

    await expect(page).toHaveURL(/\/accounts$/);
    await expect(accounts.account('Example GBP account')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText(QUESTION)).toHaveCount(0);
  });

  for (const width of [390, 320]) {
    test(`the question fits a ${width}px phone with many account currencies`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 844});
      const connected = ['CHF', 'CZK', 'DKK', 'EUR', 'GBP', 'HUF', 'NOK', 'PLN', 'RON', 'SEK'];
      await bankData({
        bankName: 'Example Bank',
        accounts: connected.map((currency) => accountIn(currency, currency === 'CZK' ? 5 : 1)),
      });
      await page.goto('/accounts');

      const setup = page.getByRole('region', {name: QUESTION});
      await expect(currencyPicker(setup)).toHaveText('CZK · Czech Koruna');
      await expectNoHorizontalOverflow(page);
      for (const button of await setup.getByRole('button').all()) {
        expect((await boxOf(button)).height).toBeGreaterThanOrEqual(44);
      }
    });
  }

  test('before a main currency is chosen, Home asks for one and shows what is coming up and the latest transactions', async ({
    page,
    freshAccount: _account,
  }) => {
    const form = new FormData();
    for (const account of [
      {iban: 'NL91ABNA0417164300', bic: 'ABNANL2A', currency: 'EUR', name: 'Example Gym'},
      {iban: 'GB29NWBK60161331926819', bic: 'NWBKGB2L', currency: 'GBP', name: 'Example Club'},
    ])
      form.append(
        'files',
        new File([monthlyStatement(account)], `${account.currency}.xml`, {type: 'application/xml'}),
      );
    const response = await page.request.post(`${API_URL}/bank-imports`, {
      multipart: form,
      headers: APP_ORIGIN_HEADERS,
    });
    expect(response.status()).toBe(201);
    await page.goto('/');

    await expect(page.getByRole('region', {name: QUESTION})).toContainText('EUR and GBP');
    await expect(home(page).monthBand).toHaveCount(0);
    const coming = home(page).section('Coming up');
    await expect(coming.getByRole('listitem').filter({hasText: 'Example Gym'})).toContainText(
      '€12.99',
    );
    await expect(coming.getByRole('listitem').filter({hasText: 'Example Club'})).toContainText(
      '£12.99',
    );
    await expect(home(page).section('Latest transactions').getByRole('listitem')).toHaveCount(8);
  });

  test('opens a list of currencies from Settings, Escape leaves it as it was, and a chosen one is saved, kept after reload and on another device', async ({
    page,
    browser,
    freshAccount,
  }) => {
    await page.goto('/settings/profile');
    const value = mainCurrency(page);
    await expect(value).toHaveText('Not chosen yet');

    const edit = mainCurrency(page);
    await edit.click();
    const list = currencyList(page);
    await expect(list).toContainText(
      'Totals and charts add up amounts in this currency. Each account and transaction stays in its own currency.',
    );
    await expect(list.locator('[aria-current="true"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    await expect(settingsDialog(page).root).toBeVisible();
    await expect(edit).toBeFocused();
    await page.reload();
    await expect(value).toHaveText('Not chosen yet');

    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(`${API_URL}/reporting-currency`, async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      await held;
      await route.fallback();
    });
    await edit.click();
    await searchCurrencies(list).fill('pound');
    await list.getByRole('button', {name: 'GBP British Pound'}).click();
    const row = settingsDialog(page).root.locator('#setting-main-currency');
    const before = await row.boundingBox();
    try {
      await expect(list).toBeHidden();
      await expect(edit).toHaveText('Saving…');
      expect(layoutShifts(before, await row.boundingBox())).toEqual([]);
      await expect(edit).toHaveAttribute('aria-disabled', 'true');
    } finally {
      release();
    }
    await expect(value).toHaveText('GBP');
    expect(await countAfterToasts(page, toasts(page))).toBe(0);

    await page.reload();
    await expect(value).toHaveText('GBP');
    await edit.click();
    await expect(list.getByRole('button', {name: 'GBP British Pound'})).toHaveAttribute(
      'aria-current',
      'true',
    );
    await list.getByRole('button', {name: 'GBP British Pound'}).click();
    await expect(list).toBeHidden();

    const other = await browser.newContext({storageState: {cookies: [], origins: []}});
    try {
      const otherPage = await other.newPage();
      await loginForm(otherPage).logIn(freshAccount.email, freshAccount.password);
      await home(otherPage).arrived();
      await otherPage.goto('/settings/profile');
      await expect(mainCurrency(otherPage)).toHaveText('GBP');
    } finally {
      await other.close();
    }
  });

  test('reports a failed save from Settings once, as a toast', async ({
    page,
    freshAccount: _account,
  }) => {
    const failure = "Couldn't save the currency. Try again.";
    await page.goto('/settings/profile');
    await page.route(`${API_URL}/reporting-currency`, (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      return fulfillJson(route, {message: 'Internal server error'}, 500);
    });

    await mainCurrency(page).click();
    const list = currencyList(page);
    await searchCurrencies(list).fill('pound');
    await list.getByRole('button', {name: 'GBP British Pound'}).click();
    await expect(list).toBeHidden();
    await expect(toasts(page)).toHaveText(failure);
    expect(await countAfterToasts(page, page.getByText(failure))).toBe(1);
    await expect(mainCurrency(page)).toHaveText('Not chosen yet');
  });
});
