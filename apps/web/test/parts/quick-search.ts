import {type Page, expect} from '@playwright/test';

export function quickSearch(page: Page) {
  const layer = page.getByRole('dialog', {name: 'Search', exact: true});
  const group = (name: string) => layer.getByRole('group', {name});
  return {
    layer,
    field: layer.getByRole('searchbox', {name: 'Search'}),
    button: page.getByRole('button', {name: 'Search', exact: true}).filter({visible: true}),
    pages: group('Pages'),
    merchants: group('Merchants'),
    recent: group('Recent transactions'),
    transactions: group('Transactions'),
    results: layer.getByRole('link', {
      name: /^See (all [\d,]+\stransactions|results in Transactions)$/,
    }),
    status: layer.getByRole('status').first(),
  };
}

export async function openQuickSearch(page: Page) {
  const search = quickSearch(page);
  await expect(page.getByRole('heading', {level: 1})).toBeVisible();
  await expect(search.layer).toHaveCount(0);
  await page.keyboard.press('/');
  await expect(search.field).toBeFocused();
  return search;
}
