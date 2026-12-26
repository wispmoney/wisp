import {expect, test} from 'vitest';

import {bankQueryKeys} from '../../src/features/banking/api/query-keys';
import type {ReportAccount} from '../../src/features/banking/utils/report-account';
import {MOCK_CONNECTION} from '../data/bank-connection.data';
import {createHookHarness} from '../utils/hook-harness';

test('a report offers every account except the hidden ones', () => {
  const api = {api: {get: () => new Promise(() => undefined)}, NetworkError: Error};
  const {client, load, renderHook} = createHookHarness({
    '@/utils/api': api,
    './api': api,
    './use-account-artwork': {useAccountArtwork: () => () => undefined},
  });
  const {PAGE_LOADED_AT} = load('src/utils/saved-data.ts') as {PAGE_LOADED_AT: number};
  const [account] = MOCK_CONNECTION.bankAccounts;
  const offered = (bankAccounts: (typeof account)[]) => {
    client.setQueryData(bankQueryKeys.connections, [{...MOCK_CONNECTION, bankAccounts}], {
      updatedAt: PAGE_LOADED_AT,
    });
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
