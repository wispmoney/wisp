import {expect, test} from 'vitest';

import {bankQueryKeys} from '../../src/features/banking/api/query-keys';
import type {ChipLabel} from '../../src/features/banking/utils/filter-label';
import type {ReportAccount} from '../../src/features/banking/utils/report-account';
import {MOCK_CONNECTION} from '../data/bank-connection.data';
import {createHookHarness} from '../utils/hook-harness';

function harness() {
  const api = {api: {get: () => new Promise(() => undefined)}, NetworkError: Error};
  const {client, load, renderHook} = createHookHarness({
    '@/utils/api': api,
    './api': api,
    './use-account-artwork': {useAccountArtwork: () => () => undefined},
  });
  const {PAGE_LOADED_AT} = load('src/utils/saved-data.ts') as {PAGE_LOADED_AT: number};
  const [account] = MOCK_CONNECTION.bankAccounts;
  const having = (bankAccounts: (typeof account)[]) =>
    client.setQueryData(bankQueryKeys.connections, [{...MOCK_CONNECTION, bankAccounts}], {
      updatedAt: PAGE_LOADED_AT,
    });
  return {account, having, renderHook};
}

test('a report offers every account except the hidden ones', () => {
  const {account, having, renderHook} = harness();
  const offered = (bankAccounts: (typeof account)[]) => {
    having(bankAccounts);
    return renderHook<{accounts?: ReportAccount[]}>(
      'src/features/banking/api/use-report-accounts.ts',
      'useReportAccounts',
    ).accounts?.map(({id}) => id);
  };
  const shown = {...account, id: 'shown', isHidden: false};
  const hidden = {...account, id: 'hidden', isHidden: true};
  expect(offered([shown, hidden])).toEqual(['shown']);
  expect(offered([hidden])).toEqual([]);
});

test('a chip names every chosen account, also one the bank no longer lists or one that is hidden, and counts them when one is gone', () => {
  const {account, having, renderHook} = harness();
  having([
    {...account, id: 'main', alias: 'Household'},
    {...account, id: 'ended', alias: 'Old card', isActive: false},
    {...account, id: 'hidden', alias: 'Savings', isHidden: true},
  ]);
  const labelOf = renderHook<(chosen: string[]) => ChipLabel>(
    'src/features/banking/api/use-accounts-label.ts',
    'useAccountsLabel',
  );
  expect(labelOf(['ended']).label).toBe('Old card');
  expect(labelOf(['hidden', 'ended', 'main'])).toEqual({
    label: 'Household +2',
    full: 'Household, Old card, Savings',
  });
  expect(labelOf(['gone']).label).toBe('One bank account');
  expect(labelOf(['main', 'gone']).label).toBe('2 bank accounts');
});
