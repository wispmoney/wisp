import type {Page} from '@playwright/test';

import {OCTOBER_NOW, lateSavingsHome} from '../../data/home-bank-data.data';
import {
  API_URL,
  addDataPage,
  bulkEditing,
  expect,
  filterPanel,
  loginForm,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {expectLoaded} from '../../utils/layout';
import {expectPointers} from '../../utils/mouse-pointer';

test.use({timezoneId: 'Europe/Amsterdam', viewport: {width: 1440, height: 900}});

const listed = async (page: Page) => {
  await page.goto('/transactions');
  await expect(transactionList(page).rows.first()).toBeVisible();
};
const detailsOf = async (page: Page) => {
  await listed(page);
  await transactionRow(page, 'Example Bookshop').open.click();
  return transactionDetails(page);
};
const newToken = async (page: Page) => {
  await page.goto('/settings/integrations');
  await page.getByRole('button', {name: 'New token', exact: true}).click();
  return page.getByRole('button', {name: /^Expiration/});
};

const LAYERS: Record<string, (page: Page) => Promise<void>> = {
  'the filters': async (page) => {
    await listed(page);
    await filterPanel(page).trigger.click();
    await expect(filterPanel(page).show).toBeVisible();
  },
  'the category filter': async (page) => {
    await listed(page);
    await filterPanel(page).open('Category');
    await expect(filterPanel(page).root.getByRole('option').first()).toBeVisible();
  },
  'the date filter': async (page) => {
    await listed(page);
    await filterPanel(page).open('Dates');
  },
  'the details': async (page) => {
    await expect((await detailsOf(page)).bankDetails).toBeVisible();
  },
  'the category step': async (page) => {
    const {category, findCategory} = await detailsOf(page);
    await category.click();
    await expect(findCategory).toBeVisible();
  },
  'the list while selecting': async (page) => {
    await listed(page);
    await bulkEditing(page).start();
    await expect(bulkEditing(page).category).toBeVisible();
  },
  'the comparison menu on Trends': async (page) => {
    await page.goto('/trends?period=2026-10-01');
    await page.getByRole('button', {name: /^Compare/}).click();
    await expect(page.getByRole('menuitemradio').first()).toBeVisible();
  },
  'a dialog with a form in Settings': async (page) => {
    await expect(await newToken(page)).toBeVisible();
  },
  'a select in Settings': async (page) => {
    await (await newToken(page)).click();
    await expect(page.getByRole('menuitemradio').first()).toBeVisible();
  },
  'adding data': async (page) => {
    await page.goto('/accounts');
    await page.getByRole('button', {name: 'Add data'}).first().click();
    await expect(addDataPage(page).start).toBeVisible();
  },
};

for (const [layer, open] of Object.entries(LAYERS))
  test(`the pointer is a hand on every working control of ${layer}`, async ({page, bankData}) => {
    await page.clock.setFixedTime(OCTOBER_NOW);
    for (const bank of lateSavingsHome()) await bankData(bank);
    await open(page);
    await expectLoaded(page);
    await expectPointers(page, {working: 4});
  });

test('controls that are off without a connection show the arrow', async ({
  page,
  context,
  bankData,
}) => {
  await page.clock.setFixedTime(OCTOBER_NOW);
  for (const bank of lateSavingsHome()) await bankData(bank);
  const {inTotals, totalsChoice} = await detailsOf(page);
  await inTotals.click();
  await expect(totalsChoice('Left out')).toHaveCSS('cursor', 'pointer');
  await context.setOffline(true);
  await expect(totalsChoice('Left out')).toHaveAttribute('aria-disabled', 'true');
  await expectPointers(page, {working: 4, off: 1});
  await context.setOffline(false);
});

test('a button that is busy shows the arrow until its answer arrives', async ({page}) => {
  await page.goto('/login');
  const release = await holdRequests(page, `${API_URL}/auth/login`);
  const {submitWith} = loginForm(page);
  const submit = page.getByRole('button', {name: /^(Log in|Logging in…)$/});
  await expect(submit).toHaveCSS('cursor', 'pointer');
  try {
    await submitWith('user@example.com', 'example-password');
    await expect(submit).toHaveAccessibleName('Logging in…');
    await expect(submit).toHaveCSS('cursor', 'default');
    await expectPointers(page, {off: 2});
  } finally {
    release();
  }
  await expect(submit).toHaveCSS('cursor', 'pointer');
});
