import {expect, test} from '@playwright/test';
import type {BankImportPreviewAccount} from '@wisp/contracts';

import {importedAccountIds} from '../../src/features/file-import/utils/found-accounts';

const found = (fields: Partial<BankImportPreviewAccount>): BankImportPreviewAccount => ({
  id: null,
  name: 'Example Bank EUR',
  alias: null,
  details: null,
  cashAccountType: null,
  maskedIdentifier: null,
  currency: 'EUR',
  bankName: 'Example Bank',
  imported: true,
  rowCount: 3,
  rowsAdded: 3,
  rowsAlreadyPresent: 0,
  rowsDoubtful: 0,
  rowsNotInBank: 0,
  dateFrom: '2026-03-02',
  dateTo: '2026-03-10',
  ...fields,
});

const summaryAccount = (id: string, created: boolean, name = 'Example Bank EUR') => ({
  id,
  name,
  currency: 'EUR',
  created,
  removedWithImport: false,
});

test('each previewed account maps to the account its import wrote to, same-named new ones in order', () => {
  const accounts = [
    found({id: 'kept-account'}),
    found({}),
    found({}),
    found({name: 'Example Bank USD', currency: 'USD'}),
  ];
  const summary = {
    accounts: [
      summaryAccount('kept-account', false),
      summaryAccount('first-new', true),
      summaryAccount('second-new', true),
    ],
  };

  expect(importedAccountIds(accounts, summary)).toEqual([
    'kept-account',
    'first-new',
    'second-new',
    null,
  ]);
  expect(importedAccountIds([found({})], {accounts: [summaryAccount('first-new', false)]})).toEqual(
    ['first-new'],
  );
  expect(
    importedAccountIds([found({}), found({id: 'kept-account'})], {
      accounts: [summaryAccount('kept-account', false), summaryAccount('first-new', false)],
    }),
  ).toEqual(['first-new', 'kept-account']);
  expect(importedAccountIds([found({id: 'other-account'})], summary)).toEqual([null]);
});
