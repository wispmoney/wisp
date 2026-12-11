// Whether file import is on, from the import list's answer: no page, so this uses Playwright's own `test`.
import {expect, test} from '@playwright/test';
import type {FetchQueryOptions} from '@tanstack/react-query';

import {createHookHarness} from '../utils/hook-harness';

const IMPORTS = 'src/features/file-import/api/use-bank-imports.ts';

test('a 404 from the import list turns import off after one request; an unreachable API is asked again', async () => {
  class HttpError extends Error {
    constructor(
      public status: number,
      public body?: unknown,
    ) {
      super(`HTTP ${status}`);
    }
  }
  let answer = (): Promise<unknown> => Promise.reject(new HttpError(404));
  let asked = 0;
  const {client, load, renderHook} = createHookHarness({
    '@/utils/api': {
      api: {
        get: () => {
          asked += 1;
          return answer();
        },
      },
      HttpError,
      NetworkError: class extends HttpError {},
      SessionChangedError: class extends Error {},
      isAuthError: () => false,
    },
  });
  const {bankImportsQueryOptions} = load(IMPORTS) as {bankImportsQueryOptions: FetchQueryOptions};
  // A server render of a failed query without data reports it as about to fetch again; read the stored answer instead.
  client.setQueryDefaults(bankImportsQueryOptions.queryKey, {retryOnMount: false});
  const ask = () =>
    client.fetchQuery({...bankImportsQueryOptions, retryDelay: 0}).catch(() => undefined);
  const state = () => renderHook<{state: string}>(IMPORTS, 'useBankImports').state;

  await ask();
  expect(asked, 'a 404 is the answer').toBe(1);
  expect(state()).toBe('off');

  asked = 0;
  answer = () => Promise.reject(new HttpError(503));
  await ask();
  expect(asked, 'a 503 without the API’s own body is asked again').toBe(4);
  expect(state()).toBe('unknown');
});
