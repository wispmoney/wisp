import {InfiniteQueryObserver} from '@tanstack/react-query';
import {expect, test} from 'vitest';

import {dashboardQueryKeys} from '../../src/features/banking/api/aggregate-query-keys';
import {bankQueryKeys} from '../../src/features/banking/api/query-keys';
import type {BankTransactionFilterParams} from '../../src/features/banking/types/bank-transaction';
import * as apiModule from '../../src/utils/api';
import {HttpError} from '../../src/utils/request-errors';
import {createHookHarness} from '../utils/hook-harness';

type TransferInput = {id: string; override: 'MARKED' | 'UNMARKED'};

function mutationHarness(response: Record<string, unknown>, reject = false) {
  const request = () =>
    reject
      ? Promise.reject(new HttpError(422, 'Synthetic mutation failure'))
      : Promise.resolve(response);
  const {client, renderHook} = createHookHarness({
    '@/utils/api': {
      ...apiModule,
      api: {patch: request, delete: request},
      getSessionSignal: () => new AbortController().signal,
    },
    '@/hooks/use-connection': {useIsOnline: () => true},
  });
  const hook = <T>(filename: string, exportName: string) =>
    renderHook<T>(`src/features/${filename}`, exportName);
  return {client, hook};
}

const pagesOf = (...pages: {transactions: unknown[]; total: number}[]) => ({
  pages,
  pageParams: pages.map((_, index) => index),
});

function observeList(
  client: ReturnType<typeof mutationHarness>['client'],
  key: readonly unknown[],
  page: () => {transactions: unknown[]; total: number},
) {
  const observer = new InfiniteQueryObserver(client, {
    queryKey: key,
    queryFn: () => Promise.resolve(page()),
    initialPageParam: 0,
    getNextPageParam: () => undefined,
  });
  return observer.subscribe(() => {});
}

for (const filters of [
  {cashFlows: ['INCOME']},
  {categoryStatuses: ['FAILED']},
  {categoryStatuses: ['CATEGORIZING']},
] satisfies BankTransactionFilterParams[]) {
  test(`a saved transaction refetches the ${JSON.stringify(filters)} drill`, async () => {
    const {client, hook} = mutationHarness({
      id: 'example-transaction',
      category: 'REFUND',
      categoryStatus: 'COMPLETED',
    });
    const key = bankQueryKeys.transactions(filters, undefined);
    let reads = 0;
    client.setQueryData(
      key,
      pagesOf({transactions: [{id: 'example-transaction', category: null}], total: 1}),
    );
    const unsubscribe = observeList(client, key, () => {
      reads++;
      return {transactions: [], total: 0};
    });
    try {
      const mutation = hook<{
        updateBankTransactionOwnTransfer: (input: TransferInput) => Promise<unknown>;
      }>(
        'banking/api/use-update-bank-transaction-own-transfer.ts',
        'useUpdateBankTransactionOwnTransfer',
      );
      await mutation.updateBankTransactionOwnTransfer({
        id: 'example-transaction',
        override: 'UNMARKED',
      });
      await expect
        .poll(() => client.getQueryData(key))
        .toEqual(pagesOf({transactions: [], total: 0}));
      expect(reads).toBe(1);
      expect(client.getQueryData(bankQueryKeys.transaction('example-transaction'))).toMatchObject({
        category: 'REFUND',
      });
    } finally {
      unsubscribe();
      client.clear();
    }
  });
}

test('a saved transaction refreshes a drill that did not previously contain the transaction', async () => {
  const updated = {id: 'example-transaction', category: 'SHOPPING', categoryStatus: 'COMPLETED'};
  const {client, hook} = mutationHarness(updated);
  const key = bankQueryKeys.transactions({cashFlows: ['INCOME']}, undefined);
  client.setQueryData(key, pagesOf({transactions: [], total: 0}));
  const unsubscribe = observeList(client, key, () => ({transactions: [updated], total: 1}));
  try {
    const mutation = hook<{
      updateBankTransactionOwnTransfer: (input: TransferInput) => Promise<unknown>;
    }>(
      'banking/api/use-update-bank-transaction-own-transfer.ts',
      'useUpdateBankTransactionOwnTransfer',
    );
    await mutation.updateBankTransactionOwnTransfer({id: updated.id, override: 'UNMARKED'});
    expect(client.getQueryData(key)).toEqual(pagesOf({transactions: [updated], total: 1}));
  } finally {
    unsubscribe();
    client.clear();
  }
});

for (const [filename, exportName, method, input] of [
  [
    'banking/api/use-update-bank-transaction-own-transfer.ts',
    'useUpdateBankTransactionOwnTransfer',
    'updateBankTransactionOwnTransfer',
    {id: 'example-transaction', override: 'MARKED'},
  ],
  [
    'accounts/api/use-delete-bank-connection.ts',
    'useDeleteBankConnection',
    'deleteBankConnection',
    'example-connection',
  ],
] as const) {
  test(`${method} invalidates every cached Home history and review counts`, async () => {
    const {client, hook} = mutationHarness({id: 'example-transaction', category: 'SHOPPING'});
    const keys = [
      dashboardQueryKeys.scopedCategories('2026-10-04', {accounts: undefined, period: undefined}),
      dashboardQueryKeys.scopedSources('month', '2026-10-04', {
        accounts: undefined,
        period: undefined,
      }),
      dashboardQueryKeys.reviewCounts,
    ];
    keys.forEach((key) => client.setQueryData(key, {cached: true}));
    try {
      const mutation = hook<Record<string, (input: unknown) => Promise<unknown>>>(
        filename,
        exportName,
      );
      await mutation[method](input);
      for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    } finally {
      client.clear();
    }
  });
  test(`${method} leaves dashboard caches fresh when the request fails`, async () => {
    const {client, hook} = mutationHarness({}, true);
    const key = dashboardQueryKeys.reviewCounts;
    client.setQueryData(key, {cached: true});
    try {
      const mutation = hook<Record<string, (input: unknown) => Promise<unknown>>>(
        filename,
        exportName,
      );
      await expect(mutation[method](input)).rejects.toThrow('Synthetic mutation failure');
      expect(client.getQueryData(key)).toEqual({cached: true});
      expect(client.getQueryState(key)?.isInvalidated).toBe(false);
    } finally {
      client.clear();
    }
  });
}
