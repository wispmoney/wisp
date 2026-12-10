import {type Page, expect} from '@playwright/test';

/** The navigation's Add data: the sidebar's on wide screens, the phone header's on narrow ones. */
export const addDataButton = (page: Page) =>
  page.getByRole('button', {name: 'Add data'}).filter({visible: true}).first();

/**
 * Opens Connect a bank from Add data. With file import on, Add data first offers both ways in; with it off, it opens on
 * the bank list.
 */
export async function openConnect(page: Page) {
  await addDataButton(page).click();
  const picker = page.getByTestId('add-data-sheet');
  const option = picker.getByRole('button', {name: /^Connect a bank/});
  const bankList = picker.getByRole('heading', {name: 'Connect a bank'});
  await expect(option.or(bankList)).toBeVisible();
  if (await option.isVisible()) await option.click();
  await expect(bankList).toBeVisible();
  return picker;
}

export async function connectThroughPicker(page: Page, bank: {name: string; countryLabel: string}) {
  const picker = await openConnect(page);
  await picker.getByTestId('bank-connection-country').click();
  await picker
    .getByRole('button', {name: new RegExp(`^${bank.countryLabel} \\d+ banks?$`)})
    .click();
  await picker.getByRole('button', {name: bank.name, exact: true}).click();
  await expect(picker.getByRole('heading', {name: `Connect ${bank.name}`})).toBeVisible();
  await picker.getByTestId('bank-connection-confirm').click();
}
