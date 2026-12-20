import type {Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {HOME_NOW, homeBankData} from '../data/home-bank-data.data';

export async function addHistory(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  await page.clock.setFixedTime(HOME_NOW);
  await bankData(homeBankData());
}
