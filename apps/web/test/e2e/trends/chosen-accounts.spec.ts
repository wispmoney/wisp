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
import {animationsSettled, boxOf} from '../../utils/layout';
import {chosenAddress} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const FIGURES = [
  '**/bank-transactions/spending-pace?**',
  '**/bank-transactions/period-spending?**',
  '**/bank-transactions/breakdown?**',
  '**/bank-transactions/balance-trend?**',
];
const ACCOUNTS = /^Filter by account/;
const PATHS = {
  Trends: {path: '/trends?', next: ACCOUNTS, isOffAtFirst: true},
  Income: {path: '/trends?view=income&', next: ACCOUNTS, isOffAtFirst: true},
  Balance: {path: '/trends?view=balance&', next: ACCOUNTS, isOffAtFirst: true},
  'a category': {path: '/trends/categories/GROCERIES?', next: ACCOUNTS, isOffAtFirst: false},
  Home: {path: '/?', next: /^Period, /, isOffAtFirst: true},
};
const RECALCULATING = /Recalculating totals in EUR/;
const ARRIVING = /(is|are) sending your transactions/;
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

const chipOf = (page: Page) =>
  page.getByRole('main').getByRole('group', {name: 'Filters in force'});

const focusAfterRemoval = (
  page: Page,
  {next, isOffAtFirst}: (typeof PATHS)[keyof typeof PATHS],
  says: RegExp | null,
) =>
  says === ARRIVING && isOffAtFirst
    ? page.getByRole('heading', {name: ARRIVING})
    : page.getByRole('button', {name: next});

const recalculate = (page: Page, isRunning: () => boolean) =>
  stackSetting(page, '**/reporting-currency', async (route) => {
    const response = await route.fetch();
    const settings = (await response.json()) as ReportingCurrency;
    await fulfillJson<ReportingCurrency>(
      route,
      {...settings, recalculating: isRunning()},
      response,
    );
  });

const fetchFirst = (page: Page, isRunning: () => boolean) =>
  transformBankConnections(page, (connections) =>
    isRunning()
      ? connections.map((connection) => ({
          ...connection,
          lastSyncedAt: null,
          lastSuccessfulSyncAt: null,
          syncStatus: 'RUNNING',
        }))
      : connections,
  );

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
    prepare: (page) => recalculate(page, () => true),
    says: RECALCULATING,
  },
  "a bank's first transactions are on their way": {
    data: [EMPTY],
    prepare: (page) => fetchFirst(page, () => true),
    says: ARRIVING,
  },
};

for (const [
  state,
  {data = [...lateSavingsHome(), EMPTY], chosen = same, prepare, ...expected},
] of Object.entries(STATES))
  for (const [place, at] of Object.entries(PATHS))
    test(`while ${state}, the chosen account stays a filter chip on ${place}, and removing it moves the focus on`, async ({
      page,
      bankData,
    }) => {
      const {says, chip: label = 'Example Holiday'} = expected;
      const made = [];
      for (const bank of data) made.push(await bankData(bank));
      const account = chosen(made[made.length - 1].bankAccounts[0].id);
      await page.clock.setFixedTime(OCTOBER_NOW);
      await (prepare ?? nothing)(page);
      await page.goto(`${at.path}${chosenAddress([account])}`);
      const chip = chipOf(page);
      await expect(page.getByRole('main')).toContainText(says ?? '');
      await expect(chip).toHaveText(label);
      await chip.getByRole('button', {name: /^Remove account, /}).click();
      await expect(chip).toHaveCount(0);
      await expect(page).not.toHaveURL(/accounts=/);
      await expect(focusAfterRemoval(page, at, says)).toBeFocused();
    });

const CHIP = /, edit account$/;

