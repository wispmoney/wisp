import type {BankAccountJoinCandidate} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {chosenIn, joinEntries} from '../../src/features/accounts/utils/join-choices';

const candidate = (syncedAccountId: string, match: BankAccountJoinCandidate['match']) =>
  ({
    importedAccountId: 'imported',
    syncedAccountId,
    syncedConnectionId: 'bank',
    match,
    importedTransactionCount: 1,
    importedFrom: '2025-01-01',
    importedThrough: '2025-01-01',
  }) satisfies BankAccountJoinCandidate;

test('an imported account goes to the one with its IBAN until another is chosen, and stays apart once the chosen one is gone', () => {
  const [entry] = joinEntries([candidate('same-iban', 'iban'), candidate('other', 'bank')]);
  expect(chosenIn(entry, {})).toBe('same-iban');
  expect(chosenIn(entry, {imported: 'other'})).toBe('other');
  expect(chosenIn(entry, {imported: 'gone'})).toBeNull();
  expect(chosenIn(entry, {imported: null})).toBeNull();
});
