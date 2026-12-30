import type {Page} from '@playwright/test';

import {addDataPage} from '../parts/add-data-page';

export async function connectThroughPicker(page: Page, bank: {name: string; countryLabel: string}) {
  const picker = await addDataPage(page).openConnect();
  await picker.getByRole('button', {name: /^Country/}).click();
  await page.getByRole('option', {name: new RegExp(`^${bank.countryLabel}`)}).click();
  await picker.getByRole('option', {name: bank.name}).click();
  await picker.getByRole('heading', {name: `Connect ${bank.name}`}).waitFor();
  await picker.getByRole('button', {name: `Continue to ${bank.name}`}).click();
}
