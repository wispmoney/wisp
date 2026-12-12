import type {Page, Route} from '@playwright/test';
import {REPORTING_CURRENCIES, type ReportingCurrency} from '@wisp/contracts';
import {addDays, format, subMonths} from 'date-fns';

import {
  HOME_CONNECTION,
  HOME_NOW,
  HOME_TODAY,
  MARKET_ID,
  NO_STANDS_OUT,
  homeHistory,
  homeRanking,
  homeRecurring,
  homeStandsOut,
  mockPeriodLists,
  mockSyntheticHome,
} from '../../data/home-history.data';
import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {HomePage} from '../../pages/home.page';
import {LoginPage} from '../../pages/login.page';
import {mockAccountsApi} from '../../utils/accounts';
import {fulfillJson, mockBankConnections, mockJson} from '../../utils/api-mocks';
import {
  accountRow,
  chooseDeleteEverything,
  openRemoval,
  routeMockedBankApp,
} from '../../utils/bank-connections';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';

const QUESTION = 'Which currency should Wisp use for totals?';

const ASKING: ReportingCurrency = {
  currency: null,
  confirmed: false,
  setupRequired: true,
  currencyUnavailable: false,
  suggestion: 'GBP',
  connectedCurrencies: ['EUR', 'GBP'],
  options: ['EUR', 'GBP', ...REPORTING_CURRENCIES.filter((code) => !['EUR', 'GBP'].includes(code))],
  recalculating: false,
};

async function mockReportingCurrency(
  page: Page,
  initial: ReportingCurrency,
  {recalculates = true}: {recalculates?: boolean} = {},
) {
  const api = {state: initial, saved: [] as string[], reads: 0, failSaves: 0};
  await page.route('**/reporting-currency', async (route) => {
    if (route.request().method() === 'PUT' && api.failSaves > 0) {
      api.failSaves -= 1;
      return fulfillJson(route, {message: 'Internal server error'}, 500);
    }
    if (route.request().method() === 'PUT') {
      const {currency} = route.request().postDataJSON() as {currency: string};
      api.saved.push(currency);
      api.state = {
        ...api.state,
        currency,
        confirmed: true,
        setupRequired: false,
        currencyUnavailable: false,
        suggestion: null,
        recalculating: recalculates && currency !== api.state.currency,
      };
    } else {
      api.reads += 1;
    }
    return fulfillJson(route, api.state);
  });
  return api;
}

