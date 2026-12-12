import {type Page, expect} from '@playwright/test';

/** Insights' period as its header names it, the button that opens the choice of months and years. */
export const shownPeriod = (page: Page, name: string) =>
  page.getByRole('main').getByRole('button', {name, exact: true});

/** Opens the choice of periods from the one shown and picks `choice`: a month by its full name, or "All of 2026". */
export async function choosePeriod(page: Page, shown: string, choice: string) {
  await shownPeriod(page, shown).click();
  const choices = page.getByRole('dialog', {name: 'Choose a month or year'});
  await choices.getByRole('button', {name: choice, exact: true}).click();
  // Its own year arrows share names with the page's.
  await expect(choices).toHaveCount(0);
}

/** The word a figure is compared with, which opens the other comparisons. */
export const compareWith = (page: Page) => page.getByRole('button', {name: /^Compared with/});

export async function pickComparison(page: Page, name: string) {
  await compareWith(page).click();
  await page.getByRole('menuitemradio', {name}).click();
  // A closing menu takes the focus back, which closes whatever opens before it is gone.
  await expect(page.getByRole('menu')).toHaveCount(0);
}
