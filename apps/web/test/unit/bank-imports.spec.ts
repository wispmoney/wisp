import type {FetchQueryOptions} from '@tanstack/react-query';
import {expect, test} from 'vitest';

import {createHookHarness} from '../utils/hook-harness';

const IMPORTS = 'src/features/file-import/api/use-bank-imports.ts';

test('an unreachable API is asked again; a 404 from the import list turns import off after one request, until the API answers there again or an import succeeds', async () => {
  class HttpError extends Error {
    constructor(
      public status: number,
      public body?: unknown,
    ) {
      super(`HTTP ${status}`);
    }
  }
  let answer = (): Promise<unknown> => Promise.reject(new HttpError(503));
  let asked = 0;
  const api = {
    api: {
      get: () => {
        asked += 1;
        return answer();
      },
    },
    SessionChangedError: class extends Error {},
    isAuthError: () => false,
  };
  const requestErrors = {HttpError, NetworkError: class extends HttpError {}};
  const {client, load, renderHook} = createHookHarness({
    '@/utils/api': api,
    './api': api,
    '@/utils/request-errors': requestErrors,
    './request-errors': requestErrors,
  });
  const {bankImportsQueryOptions, storeImportSummary} = load(IMPORTS) as {
    bankImportsQueryOptions: FetchQueryOptions;
    storeImportSummary: (queryClient: typeof client, summary: {id: string}) => void;
  };
  // TanStack Query: a server render of a failed query without data reports it as about to fetch again.
  client.setQueryDefaults(bankImportsQueryOptions.queryKey, {retryOnMount: false});
  const ask = () =>
    client
      .fetchQuery({...bankImportsQueryOptions, retryDelay: 0, staleTime: 0})
      .catch(() => undefined);
  const state = () => renderHook<{state: string}>(IMPORTS, 'useBankImports').state;

  await ask();
  expect(asked, 'a 503 without the API’s own body is asked again').toBe(4);
  expect(state()).toBe('unknown');

  asked = 0;
  answer = () => Promise.reject(new HttpError(404));
  await ask();
  expect(asked, 'a 404 is the answer').toBe(1);
  expect(state()).toBe('off');

  answer = () => Promise.reject(new HttpError(500, {statusCode: 500, message: 'Failed'}));
  await ask();
  expect(state(), 'the API’s own failure').toBe('on');

  answer = () => Promise.reject(new HttpError(404));
  await ask();
  expect(state()).toBe('off');
  storeImportSummary(client, {id: 'example-import'});
  expect(state(), 'an import that succeeded').toBe('on');
});