test.describe('fully mocked', () => {
  test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

  test('the Main currency row says how long to wait when its read is rate-limited', async ({
    page,
    baseURL,
  }) => {
    await routeMockedBankApp(page, baseURL);
    await mockBankConnections(page, () => [HOME_CONNECTION]);
    await mockJson(page, '**/reporting-currency', {retryAfterSeconds: 30}, 429);
    await page.goto('/settings/profile');

    await expect(page.getByRole('main')).toContainText(
      "Main currencyCouldn't load. Too many requests for now. Try again in about 30 seconds.",
    );
    expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);
  });

  test('asks on Connections which currency totals use, keeps the pick through a refetch and a failed save, and saves it', async ({
    page,
    baseURL,
  }) => {
    // The bank's first sync is still running and finishes while the owner chooses.
    test.setTimeout(30_000);
    await routeMockedBankApp(page, baseURL);
    let syncing = true;
    await mockBankConnections(page, () => [
      syncing
        ? {...HOME_CONNECTION, syncStatus: 'RUNNING'}
        : {...HOME_CONNECTION, lastSyncedAt: '2026-11-05T12:00:00.000Z'},
    ]);
    const api = await mockReportingCurrency(page, ASKING);
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/accounts');

    const setup = page.getByRole('region', {name: QUESTION});
    await expect(setup).toContainText('Your accounts are in EUR and GBP.');
    const title = await boxOf(page.getByRole('heading', {name: 'Accounts', level: 1}));
    const bank = await boxOf(page.locator('[data-testid^="bank-group-"]').first());
    const box = await boxOf(setup);
    expect(box.y).toBeGreaterThan(title.y + title.height);
    expect(box.y + box.height).toBeLessThan(bank.y);

    const picker = setup.getByTestId('reporting-currency-picker');
    await expect(picker).toHaveText('GBP · British Pound');
    await expect(setup.getByText('Suggested from your recent transactions.')).toBeVisible();
    const save = setup.getByTestId('reporting-currency-save');
    await expect(save).toHaveText('Use GBP');

    await picker.click();
    const dialog = page.getByRole('dialog', {name: 'Main currency'});
    await expect(
      dialog.getByRole('region', {name: 'Your accounts'}).getByRole('button'),
    ).toHaveText([/^EUR\s*Euro$/, /^GBP\s*British Pound$/]);
    await dialog.getByTestId('currency-search').fill('yen');
    await expect(dialog.getByRole('button', {name: 'JPY Japanese Yen'})).toBeVisible();
    await dialog.getByTestId('currency-search').fill('');
    await dialog.getByRole('button', {name: 'EUR Euro'}).click();
    await expect(dialog).toBeHidden();
    await expect(picker).toHaveText('EUR · Euro');
    await expect(save).toHaveText('Use EUR');
    await expect(setup.getByText('Suggested from your recent transactions.')).toBeHidden();

    // The sync finishes and the next answer suggests something else; the owner's pick stays.
    api.state = {...api.state, suggestion: 'USD'};
    const reads = api.reads;
    syncing = false;
    await expect.poll(() => api.reads, {timeout: 10_000}).toBeGreaterThan(reads);
    await expect(picker).toHaveText('EUR · Euro');

    api.failSaves = 1;
    await save.click();
    await expect(setup.getByRole('alert')).toHaveText("Couldn't save the currency. Try again.");
    expect(
      await countAfterToasts(page, page.getByText("Couldn't save the currency. Try again.")),
    ).toBe(1);
    expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);
    await expect(picker).toHaveText('EUR · Euro');

    await save.click();
    await expect(setup).toBeHidden();
    expect(api.saved).toEqual(['EUR']);
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  });

  test('asks again once Wisp can no longer convert into the chosen currency, suggesting another', async ({
    page,
    baseURL,
  }) => {
    await routeMockedBankApp(page, baseURL);
    await mockBankConnections(page, () => [HOME_CONNECTION]);
    const api = await mockReportingCurrency(page, {
      ...ASKING,
      currency: 'RUB',
      currencyUnavailable: true,
      suggestion: 'EUR',
      connectedCurrencies: ['EUR'],
      options: [...REPORTING_CURRENCIES],
    });
    await page.goto('/accounts');

    const setup = page.getByRole('region', {name: QUESTION});
    await expect(setup).toContainText(
      "Wisp can't convert amounts into RUB, because the European Central Bank doesn't publish its exchange rates.",
    );
    await expect(setup.getByTestId('reporting-currency-picker')).toHaveText('EUR · Euro');
    await expect(setup.getByText('Suggested from your recent transactions.')).toBeVisible();

    await page.goto('/settings/profile');
    await expect(page.getByTestId('account-reporting-currency')).toHaveText('RUB');
    await page.getByTestId('edit-reporting-currency-button').click();
    const dialog = page.getByRole('dialog', {name: 'Main currency'});
    await expect(dialog.getByRole('button', {name: 'EUR Euro'})).toBeVisible();
    await expect(dialog.locator('[aria-current="true"]')).toHaveCount(0);

    await page.goto('/accounts');
    await setup.getByRole('button', {name: 'Use EUR'}).click();
    await expect(setup).toBeHidden();
    expect(api.saved).toEqual(['EUR']);
  });

  test('Home and Insights ask before they add anything up, then wait while totals are recalculated', async ({
    page,
    homePage,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await mockSyntheticHome(page);
    // The two currencies tie, so nothing is suggested.
    const api = await mockReportingCurrency(page, {...ASKING, suggestion: null});
    // The history answers in no currency until one is chosen and its amounts are converted.
    const history = homeHistory();
    let currency: string | null = null;
    await page.route('**/bank-transactions/balance-trend?**', (route) =>
      new URL(route.request().url()).searchParams.get('interval') === 'month'
        ? fulfillJson(route, {...history.trend, baseCurrency: currency})
        : route.fallback(),
    );
    await page.route('**/bank-transactions/cash-flow?**', (route) =>
      fulfillJson(route, {...history.flow, baseCurrency: currency}),
    );
    await page.route('**/bank-transactions/spending-pace?**', (route) =>
      fulfillJson(route, {
        ...history.paceOf(new URL(route.request().url()).searchParams.get('asOf')!),
        baseCurrency: currency,
      }),
    );
    await page.route('**/bank-transactions/period-spending?**', (route) =>
      fulfillJson(route, {
        ...history.periodSpendingOf('month', '2026-10-01', HOME_TODAY),
        baseCurrency: currency,
      }),
    );
    await page.goto('/insights?period=2026-10');

    const setup = page.getByRole('region', {name: QUESTION});
    const month = page.getByTestId('spending-figure');
    await expect(setup.getByText('Choose a currency before saving.')).toBeVisible();
    await expect(homePage.monthBand).toBeHidden();
    await expect(month).toBeHidden();
    await setup.getByRole('button', {name: 'Save'}).click();
    await page.getByRole('dialog').getByRole('button', {name: 'GBP British Pound'}).click();
    await setup.getByRole('button', {name: 'Use GBP'}).click();

    await expect(page.getByRole('heading', {name: 'Recalculating totals in GBP'})).toBeVisible();
    expect(api.saved).toEqual(['GBP']);
    await expect(homePage.monthBand).toBeHidden();
    await expect(month).toBeHidden();

    currency = 'GBP';
    api.state = {...api.state, recalculating: false};
    await expect(month).toBeVisible({timeout: 10_000});
    await expect(page.getByRole('heading', {name: 'Recalculating totals in GBP'})).toBeHidden();
    await expect(month).toContainText('£');
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Home', exact: true})
      .click();
    await expect(homePage.paceFigure).toContainText('£');
  });

  test('Home and Insights show no figures before the reporting currency is known', async ({
    page,
    homePage,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await mockSyntheticHome(page);
    await mockReportingCurrency(page, {...ASKING, suggestion: null});
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let asked = false;
    await page.route('**/reporting-currency', async (route) => {
      asked = true;
      await held;
      return route.fallback();
    });
    await page.goto('/insights?period=2026-10');

    const main = page.getByRole('main');
    // Whether the history may be added up is still unknown: the headings stand and no amount shows.
    await expect.poll(() => asked).toBe(true);
    await page.waitForTimeout(300);
    await expect(homePage.monthBand).toHaveCount(0);
    await expect(main.getByRole('region', {name: 'By category'})).toBeVisible();
    await expect(main).not.toContainText(/[€£]\d/);
    release();
    await expect(page.getByRole('region', {name: QUESTION})).toBeVisible();
    await expect(homePage.monthBand).toBeHidden();
    await expect(page.getByTestId('spending-figure')).toBeHidden();
  });

  test('Home drops figures in the old currency as soon as another is chosen', async ({
    page,
    homePage,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await mockSyntheticHome(page);
    // EUR was used automatically; a GBP account has since appeared, so Home asks while showing its figures.
    // Every amount is in GBP already, so a change has nothing to recalculate.
    const api = await mockReportingCurrency(
      page,
      {...ASKING, currency: 'EUR', suggestion: null},
      {recalculates: false},
    );
    await page.goto('/');
    await expect(homePage.paceFigure).toContainText('€');

    // The new figures take a while; meanwhile none of the EUR ones may be shown under GBP.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/bank-transactions/spending-pace?**', async (route) => {
      await held;
      return route.fallback();
    });
    const setup = page.getByRole('region', {name: QUESTION});
    await setup.getByTestId('reporting-currency-picker').click();
    await page.getByRole('dialog').getByRole('button', {name: 'GBP British Pound'}).click();
    await setup.getByRole('button', {name: 'Use GBP'}).click();
    await expect.poll(() => api.saved).toEqual(['GBP']);
    try {
      await expect(homePage.pace).not.toContainText('€');
    } finally {
      release();
    }
  });

  test('Home reloads its figures when a settings read lands just before the save is answered', async ({
    page,
    homePage,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await mockSyntheticHome(page);
    const api = await mockReportingCurrency(
      page,
      {...ASKING, currency: 'EUR', suggestion: null},
      {recalculates: false},
    );
    // Home's history answers in the saved currency; reads started during the race never answer on their own.
    const history = homeHistory();
    let racing = false;
    const answer = (route: Route, body: object) =>
      fulfillJson(route, {...body, baseCurrency: api.saved.length > 0 ? 'GBP' : 'EUR'});
    await page.route('**/bank-transactions/balance-trend?**', async (route) => {
      if (new URL(route.request().url()).searchParams.get('interval') !== 'month')
        return route.fallback();
      if (racing) {
        await new Promise((resolve) => setTimeout(resolve, 30_000));
        return route.fallback().catch(() => undefined);
      }
      return answer(route, history.trend);
    });
    await page.route('**/bank-transactions/cash-flow?**', (route) => answer(route, history.flow));
    await page.route('**/bank-transactions/spending-pace?**', async (route) => {
      if (racing) {
        await new Promise((resolve) => setTimeout(resolve, 30_000));
        return route.fallback().catch(() => undefined);
      }
      return answer(
        route,
        history.paceOf(new URL(route.request().url()).searchParams.get('asOf')!),
      );
    });
    await page.exposeFunction('raceDone', () => {
      racing = false;
    });
    // Once the save is answered, the page refocuses; the settings read it starts is delivered together with the
    // save's answer and ahead of it, before React runs any effect.
    await page.addInitScript(() => {
      const original = window.fetch.bind(window);
      // Set while a save waits for the settings read it started; takes that read's answer and its delivery.
      let race:
        ((read: {response: Response; deliver: (response: Response) => void}) => void) | null = null;
      window.fetch = async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (!url.endsWith('/reporting-currency')) return original(input, init);
        if (init?.method === 'PUT') {
          const save = await original(input, init);
          const read = new Promise<{response: Response; deliver: (response: Response) => void}>(
            (resolve) => (race = resolve),
          );
          window.dispatchEvent(new Event('visibilitychange'));
          const {response, deliver} = await read;
          const body = await response.text();
          await (window as unknown as {raceDone: () => Promise<void>}).raceDone();
          race = null;
          // The read's answer first, then the save's, in the same task.
          deliver(new Response(body, {status: response.status, headers: response.headers}));
          for (let tick = 0; tick < 50; tick += 1) await Promise.resolve();
          return save;
        }
        const settle = race;
        if (!settle) return original(input, init);
        const response = await original(input, init);
        return new Promise<Response>((deliver) => settle({response, deliver}));
      };
    });
    await page.goto('/');
    await expect(homePage.paceFigure).toContainText('€');

    racing = true;
    const setup = page.getByRole('region', {name: QUESTION});
    await setup.getByTestId('reporting-currency-picker').click();
    await page.getByRole('dialog').getByRole('button', {name: 'GBP British Pound'}).click();
    await setup.getByRole('button', {name: 'Use GBP'}).click();
    await expect.poll(() => api.saved).toEqual(['GBP']);

    await expect(homePage.paceFigure).toContainText('£', {timeout: 5_000});
  });

  test('stops asking once the bank in the other currency is removed', async ({page, baseURL}) => {
    await routeMockedBankApp(page, baseURL);
    const gbpBank = {
      ...HOME_CONNECTION,
      id: '00000000-0000-4000-8000-0000000000c2',
      aspspName: 'Example Second Bank',
      bankAccounts: [
        {
          ...HOME_CONNECTION.bankAccounts[0],
          id: '00000000-0000-4000-8000-0000000000a2',
          currency: 'GBP',
        },
      ],
    };
    let connections = [HOME_CONNECTION, gbpBank];
    // The account page's own reads; the connections answer below.
    await mockAccountsApi(page, () => ({connections: []}));
    await mockBankConnections(page, () => connections);
    const api = await mockReportingCurrency(page, ASKING);
    await page.route(`**/bank-connections/${gbpBank.id}`, async (route) => {
      if (route.request().method() !== 'DELETE') return route.fallback();
      // With one currency left, the API uses it and stops asking.
      connections = [HOME_CONNECTION];
      api.state = {
        ...api.state,
        currency: 'EUR',
        setupRequired: false,
        suggestion: null,
        connectedCurrencies: ['EUR'],
      };
      return route.fulfill({status: 204, body: ''});
    });
    await page.goto('/accounts');
    const setup = page.getByRole('region', {name: QUESTION});
    await expect(setup).toBeVisible();

    await chooseDeleteEverything(await openRemoval(page, gbpBank.bankAccounts[0].id));
    await page.getByRole('button', {name: 'Delete permanently', exact: true}).click();

    await expect(page).toHaveURL(/\/accounts$/);
    await expect(accountRow(page, gbpBank.bankAccounts[0].id)).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText(QUESTION)).toHaveCount(0);
  });

  test('Home drops figures in the old currency when it was changed elsewhere', async ({
    page,
    homePage,
    baseURL,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    // Fails on any request the mocks miss, instead of letting it take the app offline.
    await routeMockedBankApp(page, baseURL);
    await mockSyntheticHome(page);
    const api = await mockReportingCurrency(page, {
      ...ASKING,
      currency: 'EUR',
      confirmed: true,
      setupRequired: false,
      suggestion: null,
      connectedCurrencies: ['EUR'],
    });
    const history = homeHistory();
    let currency = 'EUR';
    let held: Promise<void> = Promise.resolve();
    await page.route('**/bank-transactions/balance-trend?**', async (route) => {
      if (new URL(route.request().url()).searchParams.get('interval') !== 'month')
        return route.fallback();
      await held;
      return fulfillJson(route, {...history.trend, baseCurrency: currency});
    });
    await page.route('**/bank-transactions/cash-flow?**', (route) =>
      fulfillJson(route, {...history.flow, baseCurrency: currency}),
    );
    await page.route('**/bank-transactions/spending-pace?**', async (route) => {
      await held;
      return fulfillJson(route, {
        ...history.paceOf(new URL(route.request().url()).searchParams.get('asOf')!),
        baseCurrency: currency,
      });
    });
    await page.goto('/');
    await expect(homePage.paceFigure).toContainText('€');

    // Another tab or device changes the currency to USD, and its amounts are converted. Accounts reads it.
    api.state = {...api.state, currency: 'USD'};
    currency = 'USD';
    let release!: () => void;
    held = new Promise<void>((resolve) => (release = resolve));
    const reads = api.reads;
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts', exact: true})
      .click();
    await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
    await expect.poll(() => api.reads).toBeGreaterThan(reads);
    await page.goBack();

    // Until the USD figures arrive, the spending pace shows neither the EUR ones nor a mix under one name.
    await expect(homePage.monthBand).toBeVisible();
    await page.waitForTimeout(300);
    expect(await homePage.pace.innerText()).not.toContain('€');
    release();
    await expect(homePage.paceFigure).toContainText('$');

    // The categories are still the ones read in EUR.
    await page.route('**/bank-transactions/period-spending?**', (route) =>
      fulfillJson(route, {
        ...history.periodSpendingOf('month', '2026-10-01', HOME_TODAY),
        baseCurrency: currency,
      }),
    );
    await page.goto('/insights?tab=cash&period=2026-10');
    await expect(page.getByTestId('left-over-figure')).toContainText('$');
    const went = page.getByRole('region', {name: /^Where the money went/});
    await expect(went).toBeVisible();
    expect(await went.innerText()).not.toContain('$');
  });

  test('Home stops adding up figures when a change elsewhere is still being converted', async ({
    page,
    homePage,
    baseURL,
  }) => {
    await page.clock.install({time: HOME_NOW});
    await routeMockedBankApp(page, baseURL);
    await mockSyntheticHome(page);
    const api = await mockReportingCurrency(page, {
      ...ASKING,
      currency: 'EUR',
      confirmed: true,
      setupRequired: false,
      suggestion: null,
      connectedCurrencies: ['EUR'],
    });
    const history = homeHistory();
    let currency: string | null = 'EUR';
    await page.route('**/bank-transactions/balance-trend?**', (route) =>
      new URL(route.request().url()).searchParams.get('interval') === 'month'
        ? fulfillJson(route, {...history.trend, baseCurrency: currency})
        : route.fallback(),
    );
    await page.route('**/bank-transactions/cash-flow?**', (route) =>
      fulfillJson(route, {...history.flow, baseCurrency: currency}),
    );
    await page.route('**/bank-transactions/spending-pace?**', (route) =>
      fulfillJson(route, {
        ...history.paceOf(new URL(route.request().url()).searchParams.get('asOf')!),
        baseCurrency: currency,
      }),
    );
    await page.route('**/bank-transactions/stands-out?**', (route) =>
      fulfillJson(route, currency ? homeStandsOut() : {...NO_STANDS_OUT, baseCurrency: null}),
    );
    await page.goto('/');
    await expect(homePage.paceFigure).toContainText('€');
    const standsOut = homePage.section('Stands out this month');
    await expect(standsOut).toContainText('Example Furniture');

    // Another device switched to USD; until its amounts are converted, figures come back in no currency.
    api.state = {...api.state, currency: 'USD', recalculating: true};
    currency = null;
    await page.clock.runFor(5 * 60_000 + 1_000);

    await expect(page.getByRole('heading', {name: 'Recalculating totals in USD'})).toBeVisible();
    await expect(homePage.monthBand).toBeHidden();
    await expect(standsOut).toHaveCount(0);
    await expect(homePage.section('Needs you')).toContainText('3 uncategorized');
    await expect(homePage.section('Coming up')).toContainText('Example Mobile');
    await expect(homePage.section('Latest transactions')).toContainText('Example Shop 1');
  });

  test('dialogs wait for figures read while a change elsewhere is converted instead of showing plain numbers', async ({
    page,
    baseURL,
  }) => {
    await routeMockedBankApp(page, baseURL);
    await mockSyntheticHome(page);
    await mockReportingCurrency(page, {
      ...ASKING,
      currency: 'EUR',
      confirmed: true,
      setupRequired: false,
      suggestion: null,
      connectedCurrencies: ['EUR'],
    });
    // Each opening reads the settings once; the refetch its first partial answer prompts stays slow.
    let reads = 0;
    await page.route('**/reporting-currency', async (route) => {
      reads += 1;
      if (reads === 1) return route.fallback();
      await new Promise((resolve) => setTimeout(resolve, 30_000));
      return route.fallback().catch(() => undefined);
    });
    // Another device switched currency; rankings and recurring lists come back in no currency until converted.
    const recurring = homeRecurring();
    await page.route('**/recurring-series?**', (route) =>
      fulfillJson(route, {
        expenses: {...recurring.expenses, baseCurrency: null},
        income: {...recurring.income, baseCurrency: null},
      }),
    );
    await page.route('**/merchants/ranking?**', (route) =>
      fulfillJson(route, {
        ...homeRanking(new URL(route.request().url()).searchParams),
        baseCurrency: null,
      }),
    );
    await mockPeriodLists(page, {});
    await page.route('**/merchants?**', (route) =>
      fulfillJson(route, {
        baseCurrency: null,
        merchants: [
          {
            id: MARKET_ID,
            name: 'Example Market',
            kind: 'MERCHANT',
            logoUrl: null,
            spent: '500.00',
            received: '0.00',
            count: 9,
            lastDate: '2026-11-01',
          },
        ],
        total: 1,
      }),
    );

    const open = async (url: string, path: string) => {
      reads = 0;
      const answered = page.waitForResponse((response) => response.url().includes(path));
      await page.goto(url);
      await answered;
    };

    await open('/insights/categories/GROCERIES', '/merchants?');
    const top = page.getByRole('region', {name: 'Top merchants'});
    await expect(top.getByText('Loading merchants')).toBeVisible();
    await expect(top.getByRole('listitem')).toHaveCount(0);

    await open('/recurring', '/recurring-series?');
    await expect(page.getByLabel('Loading recurring payments')).toBeVisible();
    await expect(page.getByTestId('recurring-figure')).toBeHidden();

    await open('/insights?period=2026-10&by=merchant', '/merchants/ranking?');
    const ranked = page.getByRole('region', {name: 'By merchant'});
    await expect(ranked.getByText('Loading spending by merchant')).toBeVisible();
    await expect(ranked.getByRole('listitem')).toHaveCount(0);
  });

  for (const width of [390, 320]) {
    test(`the question fits a ${width}px phone with many account currencies`, async ({
      page,
      baseURL,
    }) => {
      await page.clock.setFixedTime(HOME_NOW);
      await page.setViewportSize({width, height: 844});
      await routeMockedBankApp(page, baseURL);
      await mockBankConnections(page, [HOME_CONNECTION]);
      const connected = ['CHF', 'CZK', 'DKK', 'EUR', 'GBP', 'HUF', 'NOK', 'PLN', 'RON', 'SEK'];
      await mockReportingCurrency(page, {
        ...ASKING,
        connectedCurrencies: connected,
        options: [
          ...connected,
          ...REPORTING_CURRENCIES.filter((code) => !connected.includes(code)),
        ],
        suggestion: 'CZK',
      });
      await page.goto('/accounts');

      const setup = page.getByRole('region', {name: QUESTION});
      await expect(setup.getByTestId('reporting-currency-picker')).toHaveText('CZK · Czech Koruna');
      await expectNoHorizontalOverflow(page);
      for (const button of await setup.getByRole('button').all()) {
        expect((await boxOf(button)).height).toBeGreaterThanOrEqual(44);
      }
    });
  }
});

