import {bulkEditing, expect, filterPanel, test, transactionRow} from '../../fixtures';
import {testWholeOutlines} from '../../utils/keyboard-outlines';
import {openTransactions} from '../../utils/transaction-details';

test.use({timezoneId: 'Europe/Amsterdam'});
test.describe.configure({mode: 'parallel'});

testWholeOutlines({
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
});
