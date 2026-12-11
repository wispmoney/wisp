import {FlatCompat} from '@eslint/eslintrc';
import js from '@eslint/js';
import reactRefresh from 'eslint-plugin-react-refresh';
import * as espree from 'espree';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import copy from './eslint-rules/copy.js';
import design from './eslint-rules/design.js';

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
const THEME_HELPERS =
  'Set the theme with storeTheme and assert it with expectTheme (test/utils/layout.ts).';
// Files whose subject is the theme mechanism itself: the helpers, the Appearance page object, the theme setting, and
// the status bar's colour, which follows the system scheme on signed-out pages.
const THEME_MECHANISM_FILES = [
  'test/utils/layout.ts',
  'test/pages/appearance-settings.page.ts',
  'test/e2e/settings/theme.spec.ts',
  'test/e2e/navigation/app-shell.spec.ts',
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
    rules: {
      'no-restricted-syntax': [
        'error',
        NO_STILL_TEST_NAME,
        {
          selector:
            "CallExpression[callee.property.name='emulateMedia'] > ObjectExpression > Property[key.name='colorScheme']",
          message: THEME_HELPERS,
        },
        {selector: "Literal[value='vite-ui-theme']", message: THEME_HELPERS},
      ],
    },
  },
  {
    files: THEME_MECHANISM_FILES,
    rules: {'no-restricted-syntax': ['error', NO_STILL_TEST_NAME]},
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
