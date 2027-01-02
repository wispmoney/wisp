import {type Page, expect} from '@playwright/test';
import type {
  AccountUpdateRequest,
  MerchantGroupsQuery,
  MerchantGroupsResponse,
  ScopedBankBalanceTrend,
  ScopedBankTransactionBreakdown,
  TestBankDataRequest,
} from '@wisp/contracts';

import {type CashFlowOptions, HOME_NOW, cashFlowBankData} from '../data/home-bank-data.data';
import {API_URL, APP_ORIGIN_HEADERS} from '../fixtures';
import {bankSync, fulfillJson, worstCaseReply} from './api-mocks';
import {allOf, animationsSettled, boxOf, expectLoaded, outside} from './layout';

export type BankData = (data: TestBankDataRequest) => Promise<unknown>;

export async function openTrends(
  page: Page,
  bankData: BankData,
  data: TestBankDataRequest,
  address: string,
) {
  await bankData(data);
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto(address);
}

export async function countedThrough(page: Page, first: string) {
  const counted = {through: first};
  await bankSync(page, '**/bank-transactions/breakdown?**', async (route) => {
    const response = await route.fetch();
    const answer = (await response.json()) as ScopedBankTransactionBreakdown;
    await fulfillJson<ScopedBankTransactionBreakdown>(
      route,
      {...answer, scope: {...answer.scope, through: counted.through}},
      response,
    );
  });
  return counted;
}

export const spentFigure = (page: Page, period?: string) =>
  page.getByRole('region', {name: period ? `Spent in ${period}` : /^Spent in /});
export function spent(page: Page) {
  const figure = spentFigure(page);
  return {
    label: figure.getByRole('paragraph').filter({hasText: /^Spent/}),
    amount: figure.getByRole('link', {name: /^Spending up to and including /}),
    delta: figure
      .getByRole('paragraph')
      .filter({hasText: /\b(than|as|with) |^No data for | no data for /}),
    chart: figure.getByRole('slider', {name: 'Spending up to and including the day'}),
  };
}
export async function expectSpent(
  page: Page,
  label: string,
  amount: string,
  delta: string | RegExp,
) {
  const figure = spent(page);
  await expect(figure.amount).toHaveText(amount);
  await expect(figure.label).toHaveText(label);
  await expect(figure.delta).toHaveText(delta);
}
const VIEWS = {
  income: {region: /^Income in /, label: /^Income/},
  'left-over': {region: /^Left over in /, label: /^(Left over(( so far)?, to .*)?|To .*)$/},
  balance: {region: /^Balance in /, label: /^Balance/},
} as const;
export function viewed(page: Page, view: keyof typeof VIEWS) {
  const {region, label} = VIEWS[view];
  const figure = page.getByRole('region', {name: region});
  const paragraphs = figure.getByRole('paragraph');
  return {
    region: figure,
    label: paragraphs.filter({hasText: label}),
    amount: figure
      .getByText(/^-?[€$][\d,.]+$/)
      .filter({visible: true})
      .first(),
    figureLink: figure.getByRole('link', {name: / up to and including /}),
    delta: paragraphs.filter({hasText: /\b(than|as|with|once|missing)\b/}),
    chart: figure.getByRole('slider'),
    dayLink: figure.getByRole('link', {name: /^(On \d|Transactions, )/}),
  };
}
export async function expectViewed(
  page: Page,
  view: keyof typeof VIEWS,
  [label, amount, delta]: [label: string, amount: string, delta: string | RegExp],
) {
  const figure = viewed(page, view);
  await expect(figure.amount).toHaveText(amount);
  await expect(figure.label).toHaveText(label);
  await expect(figure.delta).toHaveText(delta);
}
export const breakdownRows = (page: Page, name: 'From whom' | 'In and out' | 'By account') =>
  page.getByRole('region', {name}).getByRole('listitem');
export function categorySpent(page: Page) {
  const region = page.getByRole('region', {name: 'Spending', exact: true});
  const paragraphs = region.getByRole('paragraph');
  return {
    region,
    label: paragraphs.filter({hasText: /^Spent/}),
    amount: paragraphs.filter({hasText: /^[€$]/}),
    average: paragraphs.filter({hasText: /^Average month/}),
    bars: region.getByRole('slider', {name: /^Spent per (month|year), /}),
  };
}
export const categoryPeriods = (page: Page) => page.getByRole('tablist', {name: 'Period'});
export const byCategory = (page: Page) => page.getByRole('region', {name: 'By category'});
export const categoryRows = (page: Page) => byCategory(page).getByRole('listitem');
export const byMerchant = (page: Page) => page.getByRole('region', {name: 'By merchant'});
export async function merchantIdOf(page: Page, name: string) {
  const search = new URLSearchParams({search: name} satisfies MerchantGroupsQuery);
  const response = await page.request.get(`${API_URL}/merchants?${search}`);
  expect(response.status()).toBe(200);
  const {merchants} = (await response.json()) as MerchantGroupsResponse;
  return merchants.find((merchant) => merchant.name === name)!.id;
}
export const byTag = (page: Page) => page.getByRole('region', {name: 'By tag'});
export const groupBy = (page: Page, name: string) =>
  page.getByRole('tablist', {name: 'Group by'}).getByRole('tab', {name});