for (const {place, opener, wait, says} of [
  {place: 'Trends', opener: CHIP, wait: recalculate, says: RECALCULATING},
  {place: 'Trends', opener: ACCOUNTS, wait: recalculate, says: RECALCULATING},
  {place: 'a category', opener: CHIP, wait: recalculate, says: RECALCULATING},
  {place: 'a category', opener: ACCOUNTS, wait: recalculate, says: RECALCULATING},
  {place: 'Home', opener: CHIP, wait: fetchFirst, says: ARRIVING},
] as const)
  for (const width of [390, 1480])
    test(`at ${width}px accounts ticked in the chooser of ${opener === CHIP ? 'the chip' : 'the header button'} stay ticked when ${place} gets its report`, async ({
      page,
      bankData,
    }) => {
      let isRunning = true;
      await page.setViewportSize({width, height: 900});
      await page.clock.install({time: OCTOBER_NOW});
      const [chosen] = (await bankData(EMPTY)).bankAccounts;
      await bankData({bankName: 'Example Third Bank', accounts: [{alias: 'Example Rainy Day'}]});
      await wait(page, () => isRunning);
      await page.goto(`${PATHS[place].path}${chosenAddress([chosen.id])}`);
      const main = page.getByRole('main', {includeHidden: true});
      await expect(main).toContainText(says);
      const button = page.getByRole('main').getByRole('button', {name: opener});
      await button.click();
      const layer = page.getByRole('dialog', {name: 'Accounts', exact: true});
      await layer.getByRole('button', {name: /^Example Rainy Day/}).click();
      for (const bank of lateSavingsHome()) await bankData(bank);
      isRunning = false;
      await page.clock.runFor(5_000);
      await expect(main).not.toContainText(says);
      await expect(main).toContainText('No data yet');
      await layer.getByRole('button', {name: 'Show 2 accounts'}).click();
      await expect(chipOf(page)).toHaveText('Example Rainy Day +1');
      await expect(button).toBeFocused();
    });

const left = ({x}: {x: number}) => Math.round(x);
const right = ({x, width}: {x: number; width: number}) => Math.round(x + width);

for (const {place, path, opener, side} of [
  {
    place: 'Trends',
    path: '/trends?period=2026-09-01&by=merchant',
    opener: ACCOUNTS,
    side: right,
  },
  {
    place: 'a category',
    path: '/trends/categories/GROCERIES?period=2026-09-01',
    opener: ACCOUNTS,
    side: right,
  },
  {place: 'Home', path: '/?period=2026-09-01', opener: CHIP, side: left},
])
  test(`while a slow next page loads, accounts chosen or removed on ${place}, in a chooser level with its button, change only the accounts of its address`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.clock.setFixedTime(OCTOBER_NOW);
    const ids = [];
    for (const bank of [...lateSavingsHome(), EMPTY])
      ids.push((await bankData(bank)).bankAccounts[0].id);
    const [current, savings] = ids;
    await page.goto(`${path}&${chosenAddress([savings])}`);
    const chip = chipOf(page);
    await expect(chip).toHaveText('Savings');
    const release = await holdRequests(page, '**/assets/accounts-*.js');
    const openSlowPage = async () => {
      await page
        .getByRole('navigation', {name: 'Primary'})
        .getByRole('link', {name: 'Accounts'})
        .click();
      await expect(page).toHaveURL('/accounts');
    };
    try {
      await openSlowPage();
      const button = page.getByRole('main').getByRole('button', {name: opener});
      const buttonSide = side(await boxOf(button));
      await button.click();
      const layer = page.getByRole('dialog', {name: 'Accounts', exact: true});
      await animationsSettled(layer);
      expect(side(await boxOf(layer))).toBe(buttonSide);
      await layer.getByRole('button', {name: /^Current account/}).click();
      await layer.getByRole('button', {name: /^Savings/}).click();
      await layer.getByRole('button', {name: 'Show 1 account'}).click();
      await expect(page).toHaveURL(`${path}&${chosenAddress([current])}`);
      await expect(chip).toHaveText('Current account');
      await openSlowPage();
      await chip.getByRole('button', {name: /^Remove account, /}).click();
      await expect(page).toHaveURL(path);
      await expect(chip).toHaveCount(0);
    } finally {
      release();
    }
  });
