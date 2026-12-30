import type {Page} from '@playwright/test';

import {TODAY} from '../data/test-bank-data.data';
import {filterPanel} from '../parts/filter-panel';
import {animationsSettled} from './layout';

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const uncategorizedChip = (page: Page) =>
  page.getByRole('button', {name: /^[\d,]+\suncategorized$/});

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

export async function openHistory(page: Page, size = {width: 1440, height: 900}, search = '') {
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize(size);
  await page.goto(`/transactions${search}`);
}

export async function openLayer(page: Page) {
  const layer = filterPanel(page);
  await layer.trigger.click();
  await animationsSettled(layer.root);
  return layer;
}
