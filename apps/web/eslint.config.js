import {FlatCompat} from '@eslint/eslintrc';
import js from '@eslint/js';
import reactRefresh from 'eslint-plugin-react-refresh';
import * as espree from 'espree';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import copy from './eslint-rules/copy.js';
import design from './eslint-rules/design.js';
import playwright from './eslint-rules/playwright.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const compat = new FlatCompat({
  baseDirectory: __dirname,
  recommendedConfig: js.configs.recommended,
});

const NO_TOAST_PROMISE = {
  object: 'toast',
  property: 'promise',
  message:
    'Use toastRequest (src/utils/toast-request.ts): toast.promise toasts again a failure the api wrapper already toasted.',
};
const NO_ACTIVE_ELEMENT = {
  object: 'document',
  property: 'activeElement',
  message:
    'Take the focus-return target from event.currentTarget: Safari on iPhone does not focus a tapped button.',
};
const TEST_CALL = /^(test|it|describe)$/;
const NO_STILL_TEST_NAME = {
  selector: `:matches(CallExpression[callee.name=${TEST_CALL}], CallExpression[callee.object.name=${TEST_CALL}], CallExpression[callee.object.object.name=${TEST_CALL}]) > :matches(Literal.arguments:first-child[value=/^still\\s/i], TemplateLiteral.arguments:first-child[quasis.0.value.raw=/^still\\s/i])`,
  message: 'Name the behaviour the test checks now, not that it still holds.',
};
const REAL_SCROLL = {
  selector: "CallExpression[callee.property.name='scrollIntoViewIfNeeded']",
  message:
    'Scroll with the mouse wheel or a touch swipe, as people do: this scrolls by script and passes where real scrolling is broken.',
};
const TEST_RULES = [NO_STILL_TEST_NAME, REAL_SCROLL];
const THEME_HELPERS =
  'Set the theme with storeTheme and assert it with expectTheme (test/utils/layout.ts).';
const THEME_MECHANISM_FILES = [
  'test/utils/layout.ts',
  'test/pages/appearance-settings.page.ts',
  'test/e2e/settings/theme.spec.ts',
];

export default [
  ...compat.config({
    env: {browser: true, es2020: true},
    settings: {
      react: {
        version: 'detect',
      },
    },
    extends: [
      'eslint:recommended',
      'plugin:@tanstack/eslint-plugin-query/recommended',
      'plugin:@typescript-eslint/recommended-type-checked',
      'plugin:react-hooks/recommended',
      'plugin:react/recommended',
      'plugin:react/jsx-runtime',
      'prettier',
    ],
    overrides: [
      {
        extends: ['plugin:@typescript-eslint/disable-type-checked'],
        files: ['./**/*.js'],
      },
    ],
    ignorePatterns: ['dist', '.eslintrc.cjs', 'eslint.config.js'],
    parser: '@typescript-eslint/parser',
    parserOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      project: ['./tsconfig.app.json', './tsconfig.node.json'],
      tsconfigRootDir: __dirname,
    },
    rules: {
      // Async JSX handlers are fine: React ignores the returned promise.
      '@typescript-eslint/no-misused-promises': ['error', {checksVoidReturn: {attributes: false}}],
      '@typescript-eslint/no-unused-vars': ['error', {argsIgnorePattern: '^_'}],
      // TanStack Router redirects and not-found responses are thrown objects (`throw redirect()`).
      '@typescript-eslint/only-throw-error': 'off',
      'no-nested-ternary': 'error',
      // Only reports what the React Compiler would skip memoizing (react-hook-form's `watch`); the compiler isn't used.
      'react-hooks/incompatible-library': 'off',
      // TypeScript checks props; the rule misreads typed forwarded props (`components/ui/calendar.tsx`).
      'react/prop-types': 'off',
    },
  }),
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {'react-refresh': reactRefresh},
    rules: {
      'react-refresh/only-export-components': ['warn', {allowConstantExport: true}],
    },
  },
  {
    // Component source reaches colours and sizes through the theme (DESIGN.md, Enforcement); tests are out of scope.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/routeTree.gen.ts'],
    plugins: {design},
    rules: {
      'design/tokens': 'error',
      'design/bans': 'error',
      'no-restricted-properties': ['error', NO_TOAST_PROMISE, NO_ACTIVE_ELEMENT],
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='shouldScaleBackground']",
          message:
            'Drawers never scale the background: it moves the fixed tab bar and blackens the body during close.',
        },
      ],
    },
  },
  {
    files: ['src/components/core/**/*.{ts,tsx}', 'src/catalogue/**/*.{ts,tsx}'],
    plugins: {design},
    rules: {'design/values': 'error'},
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/components/core/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@base-ui/*'],
              message:
                'Use the components in src/components/core, which give Base UI the design (DESIGN.md).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/utils/toast-request.ts'],
    rules: {
      'no-restricted-properties': ['error', NO_ACTIVE_ELEMENT],
    },
  },
  {
    files: ['{src,test}/**/*.{ts,tsx}'],
    plugins: {design},
    rules: {
      'design/exceptions': 'error',
    },
  },
  {
    // Tests quote the text they look for, old wording included.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/routeTree.gen.ts'],
    plugins: {copy},
    rules: {'copy/text': 'error'},
  },
  {
    files: ['test/**/*.{ts,tsx}'],
    plugins: {'wisp-playwright': playwright},
    rules: {
      'wisp-playwright/release-in-finally': 'error',
      'wisp-playwright/count-after-toasts': 'error',
      'no-restricted-syntax': [
        'error',
        ...TEST_RULES,
        {
          selector: "ObjectExpression > Property[key.name='colorScheme']",
          message: THEME_HELPERS,
        },
        {selector: "Literal[value='vite-ui-theme']", message: THEME_HELPERS},
      ],
    },
  },
  {
    files: THEME_MECHANISM_FILES,
    rules: {'no-restricted-syntax': ['error', ...TEST_RULES]},
  },
  {
    files: ['test/e2e/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@playwright/test',
              importNames: ['test', 'expect'],
              allowTypeImports: true,
              message:
                'Import test and expect from test/fixtures.ts, which sets up the app fixtures.',
            },
          ],
        },
      ],
    },
  },
  {
    // Old browsers run this script to learn they are too old, so it must parse as ES5 (public/browser-check.js).
    files: ['public/browser-check.js'],
    languageOptions: {
      parser: espree,
      ecmaVersion: 5,
      sourceType: 'script',
      parserOptions: {project: null},
    },
    plugins: {copy},
    rules: {'copy/text': 'error'},
  },
  {
    files: ['src/routes/**/*.{ts,tsx}'],
    rules: {
      // Route files export `Route` next to their components; TanStack Router splits them.
      'react-refresh/only-export-components': 'off',
    },
  },
];
