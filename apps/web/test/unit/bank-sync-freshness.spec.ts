import {QueryObserver} from '@tanstack/react-query';
import type {BankConnection} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {dashboardQueryKeys} from '../../src/features/banking/api/aggregate-query-keys';
import {bankQueryKeys} from '../../src/features/banking/api/query-keys';
import {createHookHarness} from '../utils/hook-harness';

const connection: BankConnection = {
  id: '00000000-0000-4000-8000-000000000001',
  provider: 'ENABLE_BANKING',
  aspspName: 'Example Bank',
  aspspCountry: 'NL',
  status: 'AUTHORIZED',
  consentValidUntil: '2027-01-01T00:00:00Z',
  lastSyncedAt: '2026-09-01T00:00:00Z',
  lastSuccessfulSyncAt: '2026-09-01T00:00:00Z',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastSyncError: null,
  nextSyncAt: null,
  syncStatus: 'QUEUED',
  baseCurrency: 'EUR',
  bankAccounts: [],
};

function syncHarness() {
  let response: BankConnection[] = [];
  let failure = false;
  const {client, renderHook} = createHookHarness({
    '@/utils/api': {
      api: {
        get: () =>
          failure
            ? Promise.reject(new Error('Synthetic connection failure'))
            : Promise.resolve(response),
      },
    },
  });
  renderHook(
    'src/features/banking/api/use-get-all-bank-connections.ts',
    'useGetAllBankConnections',
  );
  const queryFn = client.getQueryCache().find({queryKey: bankQueryKeys.connections})!.options
    .queryFn;
  return {
    client,
    poll: async (next: BankConnection[], reject = false) => {
      response = next;
      failure = reject;
      return client.fetchQuery({queryKey: bankQueryKeys.connections, queryFn, staleTime: 0});
    },
  };
}

const cachedKeys = [
  dashboardQueryKeys.breakdown('year', 'category', '2007-01-01', '2026-10-01', '2026-10-01'),
  dashboardQueryKeys.reviewCounts,
  bankQueryKeys.transactions({cashFlows: ['SPENDING']}, undefined),
  bankQueryKeys.transaction('example-transaction'),
];

for (const [name, before, after] of [
  ['queued to running', connection, {...connection, syncStatus: 'RUNNING'}],
  [
    'partial ingestion',
    {...connection, syncStatus: 'RUNNING'},
    {...connection, syncStatus: 'PARTIAL'},
  ],
  [
    'failed ingestion',
    {...connection, syncStatus: 'RUNNING'},
    {...connection, syncStatus: 'FAILED'},
  ],
  [
    'missed polling cycle',
    {...connection, syncStatus: 'SUCCEEDED'},
    {
      ...connection,
      syncStatus: 'SUCCEEDED',
      lastSyncedAt: '2026-10-01T00:00:00Z',
    },
  ],
] satisfies [string, BankConnection, BankConnection][]) {
  test(`sync ${name} refreshes active data and invalidates every cached root`, async () => {
    const {client, poll} = syncHarness();
    await poll([before]);
    for (const key of cachedKeys) client.setQueryData(key, {revision: 0});
    const unrelated = ['example-unrelated'];
    client.setQueryData(unrelated, {revision: 0});
    let reads = 0;
    // eslint-disable-next-line @tanstack/query/exhaustive-deps -- reads counts HTTP-boundary calls, not a query parameter
    const observer = new QueryObserver(client, {
      queryKey: dashboardQueryKeys.reviewCounts,
      queryFn: () => Promise.resolve({revision: ++reads}),
    });
    const unsubscribe = observer.subscribe(() => {});
    try {
      await poll([after]);
      expect(client.getQueryData(dashboardQueryKeys.reviewCounts)).toEqual({revision: 1});
      for (const key of cachedKeys.filter((key) => key !== dashboardQueryKeys.reviewCounts))
        expect(client.getQueryState(key)?.isInvalidated).toBe(true);
      expect(client.getQueryState(unrelated)?.isInvalidated).toBe(false);
    } finally {
      unsubscribe();
      client.clear();
    }
  });
}

test('initial reads, unchanged polls and unrelated metadata leave caches fresh', async () => {
  const {client, poll} = syncHarness();
  for (const key of cachedKeys) client.setQueryData(key, {revision: 0});
  try {
    await poll([connection]);
    await poll([connection]);
    await poll([
      {...connection, nextSyncAt: '2026-10-02T00:00:00Z', aspspName: 'Example renamed bank'},
    ]);
    await poll([{...connection, id: 'example-new-connection'}]);
    await expect(poll([connection], true)).rejects.toThrow('Synthetic connection failure');
    for (const key of cachedKeys) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  } finally {
    client.clear();
  }
});
