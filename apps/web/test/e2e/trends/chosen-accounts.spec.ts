import type {Page} from '@playwright/test';
import type {ReportingCurrency, TestBankDataRequest} from '@wisp/contracts';

import {OCTOBER_NOW, lateSavingsHome} from '../../data/home-bank-data.data';
import {expect, test} from '../../fixtures';
import {
  fulfillJson,
  holdRequests,
  rateLimited,
  stackSetting,
  transformBankConnections,
} from '../../utils/api-mocks';
import {chosenAddress} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const FIGURES = [
  '**/bank-transactions/spending-pace?**',
  '**/bank-transactions/period-spending?**',
  '**/bank-transactions/breakdown?**',
  '**/bank-transactions/balance-trend?**',
];
const PATHS = {
  Trends: '/trends?',
  Income: '/trends?view=income&',
  Balance: '/trends?view=balance&',
  'a category': '/trends/categories/GROCERIES?',
  Home: '/?',
};
const GONE = '00000000-0000-4000-8000-000000000000';
const EMPTY: TestBankDataRequest = {
  bankName: 'Example Second Bank',
  accounts: [{alias: 'Example Holiday'}],
};
const nothing = () => undefined;
const same = (id: string) => id;

type State = {
  data?: TestBankDataRequest[];
  chosen?: (lastAccount: string) => string;
  prepare?: (page: Page) => Promise<unknown>;
  says: RegExp | null;
  chip?: string;
};

const STATES: Record<string, State> = {
  'the figures are loading': {
    prepare: (page) => Promise.all(FIGURES.map((url) => holdRequests(page, url))),
    says: null,
  },
  'the figures fail to load': {
    prepare: (page) => Promise.all(FIGURES.map((url) => rateLimited(page, url))),
    says: /Couldn't load/,
  },
  'the chosen account has no data': {says: /No data|no data|appears/},
  'the chosen account is gone': {
    chosen: () => GONE,
    says: /Couldn't load/,
    chip: 'One bank account',
  },
  'totals are recalculated': {
    prepare: (page) =>
      stackSetting(page, '**/reporting-currency', async (route) => {
        const response = await route.fetch();
        const settings = (await response.json()) as ReportingCurrency;
        await fulfillJson<ReportingCurrency>(route, {...settings, recalculating: true}, response);
      }),
    says: /Recalculating totals in EUR/,
  },
  "a bank's first transactions are on their way": {
    data: [EMPTY],
    prepare: (page) =>
      transformBankConnections(page, (connections) =>
        connections.map((connection) => ({
          ...connection,
          lastSyncedAt: null,
          lastSuccessfulSyncAt: null,
          syncStatus: 'RUNNING',
        })),
      ),
    says: /is sending your transactions/,
  },
};

for (const [
  state,
  {data = [...lateSavingsHome(), EMPTY], chosen = same, prepare, ...expected},
] of Object.entries(STATES))
  for (const [place, path] of Object.entries(PATHS))
    test(`while ${state}, the chosen account stays a filter chip on ${place} and can be removed`, async ({
      page,
      bankData,
    }) => {
      const {says, chip: label = 'Example Holiday'} = expected;
      const made = [];
      for (const bank of data) made.push(await bankData(bank));
      const account = chosen(made[made.length - 1].bankAccounts[0].id);
      await page.clock.setFixedTime(OCTOBER_NOW);
      await (prepare ?? nothing)(page);
      await page.goto(`${path}${chosenAddress([account])}`);
      const chip = page.getByRole('main').getByRole('group', {name: 'Filters in force'});
      await expect(page.getByRole('main')).toContainText(says ?? '');
      await expect(chip).toHaveText(label);
      await chip.getByRole('button', {name: /^Remove account, /}).click();
      await expect(chip).toHaveCount(0);
      await expect(page).not.toHaveURL(/accounts=/);
    });
