import type {Locator, Page, Response} from '@playwright/test';
import {
  REPORTING_CURRENCIES,
  type ReportingCurrency,
  type ReportingCurrencyUpdateRequest,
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
  transactionList,
} from '../../fixtures';
import {
  errorReply,
  fulfillJson,
  holdRequests,
  loseReplies,
  outsideService,
  rateLimited,
  transformBankConnections,
} from '../../utils/api-mocks';
import {chooseDeleteEverything} from '../../utils/bank-connections';
import {nextFrames, reopenTab, watchConnections} from '../../utils/bank-refresh';
import {expectHomeOpensInPlace} from '../../utils/grey-rows';
import {
  allOf,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  isInScroller,
  layoutShifts,
  setTextSize,
  visibleText,
} from '../../utils/layout';
import {chooseCurrencyElsewhere} from '../../utils/reporting-currency';
import {countAfterToasts, toasts} from '../../utils/toasts';

const currencyList = (page: Page) => page.getByRole('dialog', {name: 'Main currency'});
const mainCurrency = (page: Page) =>
  settingsDialog(page).root.getByRole('button', {name: /^Main currency /});
const currencyPicker = (setup: Locator) => setup.getByRole('button', {name: /^Main currency /});
const searchCurrencies = (list: Locator) =>
  list.getByRole('combobox', {name: 'Search by code or name'});

