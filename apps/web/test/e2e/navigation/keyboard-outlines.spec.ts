import type {Page} from '@playwright/test';

import {OCTOBER_NOW, lateSavingsHome} from '../../data/home-bank-data.data';
import {bulkEditing, expect, filterPanel, home, test, transactionRow} from '../../fixtures';
import {outlineFaults} from '../../utils/focus';
import {animationsSettled, atLargeText, expectLoaded} from '../../utils/layout';
import {openFirstDetails, openTransactions} from '../../utils/transaction-details';

test.use({timezoneId: 'Europe/Amsterdam'});
test.describe.configure({mode: 'parallel'});

const SCREENS: Record<string, {least: number; open: (page: Page) => Promise<void>}> = {
  Home: {
    least: 12,
    open: async (page) => {
      await page.goto('/');
      await expect(home(page).figure).toBeVisible();
    },
  },
  Transactions: {least: 12, open: (page) => openTransactions(page)},
  'the search results': {
    least: 8,
    open: (page) => openTransactions(page, '/transactions?search=Example'),
  },
  'the Amount filter': {
    least: 4,
    open: async (page) => {
      await openTransactions(page);
      await filterPanel(page).trigger.click();
      await filterPanel(page).open('Amount');
    },
  },
  'the details': {
    least: 5,
    open: async (page) => {
      const {bankDetails} = await openFirstDetails(page);
      await expect(bankDetails).toBeVisible();
    },
  },
  'the category step': {
    least: 3,
    open: async (page) => {
      const {category, findCategory} = await openFirstDetails(page);
      await category.click();
      await expect(findCategory).toBeVisible();
    },
  },
  'the note step': {
    least: 3,
    open: async (page) => {
      const {note, noteText} = await openFirstDetails(page);
      await note.click();
      await expect(noteText).toBeVisible();
    },
  },
  'the list while selecting': {
    least: 8,
    open: async (page) => {
      await openTransactions(page);
      await bulkEditing(page).start();
      await transactionRow(page, 'Example Bookshop').open.click();
      await expect(bulkEditing(page).category).toBeVisible();
    },
  },
  'the category layer of a bulk edit': {
    least: 3,
    open: async (page) => {
      await openTransactions(page);
      const {start, category} = bulkEditing(page);
      await start();
      await transactionRow(page, 'Example Bookshop').open.click();
      await category.click();
      await expect(page.getByRole('combobox', {name: 'Find category'})).toBeVisible();
    },
  },
};

const TEXT = {
  usual: (_page: Page, check: () => Promise<void>) => check(),
  '150%': atLargeText,
};
const SIZES = [320, 390, 834, 1440].flatMap((width) =>
  Object.entries(TEXT).map(([text, at]) => ({width, text, at})),
);

for (const {width, text, at} of SIZES)
  for (const [screen, {least, open}] of Object.entries(SCREENS))
    test(`at ${width}px and ${text} text, every control on ${screen} shows Wisp's whole outline, at rest and after scrolling`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      await page.setViewportSize({width, height: 700});
      await page.clock.setFixedTime(OCTOBER_NOW);
      for (const bank of lateSavingsHome()) await bankData(bank);
      await open(page);
      await expectLoaded(page);
      await animationsSettled(page.locator('body'));
      await at(page, async () => {
        const {seen, faults} = await outlineFaults(page, 40);
        expect(faults).toEqual([]);
        expect(seen).toBeGreaterThanOrEqual(least);
      });
    });
