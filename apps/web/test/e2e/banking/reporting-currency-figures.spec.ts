import type {Page, Route} from '@playwright/test';
import {REPORTING_CURRENCIES, type ReportingCurrency} from '@wisp/contracts';

import {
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
import {expect, home, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {routeMockedBankApp} from '../../utils/bank-connections';
import {nextFrames} from '../../utils/bank-refresh';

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

const stall = () => new Promise<void>(() => {});

const spent = (page: Page) => page.getByRole('region', {name: /^Spent in /});
const leftOver = (page: Page) => page.getByRole('region', {name: /^Left over in /});
const currencyPicker = (setup: ReturnType<Page['getByRole']>) =>
  setup.getByRole('button', {name: /^(Choose a currency|[A-Z]{3} · )/});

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

test.describe('Home and Insights figures while the main currency changes', () => {
  test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

  test('Home and Insights ask before they add anything up, then wait while totals are recalculated', async ({
    page,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await mockSyntheticHome(page);
    const api = await mockReportingCurrency(page, {...ASKING, suggestion: null});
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
    const month = spent(page);
    await expect(setup.getByText('Choose a currency before saving.')).toBeVisible();
    await expect(home(page).monthBand).toBeHidden();
    await expect(month).toBeHidden();
    await setup.getByRole('button', {name: 'Save'}).click();
    await page.getByRole('dialog').getByRole('button', {name: 'GBP British Pound'}).click();
    await setup.getByRole('button', {name: 'Use GBP'}).click();

    await expect(page.getByRole('heading', {name: 'Recalculating totals in GBP'})).toBeVisible();
    expect(api.saved).toEqual(['GBP']);
    await expect(home(page).monthBand).toBeHidden();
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
    await expect(home(page).pace).toContainText('£');
  });

  test('Home and Insights show no figures before the reporting currency is known', async ({
    page,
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
    try {
      await page.goto('/insights?period=2026-10');
      const main = page.getByRole('main');
      await expect.poll(() => asked).toBe(true);
      await expect(main.getByRole('region', {name: 'By category'})).toBeVisible();
      await nextFrames(page);
      await expect(home(page).monthBand).toHaveCount(0);
      await expect(main).not.toContainText(/[€£]\d/);
    } finally {
      release();
    }
    await expect(page.getByRole('region', {name: QUESTION})).toBeVisible();
    await expect(home(page).monthBand).toBeHidden();
    await expect(spent(page)).toBeHidden();
  });

  test('Home drops figures in the old currency as soon as another is chosen', async ({page}) => {
    await page.clock.setFixedTime(HOME_NOW);
    await mockSyntheticHome(page);
    const api = await mockReportingCurrency(
      page,
      {...ASKING, currency: 'EUR', suggestion: null},
      {recalculates: false},
    );
    await page.goto('/');
    await expect(home(page).pace).toContainText('€');

    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/bank-transactions/spending-pace?**', async (route) => {
      await held;
      return route.fallback();
    });
    const setup = page.getByRole('region', {name: QUESTION});
    await currencyPicker(setup).click();
    await page.getByRole('dialog').getByRole('button', {name: 'GBP British Pound'}).click();
    await setup.getByRole('button', {name: 'Use GBP'}).click();
    await expect.poll(() => api.saved).toEqual(['GBP']);
    try {
      await expect(home(page).pace).not.toContainText('€');
    } finally {
      release();
    }
  });

  test('Home reloads its figures when a settings read lands just before the save is answered', async ({
    page,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await mockSyntheticHome(page);
    const api = await mockReportingCurrency(
      page,
      {...ASKING, currency: 'EUR', suggestion: null},
      {recalculates: false},
    );
    const history = homeHistory();
    let racing = false;
    const answer = (route: Route, body: object) =>
      fulfillJson(route, {...body, baseCurrency: api.saved.length > 0 ? 'GBP' : 'EUR'});
    await page.route('**/bank-transactions/balance-trend?**', async (route) => {
      if (new URL(route.request().url()).searchParams.get('interval') !== 'month')
        return route.fallback();
      if (racing) {
        return stall();
      }
      return answer(route, history.trend);
    });
    await page.route('**/bank-transactions/cash-flow?**', (route) => answer(route, history.flow));
    await page.route('**/bank-transactions/spending-pace?**', async (route) => {
      if (racing) {
        return stall();
      }
      return answer(
        route,
        history.paceOf(new URL(route.request().url()).searchParams.get('asOf')!),
      );
    });
    await page.exposeFunction('raceDone', () => {
      racing = false;
    });
    await page.addInitScript(() => {
      const original = window.fetch.bind(window);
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
    await expect(home(page).pace).toContainText('€');

    racing = true;
    const setup = page.getByRole('region', {name: QUESTION});
    await currencyPicker(setup).click();
    await page.getByRole('dialog').getByRole('button', {name: 'GBP British Pound'}).click();
    await setup.getByRole('button', {name: 'Use GBP'}).click();
    await expect.poll(() => api.saved).toEqual(['GBP']);

    await expect(home(page).pace).toContainText('£', {timeout: 5_000});
  });

  test('Home drops figures in the old currency when it was changed elsewhere', async ({
    page,
    baseURL,
  }) => {
    await routeMockedBankApp(page, baseURL);
    await page.clock.setFixedTime(HOME_NOW);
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
    await expect(home(page).pace).toContainText('€');

    api.state = {...api.state, currency: 'USD'};
    currency = 'USD';
    let release!: () => void;
    held = new Promise<void>((resolve) => (release = resolve));
    const reads = api.reads;
    try {
      await page
        .getByRole('navigation', {name: 'Primary'})
        .getByRole('link', {name: 'Accounts', exact: true})
        .click();
      await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
      await expect.poll(() => api.reads).toBeGreaterThan(reads);
      await page.goBack();

      await expect(home(page).monthBand.getByText("Loading this month's spending")).toBeAttached();
      await expect(home(page).monthBand).not.toContainText(/^Spent in \w+€/);
    } finally {
      release();
    }
    await expect(home(page).pace).toContainText('$');

    await page.route('**/bank-transactions/period-spending?**', (route) =>
      fulfillJson(route, {
        ...history.periodSpendingOf('month', '2026-10-01', HOME_TODAY),
        baseCurrency: currency,
      }),
    );
    await page.goto('/insights?tab=cash&period=2026-10');
    await expect(leftOver(page)).toContainText('$');
    const went = page.getByRole('region', {name: /^Where your money went/});
    await expect(went).toBeVisible();
    expect(await went.innerText()).not.toContain('$');
  });

  test('Home stops adding up figures when a change elsewhere is still being converted', async ({
    page,
    baseURL,
  }) => {
    await routeMockedBankApp(page, baseURL);
    await page.clock.install({time: HOME_NOW});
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
    await expect(home(page).pace).toContainText('€');
    const standsOut = home(page).section('Stands out this month');
    await expect(standsOut).toContainText('Example Furniture');

    api.state = {...api.state, currency: 'USD', recalculating: true};
    currency = null;
    await page.clock.runFor(5 * 60_000 + 1_000);

    await expect(page.getByRole('heading', {name: 'Recalculating totals in USD'})).toBeVisible();
    await expect(home(page).monthBand).toBeHidden();
    await expect(standsOut).toHaveCount(0);
    await expect(home(page).section('Needs you')).toContainText('3 uncategorized');
    await expect(home(page).section('Coming up')).toContainText('Example Mobile');
    await expect(home(page).section('Latest transactions')).toContainText('Example Shop 1');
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
    let reads = 0;
    await page.route('**/reporting-currency', async (route) => {
      reads += 1;
      if (reads === 1) return route.fallback();
      return stall();
    });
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
    await expect(page.getByRole('region', {name: /^Left to pay in /})).toBeHidden();

    await open('/insights?period=2026-10&by=merchant', '/merchants/ranking?');
    const ranked = page.getByRole('region', {name: 'By merchant'});
    await expect(ranked.getByText('Loading spending by merchant')).toBeVisible();
    await expect(ranked.getByRole('listitem')).toHaveCount(0);
  });
});
