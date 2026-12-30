import type {Request as ApiRequest, Page, Route} from '@playwright/test';
import type {
  BankTransactionsResponse,
  MerchantGroupsResponse,
  ReportingCurrency,
  ScopedMerchantRanking,
  ScopedRecurringSeriesLists,
  TestBankDataRequest,
} from '@wisp/contracts';

import {
  HOME_NOW,
  cashFlowBankData,
  cashFlowRows,
  paid,
  standingOutHome,
} from '../../data/home-bank-data.data';
import {TODAY, shopRow} from '../../data/test-bank-data.data';
import {
  accountsPage,
  expect,
  home,
  test,
  toDo,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {errorReply, fulfillJson, holdRequests, worstCaseReply} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {skipClock} from '../../utils/clock';
import {boxOf, layoutShifts, visibleText} from '../../utils/layout';
import {chooseCurrencyElsewhere} from '../../utils/reporting-currency';
import {breakdownRows, spentFigure, viewed} from '../../utils/trends';

const QUESTION = 'Which currency should totals use?';

const stall = () => new Promise<void>(() => {});

type BankData = (data: TestBankDataRequest) => Promise<unknown>;

async function chooseInSettings(page: Page) {
  await page
    .getByRole('region', {name: 'Main currency'})
    .getByRole('link', {name: 'Settings', exact: true})
    .click();
  const row = page.getByRole('button', {name: /^Main currency /});
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport();
  await row.click();
  await page
    .getByRole('dialog', {name: 'Main currency'})
    .getByRole('option', {name: /^GBP/})
    .click();
  await expect(row).toContainText('GBP');
}

const FIRST_MONTH = '2026-06';

async function inEuroAndPound(bankData: BankData, firstMonth = FIRST_MONTH) {
  const data = cashFlowBankData({firstMonth});
  data.accounts.push({...data.accounts[0], name: 'Example Pound Account', currency: 'GBP'});
  await bankData(data);
}

async function rowsInOneCurrency(bankData: BankData, currency: string) {
  await bankData({
    bankName: 'Example Bank',
    accounts: [
      {name: 'Example Euro Account', balance: '100.00', transactionsFetchedThrough: '2026-11-05'},
    ],
  });
  const rows = cashFlowRows({firstMonth: FIRST_MONTH}).map((row) => ({
    ...row,
    instructedAmount: row.amount.replace('-', ''),
    instructedCurrency: 'EUR',
  }));
  await bankData({
    ...cashFlowBankData({firstMonth: FIRST_MONTH}),
    bankName: 'Example Second Bank',
    accounts: [
      {name: `Example ${currency} Account`, currency, balance: '100.00', transactions: rows},
    ],
  });
}

const laterSync = (bankData: BankData) =>
  bankData({accounts: [{name: 'Example Later Account', balance: '1.00'}]});

function recordSaves(page: Page) {
  const saved: string[] = [];
  const reads: ApiRequest[] = [];
  page.on('request', (request) => {
    if (!request.url().endsWith('/reporting-currency')) return;
    if (request.method() === 'PUT')
      saved.push((request.postDataJSON() as {currency: string}).currency);
    else reads.push(request);
  });
  return {saved, reads};
}

const monthOnly = (request: ApiRequest) =>
  new URL(request.url()).searchParams.get('interval') === 'month';

test.describe('Home and Trends figures while the main currency changes', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  test('Trends asks for a currency before it adds anything up, and a saved one shows totals being recalculated', async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await inEuroAndPound(bankData, '2026-10');
    const api = recordSaves(page);
    await page.goto('/trends?period=2026-10-01');

    const setup = page.getByRole('region', {name: QUESTION});
    const month = spentFigure(page);
    await expect(setup.getByText('Choose a currency before saving.')).toBeVisible();
    await expect(home(page).spending).toBeHidden();
    await expect(month).toBeHidden();
    await setup.getByRole('button', {name: 'Save'}).click();
    await page.getByRole('dialog').getByRole('option', {name: 'GBP · British Pound'}).click();
    await setup.getByRole('button', {name: 'Use GBP'}).click();

    await expect(page.getByRole('heading', {name: 'Recalculating totals in GBP'})).toBeVisible();
    expect(api.saved).toEqual(['GBP']);
    await expect(home(page).spending).toBeHidden();
    await expect(month).toBeHidden();
  });

  test('Trends and Home show totals in the new currency once they are recalculated', async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await inEuroAndPound(bankData, '2026-10');
    expect((await chooseCurrencyElsewhere(page, 'GBP')).status()).toBe(200);
    await page.goto('/trends?period=2026-10-01');
    const month = spentFigure(page);
    const recalculating = page.getByRole('heading', {name: 'Recalculating totals in GBP'});
    await expect(recalculating).toBeVisible();
    await expect(month).toBeHidden();

    await laterSync(bankData);
    await expect(month).toBeVisible({timeout: 10_000});
    await expect(recalculating).toBeHidden();
    await expect(month).toContainText('£');
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Home', exact: true})
      .click();
    await expect(home(page).figure).toContainText('£');
  });

  test('Home and Trends show no figures before the reporting currency is known', async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await inEuroAndPound(bankData);
    const release = await holdRequests(page, '**/reporting-currency');
    try {
      await page.goto('/trends?period=2026-10-01');
      const main = page.getByRole('main');
      await expect.poll(() => release.held.length > 0).toBe(true);
      await expect(main.getByRole('region', {name: 'By category'})).toBeVisible();
      await nextFrames(page);
      await expect(home(page).spending).toHaveCount(0);
      expect(await visibleText(main)).not.toMatch(/[€£]\d/);
    } finally {
      release();
    }
    await expect(page.getByRole('region', {name: QUESTION})).toBeVisible();
    await expect(home(page).spending).toBeHidden();
    await expect(spentFigure(page)).toBeHidden();
  });

  test('Home drops figures in the old currency as soon as another is chosen from its line about the main currency', async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await rowsInOneCurrency(bankData, 'GBP');
    const api = recordSaves(page);
    await page.goto('/');
    await expect(home(page).figure).toContainText('€');

    const release = await holdRequests(page, '**/bank-transactions/spending-pace?**');
    await chooseInSettings(page);
    await expect.poll(() => api.saved).toEqual(['GBP']);
    await page.goBack();
    try {
      await expect(home(page).spending).toBeVisible();
      await expect(home(page).spending).not.toContainText('€');
    } finally {
      release();
    }
  });

  test('Home reloads its figures when a settings read lands just before the save is answered', async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await rowsInOneCurrency(bankData, 'GBP');
    const api = recordSaves(page);
    let racing = false;
    const releaseTrend = await holdRequests(page, '**/bank-transactions/balance-trend?**', {
      when: (request) => racing && monthOnly(request),
    });
    const releasePace = await holdRequests(page, '**/bank-transactions/spending-pace?**', {
      when: () => racing,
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
    try {
      await page.goto('/');
      await expect(home(page).figure).toContainText('€');

      racing = true;
      await chooseInSettings(page);
      await expect.poll(() => api.saved).toEqual(['GBP']);
      await page.goBack();

      await expect(home(page).figure).toContainText('£', {timeout: 5_000});
    } finally {
      releaseTrend();
      releasePace();
    }
  });

  test('Home drops figures in the old currency when it was changed elsewhere', async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await rowsInOneCurrency(bankData, 'USD');
    expect((await chooseCurrencyElsewhere(page, 'EUR')).status()).toBe(200);
    const api = recordSaves(page);
    await page.goto('/');
    await expect(home(page).figure).toContainText('€');

    expect((await chooseCurrencyElsewhere(page, 'USD')).status()).toBe(200);
    const releaseTrend = await holdRequests(page, '**/bank-transactions/balance-trend?**', {
      when: monthOnly,
    });
    const releasePace = await holdRequests(page, '**/bank-transactions/spending-pace?**');
    const reads = api.reads.length;
    try {
      await page
        .getByRole('navigation', {name: 'Primary'})
        .getByRole('link', {name: 'Accounts', exact: true})
        .click();
      await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
      await expect.poll(() => api.reads.length).toBeGreaterThan(reads);
      await page.goBack();

      await expect(home(page).spending).toBeVisible();
      await nextFrames(page);
      expect(await home(page).spending.innerText()).not.toContain('€');
    } finally {
      releaseTrend();
      releasePace();
    }
    await expect(home(page).figure).toContainText('$');

    await page.goto('/trends?view=left-over&period=2026-10-01');
    await expect(viewed(page, 'left-over').amount).toContainText('$');
    await expect(breakdownRows(page, 'In and out').first()).toContainText('$');
  });

  test('Home stops adding up figures when a change elsewhere is still being converted', async ({
    page,
    bankData,
  }) => {
    await page.clock.install({time: HOME_NOW});
    await bankData(standingOutHome());
    await page.goto('/');
    await expect(home(page).figure).toContainText('€');
    const standsOut = home(page).section('Stands out this month');
    await expect(standsOut).toContainText('Example Gym');

    const changed = await chooseCurrencyElsewhere(page, 'USD');
    expect(((await changed.json()) as ReportingCurrency).recalculating).toBe(true);
    await skipClock(page, 5 * 60_000 + 1_000);

    await expect(page.getByRole('heading', {name: 'Recalculating totals in USD'})).toBeVisible();
    await expect(home(page).spending).toBeVisible();
    expect(await visibleText(home(page).spending)).not.toMatch(/[€$]/);
    await expect(standsOut).toBeVisible();
    await expect(standsOut).not.toContainText('Example Gym');
    await expect(page.getByText(/^Couldn't load/)).toHaveCount(0);
    await expect(toDo(page).button).toHaveAccessibleName('To do, 1 open');
    await expect(home(page).section('Upcoming')).toContainText('Example Mobile');
    await expect(home(page).section('Latest transactions')).toContainText('Example Gym');
  });

  test('while totals are recalculated, Transactions, Upcoming and Accounts keep what is known under one line that says why', async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await page.setViewportSize({width: 1440, height: 900});
    const data = standingOutHome();
    data.accounts.push({
      name: 'Example Pound Account',
      currency: 'GBP',
      balance: '45.00',
      transactions: ['05', '06', '07', '08', '09', '10'].map((month) => ({
        ...paid(`2026-${month}-16`, '-9.50', 'Example Club', 'ENTERTAINMENT'),
        currency: 'GBP',
      })),
    });
    await bankData(data);
    expect((await chooseCurrencyElsewhere(page, 'GBP')).status()).toBe(200);
    const line = page.getByRole('heading', {name: 'Recalculating totals in GBP'});
    const main = page.getByRole('main');

    await page.goto('/transactions');
    await expect(line).toHaveCount(1);
    await expect(transactionList(page).rows.first()).toBeVisible();
    await expect
      .poll(() => visibleText(transactionList(page).totals))
      .toMatch(/^In this view Spending Income Left over \d+\stransactions$/);

    await page.goto('/upcoming');
    await expect(line).toHaveCount(1);
    await expect(
      main.getByRole('listitem').filter({hasText: 'Example Club'}).first(),
    ).toContainText('£9.50');
    await expect(
      main.getByRole('listitem').filter({hasText: 'Example Mobile'}).first(),
    ).toContainText('€');
    expect(await visibleText(main)).not.toContain('Not counted yet');

    await page.goto('/accounts');
    await expect(line).toHaveCount(1);
    await expect(accountsPage(page).account('Example Pound Account')).toContainText('£45.00');
    expect(await visibleText(main.getByRole('region', {name: 'Total balance'}))).not.toMatch(
      /\d[.,]\d/,
    );
  });

  test('dialogs wait for figures read while a change elsewhere is converted instead of showing plain numbers', async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await bankData(standingOutHome());
    let reads = 0;
    await worstCaseReply(page, '**/reporting-currency', async (route) => {
      reads += 1;
      if (reads === 1) return route.fallback();
      return stall();
    });
    const whileConverting =
      <Body extends {baseCurrency: string | null}>() =>
      async (route: Route) => {
        const response = await route.fetch();
        const body = (await response.json()) as Body;
        return fulfillJson<Body>(route, {...body, baseCurrency: null});
      };
    await worstCaseReply(page, '**/merchants?**', whileConverting<MerchantGroupsResponse>());
    await worstCaseReply(page, '**/merchants/ranking?**', whileConverting<ScopedMerchantRanking>());
    await worstCaseReply(page, '**/recurring-series?**', async (route) => {
      const lists = (await (await route.fetch()).json()) as ScopedRecurringSeriesLists;
      return fulfillJson<ScopedRecurringSeriesLists>(route, {
        ...lists,
        expenses: {...lists.expenses, baseCurrency: null},
        income: {...lists.income, baseCurrency: null},
      });
    });

    const open = async (url: string, path: string) => {
      reads = 0;
      const answered = page.waitForResponse((response) => response.url().includes(path));
      await page.goto(url);
      await answered;
    };

    await open('/trends/categories/GROCERIES', '/merchants?');
    const top = page.getByRole('region', {name: 'Top merchants'});
    await expect(top.getByText('Loading merchants')).toBeVisible();
    await expect(top.getByRole('listitem')).toHaveCount(0);

    await open('/upcoming', '/recurring-series?');
    await expect(page.getByLabel('Loading your bills and income')).toBeVisible();
    await expect(page.getByText(/^Paid in /)).toBeHidden();

    await open('/trends?period=2026-10-01&by=merchant', '/merchants/ranking?');
    const ranked = page.getByRole('region', {name: 'By merchant'});
    await expect(ranked.getByText('Loading spending by merchant')).toBeVisible();
    await expect(ranked.getByRole('listitem')).toHaveCount(0);
  });
});

