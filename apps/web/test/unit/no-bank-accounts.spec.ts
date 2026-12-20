import {expect, test} from '@playwright/test';

import {bankQueryKeys} from '../../src/features/banking/api/query-keys';
import {MOCK_CONNECTION} from '../data/bank-connection.data';
import {createHookHarness} from '../utils/hook-harness';

test('an owner has no bank account only by connections read since the page loaded and not changed since', async () => {
  const {client, load, renderHook} = createHookHarness({
    '@/utils/api': {api: {get: () => new Promise(() => undefined)}},
  });
  const {PAGE_LOADED_AT} = load('src/utils/saved-data.ts') as {PAGE_LOADED_AT: number};
  const hasNoBankAccounts = () =>
    renderHook<boolean>(
      'src/features/banking/api/use-has-no-bank-accounts.ts',
      'useHasNoBankAccounts',
    );
  const withoutAccounts = [{...MOCK_CONNECTION, bankAccounts: []}];

  expect(hasNoBankAccounts(), 'connections not read yet').toBe(false);

  client.setQueryData(bankQueryKeys.connections, [], {updatedAt: PAGE_LOADED_AT});
  expect(hasNoBankAccounts(), 'no connections').toBe(true);

  client.setQueryData(bankQueryKeys.connections, withoutAccounts, {updatedAt: PAGE_LOADED_AT});
  expect(hasNoBankAccounts(), 'a connection without accounts').toBe(true);

  client.setQueryData(bankQueryKeys.connections, [MOCK_CONNECTION], {updatedAt: PAGE_LOADED_AT});
  expect(hasNoBankAccounts(), 'a connection with accounts').toBe(false);

  client.setQueryData(bankQueryKeys.connections, [], {updatedAt: PAGE_LOADED_AT - 1});
  expect(hasNoBankAccounts(), 'connections saved by an earlier visit').toBe(false);

  client.setQueryData(bankQueryKeys.connections, [], {updatedAt: PAGE_LOADED_AT});
  await client.invalidateQueries({queryKey: bankQueryKeys.connections, refetchType: 'none'});
  expect(hasNoBankAccounts(), 'connections an import or removal asked for again').toBe(false);
});
