import {QueryClient} from '@tanstack/react-query';
import {expect, test} from 'vitest';

import {invalidateBankDerivedData} from '@/features/banking/api/invalidate-bank-derived-data';
import {bankQueryKeys} from '@/features/banking/api/query-keys';

test('a changed transaction makes the matches of an import stale too', async () => {
  const queryClient = new QueryClient();
  const matches = bankQueryKeys.decidedRows('00000000-0000-4000-8000-000000000501');
  queryClient.setQueryData(matches, []);
  await invalidateBankDerivedData(queryClient, {exceptTransactionId: 'another'});
  expect(queryClient.getQueryState(matches)?.isInvalidated).toBe(true);
});
