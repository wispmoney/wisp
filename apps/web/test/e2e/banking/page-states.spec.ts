import type {Locator, Page} from '@playwright/test';
import type {Account, BankConnection, ReportingCurrency} from '@wisp/contracts';

import {HOME_NOW, homeBankData, paid, standingOutHome} from '../../data/home-bank-data.data';
import {
  API_URL,
  accountsPage,
  expect,
  home,
  loginForm,
  test,
  transactionList,
} from '../../fixtures';
import {
  errorReply,
  fulfillJson,
  holdRequests,
  loseConnection,
  rateLimited,
  stackSetting,
  transformBankConnections,
} from '../../utils/api-mocks';
import {nextFrames, reopenTab} from '../../utils/bank-refresh';
import {runClock} from '../../utils/clock';
import {
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  setTextSize,
  visibleText,
} from '../../utils/layout';
import {movedPlaces, placedOn, recordPlaces} from '../../utils/placed';
import {chooseCurrencyElsewhere} from '../../utils/reporting-currency';
import {SAVED_DATA_KEY, flushPersistence, logOutOnServer, refocus} from '../../utils/saved-data';
import {countAfterToasts, toasts} from '../../utils/toasts';

const CONNECTIONS = `${API_URL}/bank-connections`;
const SETTINGS = '**/reporting-currency';
const OWN_ANSWER: Record<string, RegExp> = {
  '/': /\/bank-transactions\?/,
  '/transactions': /\/bank-transactions\?/,
  '/trends': /\/bank-transactions\/cash-flow\?/,
  '/upcoming': /\/bank-connections$/,
  '/accounts': /\/bank-connections$/,
};
const NOTHING = 'No transactions yet';
const SENDING = 'Example Bank is sending your transactions';
const FAILED = "Couldn't get transactions from Example Bank";

const notSynced = (syncStatus: BankConnection['syncStatus']) => (connection: BankConnection) => ({
  ...connection,
  lastSyncedAt: null,
  lastSuccessfulSyncAt: null,
  syncStatus,
});

const monthly = (amounts: string[], counterparty: string) =>
  amounts.map((amount, index) =>
    paid(
      `2026-${String(12 - amounts.length + index).padStart(2, '0')}-02`,
      amount,
      counterparty,
      'HOUSING_AND_UTILITIES',
    ),
  );

