import {type Locator, type Page, expect} from '@playwright/test';
import type {
  MerchantGroupsQuery,
  MerchantGroupsResponse,
  TestBankDataRequest,
} from '@wisp/contracts';

import {HOME_NOW} from '../data/home-bank-data.data';
import {API_URL} from '../fixtures';

export type BankData = (data: TestBankDataRequest) => Promise<unknown>;

export async function openInsights(
  page: Page,
  bankData: BankData,
  data: TestBankDataRequest,
  address: string,
) {
  await bankData(data);
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto(address);
}

export const spentFigure = (page: Page, period?: string) =>
  page.getByRole('region', {name: period ? `Spent in ${period}` : /^Spent in /});
export const leftOverFigure = (page: Page) => page.getByRole('region', {name: /^Left over in /});
export const categoryFigures = (page: Page) =>
  page.getByRole('region', {name: 'Spending'}).getByRole('term').locator('..');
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
  page.getByRole('radiogroup', {name: 'Group by'}).getByRole('radio', {name});
export const centreOf = (section: Locator) => section.locator('div:has(> svg) > div').first();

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
  page.getByRole('main').getByRole('button', {name, exact: true});

export async function choosePeriod(page: Page, shown: string, choice: string) {
  await shownPeriod(page, shown).click();
  const choices = page.getByRole('dialog', {name: 'Choose a month or year'});
  await choices.getByRole('radio', {name: choice, exact: true}).click();
  await expect(choices).toHaveCount(0);
}

export const compareWith = (page: Page) => page.getByRole('button', {name: /^Compared with/});

export async function pickComparison(page: Page, name: string) {
  await compareWith(page).click();
  await page.getByRole('menuitemradio', {name}).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
}
