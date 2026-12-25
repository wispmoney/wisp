import type {Page} from '@playwright/test';

import {addDataSheet} from '../parts/add-data-sheet';

export async function connectThroughPicker(page: Page, bank: {name: string; countryLabel: string}) {
  const {openConnect, country, options, option} = addDataSheet(page);
  const picker = await openConnect();
  await country.click();
  await options.filter({hasText: new RegExp(`^${bank.countryLabel}`)}).click();
  await option(bank.name).click();
  await picker.getByRole('heading', {name: `Connect ${bank.name}`}).waitFor();
  await picker.getByRole('button', {name: `Continue to ${bank.name}`}).click();
}