test.describe('What a page says before it has data', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  test('Transactions keeps its loading shape until the banks are read, and says so when they fail to load', async ({
    page,
    bankData,
  }) => {
    await bankData({bankName: 'Example Bank', accounts: [{}]});
    const main = page.getByRole('main');
    const nothing = main.getByRole('heading', {name: NOTHING});
    const connections = await holdRequests(page, CONNECTIONS);
    try {
      const list = page.waitForResponse(/\/bank-transactions\?/);
      await page.goto('/transactions');
      await (await list).finished();
      await nextFrames(page);
      await expect(main.getByText('Loading transactions')).toBeAttached();
      await expect(nothing).toHaveCount(0);
      await errorReply(page, CONNECTIONS);
    } finally {
      connections();
    }
    await page.reload();
    await expect(main.getByText("Couldn't load transactions")).toBeVisible();
    await expect(main.getByRole('button', {name: 'Try again'})).toBeVisible();
    await expect(nothing).toHaveCount(0);
  });

  test('Transactions names a bank whose first fetch failed, and says that the device is offline', async ({
    page,
    bankData,
    context,
  }) => {
    await bankData({bankName: 'Example Bank', accounts: [{}]});
    let status: BankConnection['syncStatus'] = 'FAILED';
    await transformBankConnections(page, (all) => all.map((one) => notSynced(status)(one)));
    const main = page.getByRole('main');
    await page.goto('/transactions');
    await expect(main.getByRole('heading', {name: FAILED})).toBeVisible();
    await expect(main.getByRole('link', {name: 'Open Accounts'})).toBeVisible();
    await expect(main.locator('[data-outline]')).toHaveCount(0);

    status = 'RUNNING';
    await page.reload();
    await expect(main.getByRole('heading', {name: SENDING})).toBeVisible();
    await context.setOffline(true);
    await expect(main.getByText("You're offline")).toBeVisible();
    await expect(main.locator('[data-outline]')).toHaveCount(0);
  });

  for (const {path, name, leads} of [
    {path: '/', name: 'Home', leads: true},
    {path: '/trends', name: 'Trends', leads: true},
    {path: '/trends?view=income', name: 'Income in Trends', leads: true},
    {path: '/accounts', name: 'Accounts', leads: false},
  ])
    test(`${name} names a bank whose first fetch failed above its own page, and promises no transactions`, async ({
      page,
      bankData,
    }) => {
      await bankData({bankName: 'Example Bank', accounts: [{name: 'Example Account'}]});
      await transformBankConnections(page, (all) => all.map(notSynced('FAILED')));
      const main = page.getByRole('main');
      await page.goto(path);
      await expect(main.getByRole('region', {name: FAILED})).toBeVisible();
      await expect(main.getByRole('link', {name: 'Open Accounts'})).toHaveCount(leads ? 1 : 0);
      await expect(main.locator('[data-outline]')).toHaveCount(0);
      await expect(main.getByText(/transactions arrive/)).toHaveCount(0);
    });

  test('on a phone, the arrow on Accounts goes back to the Home whose message opened it, also after a reload and after the session expired', async ({
    page,
    freshAccount,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 800});
    await bankData({bankName: 'Example Bank', accounts: [{name: 'Example Account'}]});
    await transformBankConnections(page, (all) => all.map(notSynced('FAILED')));
    const main = page.getByRole('main');
    await page.goto('/');
    await main.getByRole('link', {name: 'Open Accounts'}).click();
    await page.getByRole('link', {name: 'Back to Home'}).click();
    await expect(main.getByRole('link', {name: 'Open Accounts'})).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(/\/accounts$/);

    await page.goto('/trends');
    await page.goto('/?period=2026-06-01');
    await main.getByRole('link', {name: 'Open Accounts'}).click();
    await expect(page).toHaveURL(/\/accounts$/);
    await page.reload();
    await expect(page.getByRole('link', {name: 'Back to Home'})).toBeVisible();
    await page.unroute('**/bank-connections');
    await logOutOnServer(page);
    await refocus(page);
    await loginForm(page).submitWith(freshAccount.email, freshAccount.password);
    await page.getByRole('link', {name: 'Back to Home'}).click();
    await expect(page).toHaveURL('/?period=2026-06-01');
    await page.goBack();
    await expect(page).toHaveURL('/trends');
  });

  for (const {path, name, figures, beside} of [
    {
      path: '/',
      name: 'Home',
      figures: /\/bank-transactions\/spending-pace\?/,
      beside: /\/recurring-series\?/,
    },
    {
      path: '/trends',
      name: 'Trends',
      figures: /\/bank-transactions\/cash-flow\?/,
      beside: /\/bank-transactions\/spending-pace\?/,
    },
  ])
    test(`${name} promises no transactions while its figures load beside a failed bank, and names the bank without moving anything, also when they fail`, async ({
      page,
      bankData,
    }) => {
      await bankData({bankName: 'Example Bank', accounts: [{name: 'Example Account'}]});
      await transformBankConnections(page, (all) => all.map(notSynced('FAILED')));
      await page.clock.install({time: HOME_NOW});
      await recordPlaces(page);
      const others = [/\/bank-connections$/, /\/bank-connections\/coverage\?/, beside].map((read) =>
        page.waitForResponse(read),
      );
      const main = page.getByRole('main');
      const failure = main.getByRole('region', {name: FAILED});
      const waiting = await holdRequests(page, figures);
      const currency = await holdRequests(page, SETTINGS);
      try {
        await page.goto(path);
        await others[0];
        currency();
        await expect.poll(() => waiting.held.length).toBeGreaterThan(0);
        await Promise.all(others);
        await page.clock.runFor(3_000);
        await nextFrames(page);
        await expect(
          main.getByText(/transactions arrive|No data for|no transactions yet/),
        ).toHaveCount(0);
        await expect(failure).toHaveCount(0);
      } finally {
        currency();
        waiting();
      }
      await expect(failure).toBeVisible();
      expect(await movedPlaces(page)).toEqual([]);

      await rateLimited(page, figures);
      await page.evaluate((key) => localStorage.removeItem(key), SAVED_DATA_KEY);
      await page.reload();
      await expect(failure).toBeVisible();
      await expect(main.getByText(/transactions arrive/)).toHaveCount(0);

      const again = await holdRequests(page, figures);
      try {
        await reopenTab(page);
        await expect.poll(() => again.held.length).toBeGreaterThan(0);
        await nextFrames(page);
        await expect(failure).toBeVisible();
      } finally {
        again();
      }
    });

  test('two banks whose first fetch failed are told apart when one of them has to be reconnected', async ({
    page,
    bankData,
  }) => {
    for (const bankName of ['Example Bank', 'Example Second Bank'])
      await bankData({bankName, accounts: [{}]});
    let ended = ['Example Bank'];
    await transformBankConnections(page, (all) =>
      all.map((one) =>
        ended.includes(one.aspspName)
          ? {...notSynced('EXPIRED')(one), status: 'EXPIRED'}
          : notSynced('FAILED')(one),
      ),
    );
    const main = page.getByRole('main');
    for (const [path, place] of [
      ['/', 'in Accounts'],
      ['/transactions', 'in Accounts'],
      ['/upcoming', 'in Accounts'],
      ['/accounts', 'below'],
    ]) {
      await page.goto(path);
      await expect(
        main.getByText(
          `Reconnect Example Bank ${place}. Wisp tries Example Second Bank again on its own.`,
        ),
      ).toBeVisible();
    }
    ended = ['Example Bank', 'Example Second Bank'];
    await page.reload();
    await expect(main.getByText('Access expired. Reconnect the banks below.')).toBeVisible();
    await expect(main.getByRole('button', {name: 'Reconnect'})).toHaveCount(2);
    await expect(main.getByText('Reconnect your banks to sync them again.')).toHaveCount(0);

    await stackSetting(page, '**/accounts/me', async (route) => {
      const response = await route.fetch();
      const account = (await response.json()) as Account;
      await fulfillJson<Account>(route, {...account, bankSyncEnabled: false}, response);
    });
    await page.reload();
    await expect(main.getByText("Bank sync isn't available yet.")).toBeVisible();
    await expect(main.getByText(/Reconnect|tries/)).toHaveCount(0);
  });

  test('Accounts names a bank whose first fetch failed above the banks, also beside a question or a wait about totals', async ({
    page,
    bankData,
  }) => {
    await bankData({bankName: 'Example Second Bank', accounts: [{name: 'Example Account'}]});
    await bankData({bankName: 'Example Bank', accounts: [{}]});
    await transformBankConnections(page, (all) =>
      all.map((one) => (one.aspspName === 'Example Bank' ? notSynced('FAILED')(one) : one)),
    );
    let settings: Partial<ReportingCurrency> = {};
    await stackSetting(page, SETTINGS, async (route) => {
      const response = await route.fetch();
      const answer = (await response.json()) as ReportingCurrency;
      await fulfillJson<ReportingCurrency>(route, {...answer, ...settings}, response);
    });
    await page.goto('/accounts');
    const main = page.getByRole('main');
    const failure = main.getByRole('region', {name: FAILED});
    await expect(failure).toContainText('Wisp tries again on its own.');
    await expect(accountsPage(page).accounts).toHaveCount(2);

    for (const {answer, message} of [
      {
        answer: {currency: null, setupRequired: true},
        message: 'Which currency should totals use?',
      },
      {answer: {recalculating: true}, message: 'Recalculating totals in EUR'},
    ]) {
      settings = answer;
      await page.reload();
      await expect(main.getByRole('region', {name: message})).toBeVisible();
      await expect(failure).toBeVisible();
      await expect(accountsPage(page).accounts).toHaveCount(2);
    }
  });

  test('Transactions says that Wisp is out of reach while the device is online', async ({
    page,
    bankData,
  }) => {
    await bankData({bankName: 'Example Bank', accounts: [{}]});
    await transformBankConnections(page, (all) => all.map(notSynced('RUNNING')));
    const main = page.getByRole('main');
    await page.goto('/transactions');
    await expect(main.getByRole('heading', {name: SENDING})).toBeVisible();
    await loseConnection(page, `${API_URL}/**`);
    await reopenTab(page);
    await expect(main.getByText("Can't reach Wisp right now.")).toBeVisible();
    await expect(main.getByText("You're offline")).toHaveCount(0);
  });

  for (const {state, settings} of [
    {state: 'totals are recalculated', settings: {recalculating: true}},
    {state: 'a main currency has to be chosen', settings: {currency: null, setupRequired: true}},
  ])
    test(`while ${state}, an empty Transactions names the bank whose first fetch failed, and says it after clearing a search`, async ({
      page,
      bankData,
    }) => {
      await bankData({bankName: 'Example Bank', accounts: [{}]});
      await transformBankConnections(page, (all) => all.map(notSynced('FAILED')));
      await stackSetting(page, SETTINGS, async (route) => {
        const response = await route.fetch();
        const answer = (await response.json()) as ReportingCurrency;
        await fulfillJson<ReportingCurrency>(route, {...answer, ...settings}, response);
      });
      await page.goto('/transactions?search=bakery');
      await expect(page.getByRole('heading', {name: 'No matches'})).toBeVisible();
      await page.getByRole('button', {name: 'Clear search and filters'}).click();
      await expect(page.getByRole('heading', {name: FAILED})).toBeVisible();
      await expect(page.getByRole('heading', {name: NOTHING})).toHaveCount(0);
      await expect(page.getByRole('alert')).toContainText(FAILED);
      await expect(page.getByRole('status').filter({hasText: /./})).toHaveCount(0);
      await expect(page.getByRole('heading', {level: 1, name: 'Transactions'})).toBeFocused();
    });

  for (const {path, name, figures} of [
    {path: '/', name: 'Home', figures: '**/bank-transactions/spending-pace?**'},
    {path: '/trends', name: 'Trends', figures: '**/bank-transactions/cash-flow?**'},
  ])
    test(`without any bank, ${name} says that there is no data yet, also when its figures can't be read`, async ({
      page,
      freshAccount: _account,
    }) => {
      await rateLimited(page, figures);
      const answered = page.waitForResponse(figures);
      await page.goto(path);
      await (await answered).finished();
      await nextFrames(page);
      await expect(
        page.getByRole('main').getByRole('heading', {name: 'No data yet'}),
      ).toBeVisible();
    });

  test('a message that leaves for a failed bank hands its focus to the title, and nothing folds away later above the new rows', async ({
    page,
    bankData,
  }) => {
    await bankData({bankName: 'Example Bank', accounts: [{}]});
    let answer: (all: BankConnection[]) => BankConnection[] = (all) =>
      all.map(notSynced('RUNNING'));
    await transformBankConnections(page, (all) => answer(all));
    await page.clock.install({time: HOME_NOW});
    await page.goto('/transactions');
    const main = page.getByRole('main');
    const message = main.getByRole('heading', {name: SENDING});
    await message.focus();
    answer = (all) => all.map(notSynced('FAILED'));
    await page.clock.runFor(6_000);
    await expect(main.getByRole('heading', {name: FAILED})).toBeVisible();
    await expect(page.getByRole('heading', {level: 1, name: 'Transactions'})).toBeFocused();

    await page.evaluate(() => {
      new MutationObserver((changes) => {
        for (const node of changes.flatMap(({addedNodes}) => [...addedNodes]))
          if (node instanceof HTMLElement && node.className === 'folds-away')
            document.body.dataset.folded = '';
      }).observe(document.body, {childList: true, subtree: true});
    });
    answer = (all) => all;
    await bankData(homeBankData());
    await runClock(page, 61_000);
    await reopenTab(page);
    await expect(transactionList(page).rows.first()).toBeVisible();
    await expect(page.locator('body')).not.toHaveAttribute('data-folded');
  });

  for (const {path, name} of [
    {path: '/', name: 'Home'},
    {path: '/trends', name: 'Trends'},
    {path: '/accounts', name: 'Accounts'},
  ])
    test(`on ${name}, focus on the message about a first fetch goes to the message that it failed`, async ({
      page,
      bankData,
    }) => {
      await bankData({bankName: 'Example Bank', accounts: [{}]});
      let status: BankConnection['syncStatus'] = 'RUNNING';
      await transformBankConnections(page, (all) => all.map((one) => notSynced(status)(one)));
      await page.clock.install({time: HOME_NOW});
      await page.goto(path);
      const main = page.getByRole('main');
      await main.getByRole('heading', {name: SENDING}).focus();
      status = 'FAILED';
      await page.clock.runFor(6_000);
      await expect(main.getByRole('heading', {name: FAILED})).toBeFocused();
    });

  test('Trends shows its figures while the history loads beside a new bank', async ({
    page,
    bankData,
  }) => {
    await bankData(homeBankData());
    await bankData({bankName: 'Example Second Bank', accounts: [{}]});
    await transformBankConnections(page, (all) =>
      all.map((one) => (one.aspspName === 'Example Second Bank' ? notSynced('RUNNING')(one) : one)),
    );
    await page.clock.setFixedTime(HOME_NOW);
    await recordPlaces(page);
    const history = await holdRequests(page, /\/bank-transactions\/cash-flow\?/);
    try {
      await page.goto('/trends');
      await expect.poll(() => history.held.length).toBeGreaterThan(0);
      await expect(page.getByRole('region', {name: 'Spent in November 2026'})).toContainText('€');
    } finally {
      history();
    }
    await nextFrames(page);
    const said = (await placedOn(page)).map(({what}) => what);
    expect(said.filter((what) => what.includes('is sending your transactions'))).toEqual([]);
  });

  const listed = (main: Locator) =>
    main.getByRole('listitem').filter({hasText: /\d/, visible: true}).first();
  for (const {path, name, content = listed, later = content} of [
    {path: '/', name: 'Home'},
    {path: '/transactions', name: 'Transactions'},
    {
      path: '/trends',
      name: 'Trends',
      content: (main: Locator) => main.getByRole('region', {name: /^Spent in/}),
      later: (main: Locator) => main.locator('[data-outline]'),
    },
    {path: '/upcoming', name: 'Upcoming'},
    {path: '/accounts', name: 'Accounts'},
  ])
    test(`on a first visit ${name} shows its content once the main currency's answer is there, and a message moves nothing`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width: 390, height: 844});
      await page.clock.setFixedTime(HOME_NOW);
      await bankData(homeBankData());
      expect((await chooseCurrencyElsewhere(page, 'GBP')).status()).toBe(200);
      await recordPlaces(page);
      const main = page.getByRole('main');
      const settings = await holdRequests(page, SETTINGS);
      const line = main.getByRole('heading', {name: 'Recalculating totals in GBP'});
      const answered = page.waitForResponse(OWN_ANSWER[path]);
      try {
        await page.goto(path);
        await expect.poll(() => settings.held.length).toBeGreaterThan(0);
        await answered;
        await nextFrames(page);
        await expect(content(main)).toHaveCount(0);
      } finally {
        settings();
      }
      await expect(line).toBeVisible();
      await expect(later(main)).toBeVisible();
      expect(await movedPlaces(page)).toEqual([]);
    });

  for (const {path, name} of [
    {path: '/', name: 'Home'},
    {path: '/transactions', name: 'Transactions'},
    {path: '/trends', name: 'Trends'},
    {path: '/upcoming', name: 'Upcoming'},
    {path: '/accounts', name: 'Accounts'},
  ])
    test(`when the first transactions arrive on ${name}, its message folds away from its full height, the focus goes to the title, and it is said once that the page has loaded`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width: 390, height: 844});
      await bankData({bankName: 'Example Bank', accounts: [{}]});
      let fetched = false;
      await transformBankConnections(page, (all) =>
        fetched
          ? all
          : all.map((one) => ({
              ...notSynced('RUNNING')(one),
              bankAccounts: one.bankAccounts.map((account) => ({
                ...account,
                currentBalanceAmount: null,
              })),
            })),
      );
      await page.clock.install({time: HOME_NOW});
      await recordPlaces(page);
      await page.goto(path);
      const main = page.getByRole('main');
      const message = main.getByRole('heading', {
        name: SENDING,
      });
      await expect(message).toBeVisible();
      const said = page.getByRole('status').filter({hasText: /./});
      await nextFrames(page);
      await expect(said).toHaveText([SENDING]);
      const place = main.locator('[data-message-place]');
      const {height} = await boxOf(place);
      await page.evaluate(() => {
        new MutationObserver((changes) => {
          for (const node of changes.flatMap(({addedNodes}) => [...addedNodes]))
            if (node instanceof HTMLElement && node.className === 'folds-away')
              document.body.dataset.foldsFrom = node.style.getPropertyValue('--folds-from');
        }).observe(document.body, {childList: true, subtree: true});
      });
      await message.focus();
      await bankData(homeBankData());
      fetched = true;
      await page.clock.runFor(6_000);
      await expect(message).toHaveCount(0);
      await expect(main.locator('[data-outline]')).toHaveCount(0);
      await expect(page.locator('body')).toHaveAttribute(
        'data-folds-from',
        `${Math.round(height)}px`,
      );
      await expect.poll(async () => (await boxOf(place)).height).toBe(0);
      await expect(page.getByRole('heading', {level: 1, name})).toBeFocused();
      await expect(said).toHaveText([`${name} has loaded`]);
    });

  for (const {before, status, says, width} of [
    {before: 'Transactions', status: 'RUNNING', says: SENDING, width: 390},
    {before: 'Upcoming', status: 'RUNNING', says: SENDING, width: 1440},
    {before: 'Upcoming', status: 'FAILED', says: FAILED, width: 390},
  ] as const)
    test(`when the first transactions arrive on Home, opened after ${before} with a bank that is ${status}, its sections keep their loading shape until their own answers are there`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 844});
      await bankData({bankName: 'Example Bank', accounts: [{}]});
      let fetched = false;
      await transformBankConnections(page, (all) =>
        fetched ? all : all.map((one) => notSynced(status)(one)),
      );
      await page.clock.install({time: HOME_NOW});
      await page.goto(`/${before.toLowerCase()}`);
      await expect(page.getByRole('heading', {name: says})).toBeVisible();
      await page.getByRole('link', {name: 'Home'}).first().click();
      const {latest, section} = home(page);
      await expect(page.getByRole('heading', {level: 1, name: 'Home'})).toBeAttached();
      await expect(page.locator('[data-outline]').first()).toBeAttached({
        attached: status === 'RUNNING',
      });
      await page.clock.runFor(2_500);
      await nextFrames(page);
      await expect(page.getByRole('main').getByRole('heading', {name: says})).toBeVisible();
      const later = await holdRequests(page, /stands-out|recurring-series/);
      await bankData(standingOutHome());
      fetched = true;
      const main = page.getByRole('main');
      const comingUp = main.locator('[data-bones=coming], section[aria-label="Upcoming"]');
      const standsOut = main.locator(
        '[data-bones=standsOut], section[aria-label="Stands out this month"]',
      );
      try {
        await reopenTab(page);
        await page.clock.runFor(5_500);
        await expect(page.locator('[data-outline]')).toHaveCount(0);
        await page.clock.runFor(2_500);
        await expect(comingUp).toBeVisible();
        await expect(standsOut).toBeVisible();
      } finally {
        later();
      }
      await expect(latest.getByRole('listitem').first()).toBeVisible();
      await expect(section('Stands out this month')).toBeVisible();
      await expect(section('Upcoming')).toBeVisible();
    });

  for (const {path, name, content} of [
    {
      path: '/',
      name: 'Home',
      content: (page: Page) => home(page).figure.filter({hasText: '€'}),
    },
    {
      path: '/transactions',
      name: 'Transactions',
      content: (page: Page) => transactionList(page).rows,
    },
    {
      path: '/trends',
      name: 'Trends',
      content: (page: Page) =>
        page.getByRole('region', {name: 'Spent in November 2026'}).filter({hasText: '€'}),
    },
    {
      path: '/upcoming',
      name: 'Upcoming',
      content: (page: Page) => page.getByRole('main').getByRole('listitem').filter({hasText: '€'}),
    },
    {path: '/accounts', name: 'Accounts', content: (page: Page) => accountsPage(page).accounts},
  ])
    test(`${name} shows its figures once the main currency's answer has failed for the first time`, async ({
      page,
      bankData,
    }) => {
      await page.clock.install({time: HOME_NOW});
      await bankData(standingOutHome());
      await errorReply(page, SETTINGS);
      let asked = 0;
      page.on('request', (request) => {
        if (/\/reporting-currency$/.test(request.url())) asked++;
      });
      const read = page.waitForResponse(SETTINGS);
      await page.goto(path);
      await read;
      await expect(content(page).first()).toBeVisible();
      expect(asked).toBeLessThan(3);
    });

  test('on a repeat visit the remembered main currency shows the rows at once', async ({
    page,
    bankData,
  }) => {
    await page.clock.install({time: HOME_NOW});
    await bankData(homeBankData());
    await page.goto('/transactions');
    const row = transactionList(page).rows.first();
    await expect(row).toBeVisible();
    await expectLoaded(page.getByRole('main'));
    await flushPersistence(page);
    const settings = await holdRequests(page, SETTINGS);
    try {
      await page.reload();
      await expect.poll(() => settings.held.length).toBeGreaterThan(0);
      await expect(row).toBeVisible();
    } finally {
      settings();
    }
  });

  test('while the main currency is rate limited, the rows stay, also on returning to the tab, without a notice or a run of requests', async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await bankData(homeBankData());
    await rateLimited(page, SETTINGS);
    let asked = 0;
    page.on('request', (request) => {
      if (/\/reporting-currency$/.test(request.url())) asked++;
    });
    await page.goto('/transactions');
    const row = transactionList(page).rows.first();
    await expect(row).toBeVisible();
    const element = await row.elementHandle();
    const stays = () =>
      element.evaluate((node) => node.checkVisibility({visibilityProperty: true}));
    const untilNow = asked;
    const {held} = await holdRequests(page, SETTINGS);
    await reopenTab(page);
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await nextFrames(page);
    expect(await stays()).toBe(true);
    await page.unroute(SETTINGS);
    await rateLimited(page, SETTINGS);
    await page.reload();
    await expect(row).toBeVisible();
    const before = asked;
    await page.evaluate(() => new Promise((done) => setTimeout(done, 2_000)));
    expect(asked - before).toBeLessThan(5);
    expect(untilNow).toBeLessThan(10);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
  });
});

