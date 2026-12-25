import type {Page} from '@playwright/test';

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const uncategorizedChip = (page: Page) =>
  page.getByRole('button', {name: /^[\d,]+ uncategorized$/});

export async function showUncategorized(page: Page) {
  await uncategorizedChip(page).click();
}

export const filterChip = (page: Page, value: string) =>
  page
    .getByRole('group', {name: 'Filters in force'})
    .getByRole('button', {name: new RegExp(`^Remove [a-z ]+, ${escaped(value)}$`)});

export const editChip = (page: Page, value: string, name: string) =>
  page.getByRole('button', {name: `${value}, edit ${name}`, exact: true});

export const transactionsUncategorized = (page: Page, count: number) =>
  page.getByRole('link', {name: `Transactions, ${count} uncategorized`, exact: true}).first();
