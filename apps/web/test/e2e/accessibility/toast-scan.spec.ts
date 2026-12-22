import type {Page} from '@playwright/test';

import {expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {errorReply} from '../../utils/api-mocks';
import {toasts} from '../../utils/toasts';

async function failExport(page: Page) {
  await errorReply(page, '**/bank-transactions/export?**');
  await page.goto('/transactions');
  await page.getByRole('button', {name: 'More', exact: true}).click();
  await page.getByRole('menuitem', {name: 'Export this view'}).click();
  await expect(toasts(page)).toHaveText("Couldn't export these transactions. Try again.");
}

test.use({serviceWorkers: 'block'});

test.beforeEach(async ({bankData}) => {
  await bankData({
    accounts: [
      {
        transactions: [{amount: '-4.50', bookingDate: '2026-08-26', description: 'Coffee shop'}],
      },
    ],
  });
});

test('a toast whose time runs out during a scan stays until the scan ends', async ({page}) => {
  await page.clock.install();
  await failExport(page);

  const scan = expectAccessible(page);
  await page.waitForFunction(() => 'axe' in window);
  await page.clock.runFor(5000);
  await scan;
  await expect(toasts(page)).toBeVisible();

  await page.clock.runFor(5000);
  await expect(toasts(page)).toBeHidden();
});

test('a toast with too little contrast fails a scan', async ({page}) => {
  await failExport(page);
  await page.addStyleTag({content: '[data-sonner-toast] [data-title] {color: #ccc !important}'});

  await expect(expectAccessible(page)).rejects.toThrow('color-contrast');
});
