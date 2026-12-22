import type {Page} from '@playwright/test';
import type {
  BankTransactionCategory,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {expect, paymentDetails} from '../fixtures';
import {paymentPath} from './payment-details';
import {recordSavedCategoryWrites} from './transaction-category';

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

export const SHOP = 'Example Shop';
export const CORRECTED: TestBankTransactionInput = {
  amount: '-10.00',
  bookingDate: '2026-09-11',
  transactionDate: '2026-09-10',
  description: SHOP,
  counterpartyName: SHOP,
  transactionType: 'CARD_PAYMENT',
};
export const otherPayment = (
  day: string,
  category: BankTransactionCategory,
  overrides: Partial<TestBankTransactionInput> = {},
): TestBankTransactionInput => ({
  amount: '-12.00',
  bookingDate: day,
  transactionDate: day,
  description: SHOP,
  counterpartyName: SHOP,
  category,
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
  ...overrides,
});
export const SHOPPING_BY_AI = {
  category: 'SHOPPING',
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
} as const;
export const OTHERS = [
  otherPayment('2026-09-09', 'SHOPPING'),
  otherPayment('2026-09-08', 'EATING_OUT'),
  otherPayment('2026-09-07', 'SHOPPING'),
];

export async function openCorrection(
  page: Page,
  bankData: BankData,
  others = OTHERS,
  corrected: Partial<TestBankTransactionInput> = {},
) {
  const {bankAccounts} = await bankData({
    accounts: [{transactions: [{...CORRECTED, ...corrected}, ...others]}],
  });
  const [id, ...otherIds] = bankAccounts[0].transactionIds;
  const writes = recordSavedCategoryWrites(page);
  await page.goto(await paymentPath(page, bankData, id));
  await expect(paymentDetails(page).category).toBeVisible();
  return {id, others: otherIds, writes};
}

export async function swipe(page: Page, x: number, from: number, to: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', {enabled: true});
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y: from}]});
  for (let move = 1; move <= 10; move++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{x, y: from + ((to - from) * move) / 10}],
    });
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await cdp.send('Emulation.setTouchEmulationEnabled', {enabled: false});
}

export const impactStep = (page: Page, name = `Move other ${SHOP} payments to Travel too?`) =>
  page.getByRole('region', {name, exact: true});
