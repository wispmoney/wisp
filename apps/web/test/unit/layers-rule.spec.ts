import tsParser from '@typescript-eslint/parser';
import {RuleTester} from 'eslint';
import {fileURLToPath} from 'node:url';
import {describe, expect, test} from 'vitest';

import layers from '../../eslint-rules/layers.js';
import {PART_IMPORTS} from '../../eslint.config.js';

RuleTester.describe = (name: string, body: () => void) => describe(name, body);
RuleTester.it = (name: string, body: () => void) => test(name, body);
RuleTester.itOnly = (name: string, body: () => void) => test.only(name, body);

const ruleTester = new RuleTester({languageOptions: {parser: tsParser}});
const inSrc = (file: string) => fileURLToPath(new URL(`../../src/${file}`, import.meta.url));

const partImports = {transactions: ['merchants'], merchants: ['reporting-currency']};
const options = [{partImports}];

ruleTester.run('layers/imports', layers.rules.imports, {
  valid: [
    {
      name: 'a screen reads shared code, bank data and a part',
      filename: inSrc('features/home/components/home-page.tsx'),
      code: `import {cn} from '@/utils/cn';\nimport {bankQueryKeys} from '@/features/banking/api/query-keys';\nimport {useAddData} from '@/features/add-data/use-add-data';`,
    },
    {
      name: 'a feature reads its own files and packages',
      filename: inSrc('features/trends/components/trends-page.tsx'),
      code: `import {useQuery} from '@tanstack/react-query';\nimport {trend} from '../utils/trend';\nimport {Trend} from '@/features/trends/components/trend';`,
    },
    {
      name: 'a part reads a part it is listed for',
      filename: inSrc('features/transactions/components/filter-facets.tsx'),
      code: `import {useGetMerchant} from '@/features/merchants/api/use-get-merchant';`,
      options,
    },
    {
      name: 'a route renders a screen inside the shell',
      filename: inSrc('routes/index.tsx'),
      code: `import {AppShell} from '../components/shell/app-shell';\nimport {HomePage} from '@/features/home/components/home-page';`,
    },
    {
      name: 'the catalogue reads any layer',
      filename: inSrc('catalogue/parts.tsx'),
      code: `import {NavItem} from '@/components/shell/nav-item';\nimport {HomePage} from '@/features/home/components/home-page';`,
    },
  ],
  invalid: [
    {
      name: 'shared code reads a feature',
      filename: inSrc('utils/handle-redirect.ts'),
      code: `import {sourceTagOf} from '@/features/auth/types/source-tag';`,
      errors: [
        {
          message:
            'This file is in shared code, and imports from `auth` (a screen), a higher layer. What it needs belongs in shared code (src/components, src/hooks or src/utils): move it there, or have the higher layer pass it in (apps/web/docs/frontend-conventions.md, "Layers"). Deleting the feature or disabling this rule is not a fix.',
        },
      ],
    },
    {
      name: 'bank data reads a part, by any form of import',
      filename: inSrc('features/banking/api/transaction-writes.ts'),
      code: [
        `import type {Merchant} from '../../merchants/types/merchant';`,
        `export {merchantQueryKeys} from '@/features/merchants/api/merchant-query-keys';`,
        `export * from '@/features/merchants/api/merchant-query-keys';`,
        `const panel = () => import('@/features/merchants/components/merchant-panel');`,
      ].join('\n'),
      errors: [{messageId: 'up'}, {messageId: 'up'}, {messageId: 'up'}, {messageId: 'up'}],
    },
    {
      name: 'a part reads a screen',
      filename: inSrc('features/add-data/components/add-data-sheet.tsx'),
      code: `import {useJoinAccounts} from '@/features/accounts/api/use-join-accounts';`,
      errors: [
        {
          messageId: 'up',
          data: {
            from: '`add-data` (a part)',
            to: '`accounts` (a screen)',
            home: '`add-data` or a layer below it',
          },
        },
      ],
    },
    {
      name: 'a screen reads navigation',
      filename: inSrc('features/home/components/home-page.tsx'),
      code: `import {AppNav} from '@/components/shell/app-nav';\nimport {router} from '@/router';`,
      errors: [{messageId: 'up'}, {messageId: 'up'}],
    },
    {
      name: 'the app reads the catalogue',
      filename: inSrc('app.tsx'),
      code: `import {Parts} from './catalogue/parts';`,
      errors: [{messageId: 'up'}],
    },
    {
      name: 'a screen reads another screen',
      filename: inSrc('features/home/utils/needs.ts'),
      code: `import {ownerBanks} from '@/features/accounts/utils/account-labels';`,
      errors: [{messageId: 'screens', data: {from: 'home', to: 'accounts'}}],
    },
    {
      name: 'a part reads a part against the listed direction',
      filename: inSrc('features/merchants/api/use-get-merchant.ts'),
      code: `import {useLedger} from '@/features/transactions/api/use-ledger';`,
      options,
      errors: [{messageId: 'parts', data: {from: 'merchants', to: 'transactions'}}],
    },
    {
      name: 'a bank request reads a screen',
      filename: inSrc('features/banking/api/use-get-bank-balance-trend.ts'),
      code: `import {homeSearchSchema} from '@/features/home/utils/home-search';`,
      errors: [
        {
          messageId: 'up',
          data: {
            from: '`banking`',
            to: '`home` (a screen)',
            home: '`banking` or shared code (src/components, src/hooks or src/utils)',
          },
        },
      ],
    },
    {
      name: 'bank data reads a component of a screen and of two parts',
      filename: inSrc('features/banking/components/bank-transaction-details.tsx'),
      code: [
        `import {RecurringPage} from '@/features/upcoming/components/recurring-page';`,
        `import {ConnectBankSteps} from '@/features/add-data/components/connect-bank-steps';`,
        `import {CategorizeOneByOne} from '@/features/transactions/components/categorize-one-by-one';`,
      ].join('\n'),
      errors: ['`upcoming` (a screen)', '`add-data` (a part)', '`transactions` (a part)'].map(
        (to) => ({
          messageId: 'up',
          data: {
            from: '`banking`',
            to,
            home: '`banking` or shared code (src/components, src/hooks or src/utils)',
          },
        }),
      ),
    },
    {
      name: 'a feature folder without a layer',
      filename: inSrc('features/budgets/components/budgets-page.tsx'),
      code: `export const a = 1;`,
      errors: [{message: /`src\/features\/budgets` has no layer.*"Layers".*not a fix/s}],
    },
  ],
});

test('the parts import each other one way, without loops', () => {
  const left = new Map(Object.entries(PART_IMPORTS));
  const open = ([, targets]: [string, string[]]) => targets.some((target) => left.has(target));
  for (let before = Infinity; left.size < before;) {
    before = left.size;
    for (const entry of left) if (!open(entry)) left.delete(entry[0]);
  }
  expect([...left.keys()]).toEqual([]);
});
