import type {Page} from '@playwright/test';

import {addDataSheet} from '../parts/add-data-sheet';

export async function connectThroughPicker(page: Page, bank: {name: string; countryLabel: string}) {
  const picker = await addDataSheet(page).openConnect();
  await picker.getByTestId('bank-connection-country').click();
  await picker
    .getByRole('button', {name: new RegExp(`^${bank.countryLabel} \\d+ banks?$`)})
    .click();
  await picker.getByRole('button', {name: bank.name, exact: true}).click();
  await picker.getByRole('heading', {name: `Connect ${bank.name}`}).waitFor();
  await picker.getByTestId('bank-connection-confirm').click();
}
