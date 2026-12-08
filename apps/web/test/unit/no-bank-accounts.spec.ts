// What the Transactions page may take from the connections already loaded: no page, so this uses Playwright's own `test`.
import {expect, test} from '@playwright/test';

import {bankQueryKeys} from '../../src/features/banking/api/query-keys';
import {MOCK_CONNECTION} from '../data/bank-connection.data';
import {createHookHarness} from '../utils/hook-harness';

const PAGE_LOADED_AT = Date.parse('2026-11-10T12:00:00Z');

test('an owner has no bank account only by connections read since the page loaded and not changed since', async () => {
  const {client, renderHook} = createHookHarness({
    '@/utils/api': {api: {get: () => new Promise(() => undefined)}},
    '@/hooks/use-current-account': {PAGE_LOADED_AT},
  });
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