export const showTab = (page: Page, name: 'Spending' | 'Income' | 'Left over' | 'Balance') =>
  page.getByRole('tablist', {name: 'Show'}).getByRole('tab', {name});

export async function listedDates(page: Page, open: () => Promise<void>) {
  const asked = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname.endsWith('/bank-transactions') &&
      new URL(request.url()).searchParams.has('filter[date][from]'),
  );
  await open();
  const query = new URL((await asked).url()).searchParams;
  return [query.get('filter[date][from]'), query.get('filter[date][to]')];
}

export const shownPeriod = (page: Page, name: string) =>
  page.getByRole('main').getByRole('button', {name: `Period, ${name}`, exact: true});

export async function choosePeriod(
  page: Page,
  length: 'Week' | 'Month' | 'Quarter' | 'Year',
  back = 0,
) {
  await page.getByRole('button', {name: /^Period, /}).click();
  const choices = page.getByRole('dialog', {name: 'Period'});
  await choices.getByRole('tab', {name: length}).click();
  for (let step = 0; step < back; step++)
    await choices.getByRole('button', {name: 'Previous period'}).click();
  await choices.getByRole('button', {name: /^Show /}).click();
  await expect(choices).toHaveCount(0);
}

export async function chooseDays(page: Page, from: string, to: string) {
  await page.getByRole('button', {name: /^Period, /}).click();
  const choices = page.getByRole('dialog', {name: 'Period'});
  await choices.getByRole('tab', {name: 'Custom'}).click();
  await choices.getByLabel('From').fill(from);
  await choices.getByLabel('To', {exact: true}).fill(to);
  await choices.getByRole('button', {name: /^Show /}).click();
  await expect(choices).toHaveCount(0);
}

export const compareWith = (page: Page) => page.getByRole('button', {name: /^Compared with/});

export async function pickComparison(page: Page, name: string) {
  await compareWith(page).click();
  await page.getByRole('menuitemradio', {name}).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
}

export async function startMonthOn(page: Page, monthStartDay: number) {
  const saved = await page.request.patch(`${API_URL}/accounts/me`, {
    data: {monthStartDay} satisfies AccountUpdateRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(saved.status()).toBe(200);
}

export const chosenAddress = (ids: string[]) =>
  `accounts=${encodeURIComponent(JSON.stringify(ids))}`;

export async function watchGrouping(page: Page) {
  const seen = await page.getByRole('tablist', {name: 'Group by'}).evaluateHandle((tabs) => {
    const frames = {
      tops: new Set<number>(),
      greys: new Set<string>(),
    };
    const look = () => {
      if (!tabs.isConnected) return void frames.greys.add('the tabs are gone');
      frames.tops.add(tabs.getBoundingClientRect().top);
      for (const {textContent} of document.querySelectorAll('main .sr-only'))
        if (/^Loading /.test(textContent)) frames.greys.add(textContent);
      requestAnimationFrame(look);
    };
    look();
    return frames;
  });
  return () =>
    seen.evaluate(({tops, greys}) => ({
      moved: Math.max(...tops) - Math.min(...tops),
      greys: [...greys],
    }));
}

export const openReport = (
  page: Page,
  bankData: BankData,
  address: string,
  options?: CashFlowOptions & {balance?: string},
) => openTrends(page, bankData, cashFlowBankData(options), `/trends?${address}`);

export const lackRateOn = (page: Page, isLacking: (day: string) => boolean) =>
  worstCaseReply(page, '**/bank-transactions/balance-trend?**', async (route) => {
    const response = await route.fetch();
    const trend = (await response.json()) as ScopedBankBalanceTrend;
    const periods = trend.periods.map((period) =>
      isLacking(period.end)
        ? {
            ...period,
            total: null,
            accounts: period.accounts.map((account) => ({...account, balance: null})),
          }
        : period,
    );
    await fulfillJson<ScopedBankBalanceTrend>(route, {...trend, periods}, response);
  });

export const reportLines = async (page: Page) => {
  const main = page.getByRole('main');
  await animationsSettled(main);
  const chart = await boxOf(main.getByTestId('chart-room'));
  return {
    line: chart.y,
    axis: chart.y + chart.height,
    heading: (await boxOf(main.getByRole('heading', {level: 2}).last())).y,
  };
};

export const reportPlaces = async (page: Page) => {
  await expectLoaded(page);
  return reportLines(page);
};

export async function expectPeriodControlsFit(page: Page, width: number) {
  const controls = page.getByRole('main').getByRole('button', {
    name: /^(Previous (week|month|year|period)|Period, |Next |Filter by account)/,
  });
  await expect(controls).toHaveCount(4);
  const boxes = await Promise.all((await allOf(controls)).map(boxOf));
  const ends = boxes.map((box) => box.x + box.width);
  expect.soft(boxes[0].x).toBeGreaterThanOrEqual(0);
  expect.soft(ends[3]).toBeLessThanOrEqual(width);
  for (const [index, box] of boxes.slice(1).entries())
    expect.soft(box.x).toBeGreaterThanOrEqual(ends[index]);
  for (const box of boxes)
    expect.soft(box.y + box.height / 2).toBeCloseTo(boxes[0].y + boxes[0].height / 2, 0);
  expect.soft(await outside(controls.nth(1), 'span, svg')).toEqual([]);
}
