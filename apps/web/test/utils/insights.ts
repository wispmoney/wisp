import {type Page, expect} from '@playwright/test';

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