/** A statement of one account with the same payment every month, due again in five days. */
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

test.describe('against the API', () => {
  test('before a main currency is chosen, Home asks for one and still shows what is coming up and the latest transactions', async ({
    page,
    homePage,
    freshAccount: _account,
  }) => {
    // In one request: a first import on its own would settle on its currency automatically.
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
    await expect(homePage.monthBand).toHaveCount(0);
    const coming = homePage.section('Coming up');
    await expect(coming.getByRole('listitem').filter({hasText: 'Example Gym'})).toContainText(
      '€12.99',
    );
    await expect(coming.getByRole('listitem').filter({hasText: 'Example Club'})).toContainText(
      '£12.99',
    );
    await expect(homePage.section('Latest transactions').getByRole('listitem')).toHaveCount(8);
  });

  test('saves a reporting currency from Settings, keeps it after reload and on another device', async ({
    page,
    browser,
    freshAccount,
    accountSettingsPage,
  }) => {
    await accountSettingsPage.navigate();
    const value = page.getByTestId('account-reporting-currency');
    await expect(value).toHaveText('Not chosen yet');

    const edit = page.getByTestId('edit-reporting-currency-button');
    await edit.click();
    const dialog = page.getByRole('dialog', {name: 'Main currency'});
    await expect(dialog).toContainText('A change recalculates totals, which can take a minute.');
    await expect(dialog.locator('[aria-current="true"]')).toHaveCount(0);
    await expect(dialog.getByTestId('currency-search')).not.toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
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
    await dialog.getByTestId('currency-search').fill('pound');
    const gbp = dialog.getByRole('button', {name: 'GBP British Pound'});
    await animationsSettled(dialog);
    const before = await boxOf(gbp);
    await gbp.click();
    try {
      await expect(gbp).toContainText('Saving…');
      await expect(gbp).toBeDisabled();
      expect(await boxOf(gbp)).toEqual(before);
    } finally {
      release();
    }
    await expect(dialog).toBeHidden();
    await expect(value).toHaveText('GBP');
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);

    await page.reload();
    await expect(value).toHaveText('GBP');
    await edit.click();
    await expect(dialog.getByRole('button', {name: 'GBP British Pound'})).toBeFocused();
    await expect(dialog.getByRole('button', {name: 'GBP British Pound'})).toHaveAttribute(
      'aria-current',
      'true',
    );
    await expect(dialog.getByTestId('currency-search')).not.toBeFocused();
    await dialog.getByRole('button', {name: 'GBP British Pound'}).click();
    await expect(dialog).toBeHidden();

    const other = await browser.newContext({storageState: {cookies: [], origins: []}});
    try {
      const otherPage = await other.newPage();
      await new LoginPage(otherPage).login(freshAccount.email, freshAccount.password);
      await new HomePage(otherPage).expectToBeOnPage();
      await otherPage.goto('/settings/profile');
      await expect(otherPage.getByTestId('account-reporting-currency')).toHaveText('GBP');
    } finally {
      await other.close();
    }
  });

  test('reports a failed save from Settings once: inside the open list, or as a toast once it has closed', async ({
    page,
    freshAccount: _account,
    accountSettingsPage,
  }) => {
    await accountSettingsPage.navigate();
    await expect(page.getByTestId('account-reporting-currency')).toHaveText('Not chosen yet');
    const failure = "Couldn't save the currency. Try again.";
    let release!: () => void;
    let hold: Promise<void> | null = null;
    await page.route(`${API_URL}/reporting-currency`, async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      await hold;
      return fulfillJson(route, {message: 'Internal server error'}, 500);
    });

    await page.getByTestId('edit-reporting-currency-button').click();
    const dialog = page.getByRole('dialog', {name: 'Main currency'});
    await dialog.getByTestId('currency-search').fill('pound');
    await dialog.getByRole('button', {name: 'GBP British Pound'}).click();
    await expect(dialog.getByRole('alert')).toHaveText(failure);
    expect(await countAfterToasts(page, page.getByText(failure))).toBe(1);
    expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);

    hold = new Promise<void>((resolve) => (release = resolve));
    try {
      await dialog.getByRole('button', {name: 'GBP British Pound'}).click();
      await expect(dialog.getByRole('alert')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    } finally {
      release();
    }
    await expect(page.locator('[data-sonner-toast]')).toHaveText(failure);
    expect(await countAfterToasts(page, page.getByText(failure))).toBe(1);
    await expect(page.getByTestId('account-reporting-currency')).toHaveText('Not chosen yet');
  });
});
