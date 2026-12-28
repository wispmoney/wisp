import type {BankConnection} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {withData} from '../../src/features/banking/utils/first-fetch';
import {MOCK_CONNECTION} from '../data/bank-connection.data';
import {importedFiles} from '../data/bank-import.data';

const connected = (fields: Partial<BankConnection>): BankConnection => ({
  ...MOCK_CONNECTION,
  lastSyncedAt: null,
  syncStatus: 'QUEUED',
  ...fields,
});
test('imported files whose imports were all removed hold nothing, and Home is empty without a bank', () => {
  expect(withData([importedFiles([])])).toEqual([]);
  expect(withData([importedFiles(MOCK_CONNECTION.bankAccounts)])).toHaveLength(1);
  expect(withData([connected({}), importedFiles([])])).toHaveLength(1);
});