test.describe('second amounts in the transactions list while the main currency changes', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({
    serviceWorkers: 'block',
    timezoneId: 'Europe/Amsterdam',
    viewport: {width: 1440, height: 900},
  });

  const abroadAndPounds = async (page: Page, bankData: BankData) => {
    await page.clock.setFixedTime(TODAY);
    const paid = (index: number, amount: string, currency: string, original: [string, string]) =>
      bankData({
        accounts: [
          {
            currency,
            name: `Example ${currency} Account`,
            transactions: [
              shopRow(index, '2026-11-09', {
                amount,
                instructedAmount: original[0],
                instructedCurrency: original[1],
              }),
            ],
          },
        ],
      });
    await paid(0, '-23.10', 'EUR', ['25.00', 'USD']);
    await paid(1, '-20.00', 'GBP', ['23.40', 'EUR']);
    return {
      abroad: transactionRow(page, 'Example Shop 1').amounts,
      pounds: transactionRow(page, 'Example Shop 2').amounts,
    };
  };

  test('their place is held while the main currency is read again after a failure', async ({
    page,
    bankData,
  }) => {
    const {abroad, pounds} = await abroadAndPounds(page, bankData);
    const places = () => Promise.all([abroad.first(), pounds.first()].map(boxOf));
    const release = await holdRequests(page, '**/reporting-currency');
    await errorReply(page, '**/reporting-currency', {times: 1});
    let held: Awaited<ReturnType<typeof places>>;
    try {
      await page.goto('/transactions');
      await expect(abroad.first()).toHaveText('-€23.10');
      await expect(abroad.nth(1)).toBeHidden();
      await expect(pounds.nth(1)).toBeHidden();
      held = await places();
    } finally {
      release();
    }
    await expect(abroad.nth(1)).toBeVisible();
    await expect(abroad).toHaveText(['-€23.10', '-$25.00']);
    await expect(pounds).toHaveText(['-£20.00', '-€23.40']);
    expect(layoutShifts(held, await places())).toEqual([]);
  });

  test('converted ones stay away while they are recalculated, original ones show', async ({
    page,
    bankData,
  }) => {
    const {abroad, pounds} = await abroadAndPounds(page, bankData);
    expect((await chooseCurrencyElsewhere(page, 'GBP')).status()).toBe(200);
    await worstCaseReply(page, '**/bank-transactions?**', async (route) => {
      const list = (await (await route.fetch()).json()) as BankTransactionsResponse;
      return fulfillJson<BankTransactionsResponse>(route, {
        ...list,
        transactions: list.transactions.map((row) => ({
          ...row,
          amountInBaseCurrency: row.amountInBaseCurrency ?? '-19.80',
        })),
      });
    });
    await page.goto('/transactions');
    await expect(pounds).toHaveText(['-£20.00', '-€23.40']);
    await expect(abroad).toHaveText(['-€23.10']);
  });
});
