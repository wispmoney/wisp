import {type Page, expect} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {HOME_NOW, homeBankData} from '../data/home-bank-data.data';
import {boxOf, pageScrollSettled} from './layout';

export async function addHistory(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  await page.clock.setFixedTime(HOME_NOW);
  await bankData(homeBankData());
}

export async function pinADay(page: Page) {
  const day = page.locator('main').getByRole('heading', {level: 2}).nth(2);
  await expect(day).toBeAttached();
  const pin = await day.evaluate((heading) => {
    const header = heading.closest('header')!;
    const scroller = header.closest('[data-page-scroller]')!;
    const {top} = getComputedStyle(header);
    const above = header.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollBy(0, above - parseFloat(top) + 20);
    return top;
  });
  await pageScrollSettled(page);
  return {day, name: await day.innerText(), pin, pinnedAt: (await boxOf(day)).y};
}