test.describe('Amounts that are still being worked out', () => {
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  test('while totals are recalculated, a total has only its label, for a screen reader too', async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.clock.setFixedTime(HOME_NOW);
    await bankData({
      accounts: [
        {
          transactions: [
            ...monthly(Array<string>(6).fill('-1000.00'), 'Example Housing'),
            ...monthly(
              ['-70.00', '-95.00', '-60.00', '-88.00', '-74.00', '-80.00'],
              'Example Energy',
            ),
          ],
        },
      ],
    });
    await stackSetting(page, SETTINGS, async (route) => {
      const response = await route.fetch();
      const settings = (await response.json()) as ReportingCurrency;
      await fulfillJson<ReportingCurrency>(route, {...settings, recalculating: true}, response);
    });

    await page.goto('/upcoming');
    const paidFold = page.getByRole('button', {name: /^Paid in November/});
    await expect(paidFold).toHaveAccessibleName('Paid in November');
    expect(await visibleText(paidFold)).not.toContain('€');

    await page.goto('/transactions');
    const {totals} = transactionList(page);
    await expect(totals.getByRole('button').first()).toHaveAccessibleName('Spending');
    await expect(totals.getByRole('button').nth(1)).toHaveAccessibleName('Income');
  });
});

test('a long bank name and long account names stay inside a narrow page, also at large text', async ({
  page,
  bankData,
}) => {
  const bankName = 'Example Landesbank Baden-Württemberg-Hohenzollern Aktiengesellschaft';
  await page.clock.setFixedTime(HOME_NOW);
  await page.setViewportSize({width: 320, height: 700});
  await bankData({
    bankName,
    accounts: [
      {name: 'Example Haushaltsgemeinschaftskonto von Hohenberg-Ostrowska'},
      {name: 'Example Second Account'},
    ],
  });
  let status: BankConnection['syncStatus'] = 'RUNNING';
  await transformBankConnections(page, (all) => all.map((one) => notSynced(status)(one)));
  const main = page.getByRole('main');
  await setTextSize(page, '150%');
  await page.goto('/transactions');
  await expect(main.getByRole('heading', {name: `${bankName} is sending`})).toBeVisible();
  await expectNoHorizontalOverflow(page);
  status = 'FAILED';
  await page.reload();
  await expect(main.getByRole('heading', {name: `from ${bankName}`})).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('an empty Transactions shows its totals column to the eye alone', async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await expect(page.getByRole('main').getByRole('heading', {name: NOTHING})).toBeVisible();
  await expect(page.getByRole('complementary', {name: 'In this view'})).toHaveCount(0);
  await expect(home(page).outline.first()).toBeVisible();
});
