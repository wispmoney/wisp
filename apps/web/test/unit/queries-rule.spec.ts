import tsParser from '@typescript-eslint/parser';
import {RuleTester} from 'eslint';
import {describe, test} from 'vitest';

import queries from '../../eslint-rules/queries.js';

RuleTester.describe = (name: string, body: () => void) => describe(name, body);
RuleTester.it = (name: string, body: () => void) => test(name, body);
RuleTester.itOnly = (name: string, body: () => void) => test.only(name, body);

const ruleTester = new RuleTester({languageOptions: {parser: tsParser}});

ruleTester.run('queries/shared-options', queries.rules['shared-options'], {
  valid: [
    {
      name: 'a hook that spreads shared options',
      code: `import {queryOptions, useQuery} from '@tanstack/react-query';
        export const importsQueryOptions = queryOptions({queryKey: ['imports'], queryFn: load});
        export const useImports = () => useQuery({...importsQueryOptions, enabled: false});`,
    },
    {
      name: 'a refresh of a key group',
      code: `import {useQueryClient} from '@tanstack/react-query';
        export function useRefresh() {
          const queryClient = useQueryClient();
          return () => queryClient.invalidateQueries({queryKey: bankQueryKeys.transactionsRoot});
        }`,
    },
  ],
  invalid: [
    {
      name: 'a request defined where it is used',
      code: `import {useQuery} from '@tanstack/react-query';
        export const useImports = () => useQuery({queryKey: ['imports'], queryFn: load});`,
      errors: [{message: /queryOptions\(\).*api folder.*"Query caches".*not a fix/s}],
    },
    {
      name: 'a saved key typed by hand',
      code: `import {useQueryClient} from '@tanstack/react-query';
        export function useImports() {
          const queryClient = useQueryClient();
          return queryClient.getQueryData(['imports']);
        }`,
      errors: [{message: /queryKey.*"Query caches".*not a fix/s}],
    },
  ],
});
