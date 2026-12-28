import type {BankConnection} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {awaitingFirstFetch, hasNoData} from '../../src/features/banking/utils/first-fetch';
import {MOCK_CONNECTION} from '../data/bank-connection.data';
import {importedFiles} from '../data/bank-import.data';

const connected = (fields: Partial<BankConnection>): BankConnection => ({
  ...MOCK_CONNECTION,
  lastSyncedAt: null,
  syncStatus: 'QUEUED',
  ...fields,
});
const SYNCED = {syncStatus: 'SUCCEEDED', lastSyncedAt: '2026-11-12T09:00:00Z'} as const;

test('Home waits while a bank is on its first fetch and no transaction is in, and shows itself otherwise', () => {
  for (const syncStatus of ['IDLE', 'QUEUED', 'RUNNING', 'RATE_LIMITED'] as const)
    expect(awaitingFirstFetch([connected({syncStatus})], false)).toBe(true);
  expect(awaitingFirstFetch([connected({id: 'first', ...SYNCED}), connected({})], false)).toBe(
    true,
  );

  expect(awaitingFirstFetch([], false)).toBe(false);
  expect(awaitingFirstFetch([connected(SYNCED)], false)).toBe(false);
  expect(
    awaitingFirstFetch(
      [connected({syncStatus: 'RUNNING', lastSyncedAt: SYNCED.lastSyncedAt})],
      false,
    ),
  ).toBe(false);
  for (const syncStatus of ['FAILED', 'PARTIAL', 'EXPIRED'] as const)
    expect(awaitingFirstFetch([connected({syncStatus})], false)).toBe(false);
  expect(awaitingFirstFetch([connected({})], true)).toBe(false);
  expect(awaitingFirstFetch([connected({})], undefined)).toBe(true);
});

test('imported files whose imports were all removed hold nothing, and Home is empty without a bank', () => {
  expect(hasNoData([importedFiles([])])).toBe(true);
  expect(hasNoData([importedFiles(MOCK_CONNECTION.bankAccounts)])).toBe(false);
  expect(hasNoData([connected({}), importedFiles([])])).toBe(false);
});
