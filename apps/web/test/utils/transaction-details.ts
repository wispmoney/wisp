import type {Page} from '@playwright/test';

import {expect, transactionDetails} from '../fixtures';

export async function chooseCategory(page: Page, name: string) {
  const details = transactionDetails(page);
  await details.category.click();
  await details.option(name).click();
  await expect(details.step).toHaveText('Review changes');
}

export async function saveNote(page: Page, text: string) {
  const details = transactionDetails(page);
  await details.note.click();
  await details.noteText.fill(text);
  await details.button('Save note').click();
  await expect(details.note).toContainText(text);
}

export async function openBankDetails(page: Page) {
  const {root, bankDetails} = transactionDetails(page);
  if ((await bankDetails.getAttribute('aria-expanded')) === 'false') await bankDetails.click();
  await expect(bankDetails).toHaveAttribute('aria-expanded', 'true');
  return root.locator(`[id="${await bankDetails.getAttribute('aria-controls')}"]`);
}

export async function setOwnTransfer(page: Page, action: 'Mark as' | 'Unmark') {
  const details = transactionDetails(page);
  const name = `${action} own transfer`;
  await (await openBankDetails(page)).getByRole('button', {name}).click();
  await expect(details.step).toHaveText('Own transfer');
  await details.button(name).click();
  await expect(details.step).toHaveText('Transaction');
}

export async function setInTotals(page: Page, action: 'Leave out of totals' | 'Count in totals') {
  const details = transactionDetails(page);
  await details.inTotals.click();
  await details.button(action).click();
  await expect(details.step).toHaveText('Transaction');
}
