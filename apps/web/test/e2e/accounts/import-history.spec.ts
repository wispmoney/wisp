import {accountsPage, addDataPage, duplicates, expect, test} from '../../fixtures';
import {mockBankRefresh} from '../../utils/api-mocks';
import {EXAMPLE_IBAN, camt053, importStatements, statementFile} from '../../utils/statement-files';

test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

test('Import history on Accounts opens the imported files, and its number of duplicates to review goes down as they are answered', async ({
  page,
  bankData,
}) => {
  await mockBankRefresh(page);
  await bankData({
    bankName: 'Example Bank',
    accounts: [
      {
        name: 'Example Holder',
        iban: EXAMPLE_IBAN,
        cashAccountType: 'CACC',
        balance: '100.00',
        transactions: [
          {
            amount: '-23.40',
            bookingDate: '2026-10-01',
            description: 'Example Grocer',
            entryReference: 'BANK-1',
          },
          {
            amount: '12.00',
            bookingDate: '2026-10-02',
            description: 'Example Refund',
            entryReference: 'BANK-2',
          },
          {
            amount: '-23.40',
            bookingDate: '2026-10-03',
            description: 'Example Grocer Outlet',
            entryReference: 'BANK-3',
          },
        ],
      },
    ],
  });
  await importStatements(page.request, [
    statementFile(
      'statement.xml',
      camt053({
        entries: [
          {amount: '-23.40', day: '2026-10-01', info: 'Example Grocer', reference: 'FILE-1'},
          {amount: '12.00', day: '2026-10-02', info: 'Example Refund', reference: 'FILE-2'},
        ],
      }),
    ),
  ]);
  await page.goto('/accounts');
  const {importHistory} = accountsPage(page);
  await expect(importHistory).toHaveText('Import history2 to review');
  const {root, heading} = addDataPage(page);
  const list = heading('Import history');
  const summary = heading('Statement imported');
  const file = root.getByRole('listitem').getByRole('button', {name: /2 possible duplicates/});

  await importHistory.click();
  await expect(list).toBeFocused();
  await file.click();
  await expect(summary).toBeFocused();
  await page.goBack();
  await expect(list).toBeVisible();
  await expect(file).toBeFocused();
  await page.goBack();
  await expect(importHistory).toBeFocused();

  await importHistory.press('Enter');
  await file.click();
  await root.getByRole('button', {name: /^2 possible duplicates/}).click();
  const questions = duplicates(page);
  await expect(questions.question).toBeVisible();
  await questions.separate.click();
  await expect(questions.place).toHaveText('2 of 2');
  await questions.later.click();
  await expect(questions.save).toBeVisible();
  await questions.save.click();
  await expect(summary).toBeVisible();
  await page.goBack();
  await expect(list).toBeVisible();
  await page.goBack();
  await expect(importHistory).toHaveText('Import history1 to review');
  await expect(importHistory).toBeFocused();
});