const QUESTION = 'Which currency should totals use?';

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
    await rateLimited(page, `${API_URL}/reporting-currency`);
    await page.goto('/help');
    await page.getByRole('link', {name: 'Settings', exact: true}).click();

    await expect(settingsDialog(page).root).toContainText(
      "Main currencyCouldn't load. Too many requests. Try again in about 30 seconds.",
    );
    expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);
  });

  test("the Main currency row loads until its answer comes, and says it couldn't when the connection is lost first", async ({
    page,
    context,
    freshAccount: _account,
  }) => {
    const release = await holdRequests(page, `${API_URL}/reporting-currency`, {
      then: async (route) => {
        await context.setOffline(true);
        await route.abort('internetdisconnected');
      },
    });
    const settings = settingsDialog(page).root;
    try {
      await page.goto('/settings/preferences');
      await expect(settings).toContainText('Main currency');
      await expect(settings).not.toContainText("Couldn't load");
      release();
      await expect(settings).toContainText("Main currencyCouldn't load");
    } finally {
      release();
    }
  });

  test.describe('the question on Accounts', () => {
    test.use({viewport: {width: 1440, height: 900}});

    const askOnAccounts = async (page: Page, bankData: BankData) => {
      await bankData({bankName: 'Example Bank', accounts: [accountIn('EUR'), accountIn('GBP', 3)]});
      await page.goto('/accounts');
      const setup = page.getByRole('region', {name: QUESTION});
      return {
        setup,
        picker: currencyPicker(setup),
        save: setup.getByRole('button', {name: /^Use [A-Z]{3}$/}),
        suggested: setup.getByText('Suggested from your recent transactions.'),
      };
    };

    test('asks between the title and the banks which currency totals use, suggesting the one most used', async ({
      page,
      bankData,
    }) => {
      const {setup, picker, save, suggested} = await askOnAccounts(page, bankData);
      await expect(setup).toContainText('Your accounts are in EUR and GBP.');
      const title = await boxOf(page.getByRole('heading', {name: 'Accounts', level: 1}));
      const box = await boxOf(setup);
      const firstBank = await boxOf(accountsPage(page).main.getByRole('region').nth(1));
      expect(box.y).toBeGreaterThan(title.y + title.height);
      expect(box.y + box.height).toBeLessThan(firstBank.y);
      await expect(picker).toHaveText('GBP · British Pound');
      await expect(suggested).toBeVisible();
      await expect(save).toHaveAccessibleName('Use GBP');
    });

    test('a currency picked from the list stays picked, and the open list keeps the keyboard, when a bank sync ends and the currency is read again', async ({
      page,
      bankData,
    }) => {
      const connections = await watchConnections(page);
      const {picker, save, suggested} = await askOnAccounts(page, bankData);
      await expect(picker).toHaveText('GBP · British Pound');

      await picker.click();
      const dialog = page.getByRole('dialog', {name: 'Main currency'});
      const search = dialog.getByRole('combobox', {name: 'Search by code or name'});
      await expect(
        dialog.getByRole('group', {name: 'Your accounts'}).getByRole('option'),
      ).toHaveText(['EUR · Euro', 'GBP · British Pound']);
      await expect(dialog.getByRole('listbox').getByRole('group').nth(1)).toHaveAccessibleName(
        'Other currencies',
      );
      await expect(dialog.getByRole('option', {selected: true})).toHaveText('GBP · British Pound');
      await search.fill('example');
      await expect(dialog).toContainText('No currency called "example"');
      await search.fill('eur');
      await page.setViewportSize({width: 390, height: 844});
      await expect(dialog).toHaveAttribute('data-layer', 'sheet');
      await expect(search).toHaveValue('eur');
      await search.fill('');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(picker).toBeFocused();
      await expect(picker).toHaveText('GBP · British Pound');

      await page.setViewportSize({width: 1440, height: 900});
      await picker.click();
      await search.fill('yen');
      await expect(dialog.getByRole('option')).toHaveText(['JPY · Japanese Yen']);
      await search.fill('');
      await dialog.getByRole('option', {name: 'EUR · Euro'}).click();
      await expect(dialog).toBeHidden();
      await expect(picker).toHaveText('EUR · Euro');
      await expect(save).toHaveAccessibleName('Use EUR');
      await expect(suggested).toBeHidden();

      await picker.click();
      await search.fill('eur');
      await page.clock.install();
      connections.change = () => ({syncStatus: 'RUNNING'});
      const answered = (path: string) =>
        page.waitForResponse(
          (response) =>
            response.request().method() === 'GET' && response.url() === `${API_URL}${path}`,
        );
      const syncing = Promise.all([answered('/bank-connections'), answered('/reporting-currency')]);
      await reopenTab(page);
      await syncing;
      connections.change = null;
      let reread: Response | undefined;
      void answered('/reporting-currency').then(
        (response) => (reread = response),
        () => undefined,
      );
      await expect
        .poll(async () => {
          await page.clock.fastForward(1_000);
          return reread !== undefined;
        })
        .toBe(true);
      await reread!.finished();
      await nextFrames(page);
      await expect(search).toBeFocused();
      await expect(search).toHaveValue('eur');
      await search.fill('');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(picker).toHaveText('EUR · Euro');
    });

    for (const {height, opensAt, shown} of [
      {
        height: 280,
        opensAt: 'its title and search, which scroll with it',
        shown: (dialog: Locator) => dialog.getByRole('combobox'),
      },
      {
        height: 900,
        opensAt: 'the picked currency',
        shown: (dialog: Locator) => dialog.getByRole('option', {name: /^ZAR/, selected: true}),
      },
    ])
      test(`in a window ${height}px high the list opens at ${opensAt}`, async ({
        page,
        bankData,
      }) => {
        const {picker} = await askOnAccounts(page, bankData);
        await page.setViewportSize({width: 1440, height});
        const dialog = page.getByRole('dialog', {name: 'Main currency'});
        await picker.click();
        await dialog.getByRole('option', {name: /^ZAR/}).click();
        await expect(dialog).toBeHidden();
        await expect(picker).toHaveText(/^ZAR/);
        await picker.click();
        const title = dialog.getByRole('heading', {name: 'Main currency'});
        await expect(title).toBeFocused();
        await nextFrames(page);
        await nextFrames(page);
        for (const part of [title, shown(dialog)])
          await expect.poll(() => isInScroller(part)).toBe(true);
      });

    test('a failed save keeps the pick and says so once, and saving again saves it', async ({
      page,
      bankData,
    }) => {
      const saved: string[] = [];
      page.on('response', (response) => {
        const request = response.request();
        if (request.url() === `${API_URL}/reporting-currency` && request.method() === 'PUT')
          if (response.ok())
            saved.push((request.postDataJSON() as ReportingCurrencyUpdateRequest).currency);
      });
      await errorReply(page, `${API_URL}/reporting-currency`, {
        method: 'PUT',
        times: 1,
        body: {statusCode: 500, message: 'Internal server error'},
      });
      const {setup, picker, save} = await askOnAccounts(page, bankData);
      await picker.click();
      await page
        .getByRole('dialog', {name: 'Main currency'})
        .getByRole('option', {name: 'EUR · Euro'})
        .click();
      await expect(picker).toHaveText('EUR · Euro');
      await page.setViewportSize({width: 320, height: 1400});
      await page.addStyleTag({content: 'html { font-size: 150%; }'});
      const places = async () => ({
        picker: await boxOf(picker),
        save: await boxOf(setup.getByRole('button').last()),
        below: await boxOf(accountsPage(page).main.getByRole('region').nth(1)),
      });
      const before = await places();

      const release = await holdRequests(page, `${API_URL}/reporting-currency`, {method: 'PUT'});
      try {
        await save.click();
        const saving = setup.getByRole('button', {name: 'Saving…'});
        await expect(saving).toHaveAttribute('aria-disabled', 'true');
        await expect(picker).toBeDisabled();
        expect(layoutShifts(before, await places())).toEqual([]);
      } finally {
        release();
      }
      await expect(setup.getByRole('alert')).toHaveText("Couldn't save the currency. Try again.");
      expect(
        await countAfterToasts(page, page.getByText("Couldn't save the currency. Try again.")),
      ).toBe(1);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      await expect(picker).toHaveText('EUR · Euro');
      expect(layoutShifts(before, await places())).toEqual([]);

      await setup.getByRole('button', {name: 'Try again'}).press('Enter');
      await expect(setup).toBeHidden();
      await expect(page.locator('main :focus')).toHaveCount(1);
      expect(saved).toEqual(['EUR']);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
    });

    test('a save whose answer never arrives counts as saved once the currency is read again', async ({
      page,
      bankData,
    }) => {
      const {setup, save} = await askOnAccounts(page, bankData);
      await loseReplies(page, `${API_URL}/reporting-currency`, {method: 'PUT'});
      await save.click();
      await expect(setup).toBeHidden();
    });

    test("saving isn't offered offline, and the line under the button says why", async ({
      page,
      bankData,
      context,
    }) => {
      const {setup, picker, save, suggested} = await askOnAccounts(page, bankData);
      await expect(suggested).toBeVisible();
      const before = await boxOf(setup);
      await context.setOffline(true);
      await expect(save).toBeDisabled();
      await expect(setup.getByRole('status').first()).toHaveText('Offline · Connect to save');
      await expect(picker).toHaveAccessibleDescription('Offline · Connect to save');
      expect((await boxOf(setup)).height).toBeCloseTo(before.height, 0);
      await context.setOffline(false);
      await expect(save).toBeEnabled();
      await expect(suggested).toBeVisible();
    });
  });

  test.describe('saving puts focus on what takes the place of the question', () => {
    test.use({hasTouch: true});

    const inTwoCurrencies = {
      bankName: 'Example Bank',
      accounts: [accountIn('EUR'), accountIn('GBP', 3)],
    };
    const useGbp = (page: Page) =>
      page.getByRole('region', {name: QUESTION}).getByRole('button', {name: 'Use GBP'});

    for (const {how, press} of [
      {how: 'Enter', press: (save: Locator) => save.press('Enter')},
      {how: 'a tap', press: (save: Locator) => save.tap()},
    ]) {
      for (const {path, name} of [
        {path: '/', name: 'Home'},
        {path: '/trends', name: 'Trends'},
      ])
        test(`on ${name}, with ${how}: the wait, then the page`, async ({page, bankData}) => {
          await bankData(inTwoCurrencies);
          await page.goto(path);
          await press(useGbp(page));
          const recalculating = page.getByRole('heading', {name: 'Recalculating totals in GBP'});
          await expect(recalculating).toBeFocused();
          await bankData({accounts: [{name: 'Example Later Account', balance: '1.00'}]});
          await expect(recalculating).toBeHidden({timeout: 10_000});
          const title = page.getByRole('heading', {level: 1, name});
          await expect(title).toBeFocused();
          await expect(title).toHaveCSS('outline-style', 'none');
          await expect(page.getByRole('main').getByText(`${name} has loaded`)).toHaveCount(1);
        });
    }

    test('on Accounts, with a tap: the next control', async ({page, bankData}) => {
      await bankData(inTwoCurrencies);
      await page.goto('/accounts');
      await useGbp(page).tap();
      await expect(useGbp(page)).toBeHidden();
      await expect(page.locator('main :focus')).toHaveCount(1);
    });
  });

  test('after a first fetch that brings a second currency, Home says once that it has loaded, with the line about its totals', async ({
    page,
    bankData,
  }) => {
    await bankData({bankName: 'Example Bank', accounts: [{}]});
    let fetched = false;
    await transformBankConnections(page, (connections) =>
      fetched
        ? connections
        : connections.map((connection) => ({
            ...connection,
            lastSyncedAt: null,
            lastSuccessfulSyncAt: null,
            syncStatus: 'RUNNING',
          })),
    );
    await page.goto('/');
    const announced = page.getByRole('main').getByRole('status').filter({hasText: /\S/});
    await expect(announced).toHaveText('Example Bank is sending your transactions');
    await connectIn(bankData, 'Example Second Bank', 'GBP', 3);
    const currency = await holdRequests(page, '**/reporting-currency');
    try {
      fetched = true;
      const rows = home(page).section('Latest transactions').getByRole('listitem');
      await expect(rows).toHaveCount(3, {timeout: 15_000});
      await expectLoaded(page.getByRole('main'));
      await expect(announced).toHaveCount(0);
    } finally {
      currency();
    }
    await expect(page.getByRole('region', {name: 'Main currency'})).toBeVisible();
    await expect(announced).toHaveText('Home has loaded');
  });

  test('after saving on Home, its transactions show at once and its sections keep their names while the figures are read again', async ({
    page,
    bankData,
  }) => {
    await bankData({bankName: 'Example Bank', accounts: [accountIn('EUR'), accountIn('GBP', 3)]});
    const standsOut = await holdRequests(page, '**/bank-transactions/stands-out?**');
    await page.goto('/');
    const setup = page.getByRole('region', {name: QUESTION});
    await expect(setup).toBeVisible();
    const reads = await holdRequests(page, '**/recurring-series**');
    try {
      await setup.getByRole('button', {name: 'Use GBP'}).click();
      await expect(page.getByRole('heading', {name: 'Recalculating totals in GBP'})).toBeVisible();
      await expect.poll(() => reads.held.length).toBeGreaterThan(0);
      await expect(home(page).section('Latest transactions').getByRole('listitem')).toHaveCount(4);
      reads();
      await bankData({accounts: [{name: 'Example Later Account', balance: '1.00'}]});
      const nameless = page.getByText('Loading the rest of Home');
      const firstShown = await Promise.race([
        home(page)
          .section('Stands out this month')
          .waitFor()
          .then(() => 'named'),
        nameless.waitFor({state: 'attached'}).then(() => 'nameless'),
      ]);
      expect(firstShown).toBe('named');
      await expect(home(page).section('Latest transactions')).toBeVisible();
    } finally {
      reads();
      standsOut();
    }
  });

  test('a second currency beside a chosen one brings one line about totals on Home and Accounts, which stays closed until that currency changes', async ({
    page,
    bankData,
  }) => {
    await connectIn(bankData, 'Example Bank', 'EUR');
    expect((await chooseCurrencyElsewhere(page, 'EUR')).status()).toBe(200);
    await connectIn(bankData, 'Example Second Bank', 'GBP');
    const note = page.getByRole('region', {name: 'Main currency'});
    const others = page.getByRole('heading', {level: 1, name: 'Transactions'});
    await page.goto('/accounts');
    await expect(note).toHaveText('Totals are in EUR. You can change this in Settings.');
    await expect(page.getByText(QUESTION)).toHaveCount(0);
    await page.goto('/');
    await expect(note).toHaveText('Totals are in EUR. You can change this in Settings.');
    await note.getByRole('link', {name: 'Settings'}).click();
    await expect(mainCurrency(page)).toBeFocused();
    await expect(mainCurrency(page)).toBeInViewport();
    await page.goBack();
    await note.getByRole('button', {name: 'Close'}).click();
    await expect(note).toHaveCount(0);

    await page.goto('/transactions');
    await expect(others).toBeVisible();
    await expect(note).toHaveCount(0);
    await page.goto('/accounts');
    await expect(accountsPage(page).account('Example GBP account')).toBeVisible();
    await expect(note).toHaveCount(0);

    expect((await chooseCurrencyElsewhere(page, 'GBP')).status()).toBe(200);
    await bankData({accounts: [{name: 'Example Later Account', balance: '1.00'}]});
    await page.goto('/accounts');
    await expect(note).toHaveText('Totals are in GBP. You can change this in Settings.');
  });

  test('asks again once Wisp can no longer convert into the chosen currency, suggesting another', async ({
    page,
    bankData,
  }) => {
    await connectIn(bankData, 'Example Bank', 'EUR');
    const saved: string[] = [];
    let state: ReportingCurrency = {
      currency: 'BGN',
      confirmed: false,
      setupRequired: true,
      currencyUnavailable: true,
      suggestion: 'EUR',
      connectedCurrencies: ['EUR'],
      options: [...REPORTING_CURRENCIES],
      recalculating: false,
    };
    await outsideService(page, `${API_URL}/reporting-currency`, async (route) => {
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
      return fulfillJson<ReportingCurrency>(route, state);
    });
    await page.goto('/accounts');

    const setup = page.getByRole('region', {name: QUESTION});
    await expect(setup).toContainText(
      "Can't convert amounts into BGN, because it has no current exchange rates.",
    );
    await expect(currencyPicker(setup)).toHaveText('EUR · Euro');
    await expect(setup.getByText('Suggested from your recent transactions.')).toBeVisible();

    await page.goto('/settings/preferences');
    await expect(mainCurrency(page)).toContainText('BGN');
    await mainCurrency(page).click();
    const list = currencyList(page);
    await expect(list.getByRole('option', {name: 'EUR · Euro'})).toBeVisible();
    await expect(list.locator('[aria-current="true"]')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.goto('/accounts');
    await setup.getByRole('button', {name: 'Use EUR'}).click();
    await expect(setup).toBeHidden();
    expect(saved).toEqual(['EUR']);
  });

  test('the line about totals goes once the bank in the other currency is removed, and Home keeps the columns its grey rows had', async ({
    page,
    bankData,
  }) => {
    await setTextSize(page, '150%');
    await page.setViewportSize({width: 1000, height: 900});
    await connectIn(bankData, 'Example Second Bank', 'GBP');
    const [today, account] = [daysAgo(0), accountIn('CHF')];
    await bankData({
      bankName: 'Example Bank',
      syncedAt: new Date().toISOString(),
      accounts: [
        {
          ...account,
          transactionsFetchedThrough: today,
          transactions: account.transactions.map((one) => ({...one, bookingDate: today})),
        },
      ],
    });
    await page.goto('/accounts');
    const note = page.getByRole('region', {name: 'Main currency'});
    await expect(note).toBeVisible();

    const accounts = accountsPage(page);
    await accounts.account('Example GBP account').click();
    await accounts.removeBank('Example Second Bank').click();
    const dialog = page.getByRole('alertdialog').filter({hasText: 'Delete everything'});
    await chooseDeleteEverything(dialog);
    await dialog.getByRole('button', {name: 'Delete everything', exact: true}).click();

    await expect(page).toHaveURL(/\/accounts$/);
    await expect(accounts.account('Example GBP account')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(note).toHaveCount(0);
    await expectHomeOpensInPlace(page);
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
      for (const button of await allOf(setup.getByRole('button'))) {
        expect((await boxOf(button)).height).toBeGreaterThanOrEqual(44);
      }
    });
  }

  test('before a main currency is chosen, Home, Trends and Upcoming show the question under their title alone, Accounts lists its accounts without a total, and Transactions lists its rows without totals', async ({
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
    await expect(home(page).spending).toHaveCount(0);
    await expect(home(page).latest).toHaveCount(0);
    const main = page.getByRole('main');
    const tops: number[] = [];
    const top = async () => (await boxOf(page.getByRole('region', {name: QUESTION}))).y;
    for (const [path, name] of [
      ['/', 'Home'],
      ['/trends', 'Trends'],
      ['/upcoming', 'Upcoming'],
    ]) {
      await page.goto(path);
      await expect(page.getByRole('region', {name: QUESTION})).toBeVisible();
      tops.push(await top());
      await expect(main.getByRole('heading', {level: 1, name})).toBeVisible();
      await expect(main.locator('[data-outline]')).toHaveCount(0);
      await expect(
        main.getByRole('button', {name: /^(Period|Accounts|All recurring)/}),
      ).toHaveCount(0);
      await expect(main.getByRole('tab').or(main.getByRole('radio'))).toHaveCount(0);
    }
    await page.goto('/accounts');
    await expect(page.getByRole('region', {name: QUESTION})).toBeVisible();
    tops.push(await top());
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(1.5);
    await expect(main.getByRole('button', {name: /NL91|GB29|Example/}).first()).toBeVisible();
    await expect(main.getByRole('region', {name: 'Total balance'})).toHaveCount(0);
    await page.goto('/transactions');
    await expect
      .poll(() => visibleText(transactionList(page).totals))
      .toBe('In this view Spending — Income — Left over — 10 transactions');
  });

  test.describe('the Main currency row in Settings', () => {
    const choose = (page: Page, currency: string) =>
      page.request.put(`${API_URL}/reporting-currency`, {
        data: {currency} satisfies ReportingCurrencyUpdateRequest,
        headers: APP_ORIGIN_HEADERS,
      });

    test('opens a list of currencies, and Escape closes it with nothing chosen', async ({
      page,
      freshAccount: _account,
    }) => {
      await page.goto('/settings/preferences');
      const edit = mainCurrency(page);
      await expect(edit).toContainText('Not chosen yet');

      await edit.click();
      const list = currencyList(page);
      await expect(list).toContainText(
        'Totals and charts add up amounts in this currency. Each account and transaction stays in its own currency.',
      );
      await expect(list.getByRole('option', {selected: true})).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(list).toBeHidden();
      await expect(settingsDialog(page).root).toBeVisible();
      await expect(edit).toBeFocused();
      await page.reload();
      await expect(edit).toContainText('Not chosen yet');
    });

    test('a currency chosen from the list shows Saving… in place, then the currency', async ({
      page,
      freshAccount: _account,
    }) => {
      await page.goto('/settings/preferences');
      const edit = mainCurrency(page);
      const list = currencyList(page);
      await expect(edit).toContainText('Not chosen yet');

      await edit.click();
      await searchCurrencies(list).fill('pound');
      const row = settingsDialog(page).root.locator('[data-setting="main-currency"]');
      const before = await row.boundingBox();
      const release = await holdRequests(page, `${API_URL}/reporting-currency`, {method: 'PUT'});
      try {
        await list.getByRole('option', {name: 'GBP · British Pound'}).click();
        await expect(list).toBeHidden();
        await expect(edit).toContainText('Saving…');
        expect(layoutShifts(before, await row.boundingBox())).toEqual([]);
        await expect(edit).toHaveAttribute('aria-disabled', 'true');
      } finally {
        release();
      }
      await expect(edit).toContainText('GBP');
      expect(await countAfterToasts(page, toasts(page))).toBe(0);

      await page.reload();
      await expect(edit).toContainText('GBP');
    });

    test('the list marks the saved currency, and picking it again closes the list', async ({
      page,
      freshAccount: _account,
    }) => {
      expect((await choose(page, 'GBP')).status()).toBe(200);
      await page.goto('/settings/preferences');
      const edit = mainCurrency(page);
      const list = currencyList(page);
      await expect(edit).toContainText('GBP');
      await edit.click();
      await expect(list.getByRole('option', {name: 'GBP · British Pound'})).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await list.getByRole('option', {name: 'GBP · British Pound'}).click();
      await expect(list).toBeHidden();
    });

    test('a saved currency shows on another device', async ({page, browser, freshAccount}) => {
      expect((await choose(page, 'GBP')).status()).toBe(200);
      const other = await browser.newContext({storageState: {cookies: [], origins: []}});
      try {
        const otherPage = await other.newPage();
        await loginForm(otherPage).logIn(freshAccount.email, freshAccount.password);
        await home(otherPage).arrived();
        await otherPage.goto('/settings/preferences');
        await expect(mainCurrency(otherPage)).toContainText('GBP');
      } finally {
        await other.close();
      }
    });
  });

  test('reports a failed save from Settings once, as a toast', async ({
    page,
    freshAccount: _account,
  }) => {
    const failure = "Couldn't save the currency. Try again.";
    await page.goto('/settings/preferences');
    await errorReply(page, `${API_URL}/reporting-currency`, {
      method: 'PUT',
      body: {statusCode: 500, message: 'Internal server error'},
    });

    await mainCurrency(page).click();
    const list = currencyList(page);
    await searchCurrencies(list).fill('pound');
    await list.getByRole('option', {name: 'GBP · British Pound'}).click();
    await expect(list).toBeHidden();
    await expect(toasts(page)).toHaveText(failure);
    expect(await countAfterToasts(page, page.getByText(failure))).toBe(1);
    await expect(mainCurrency(page)).toContainText('Not chosen yet');
  });
});
