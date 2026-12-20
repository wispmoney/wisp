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
const PAGE_LOAD_CLOCK =
  'Only src/utils/saved-data.ts keeps the page-load time; use loadedThisPage or withinOfflineLimit (apps/web/docs/frontend-conventions.md, "Query caches").';
const NO_PAGE_LOAD_PROPERTIES = ['timeOrigin', 'timing'].map((property) => ({
  object: 'performance',
  property,
  message: PAGE_LOAD_CLOCK,
}));
const NO_PAGE_LOAD_SYNTAX = [
  {
    selector:
      "CallExpression[callee.property.name='getEntriesByType'][arguments.0.value='navigation']",
    message: PAGE_LOAD_CLOCK,
  },
  {
    selector:
      ":matches(Program > VariableDeclaration, Program > ExportNamedDeclaration > VariableDeclaration) CallExpression[callee.object.name='Date'][callee.property.name='now']:not(:function CallExpression)",
    message: PAGE_LOAD_CLOCK,
  },
];
const BROWSER_STORAGE =
  'Use readStorage and writeStorage (src/utils/storage.ts; apps/web/docs/frontend-conventions.md, "Query caches"): reading or writing browser storage may throw.';
const STORAGE_AREAS = ['localStorage', 'sessionStorage'];
const NO_STORAGE_GLOBALS = STORAGE_AREAS.map((name) => ({name, message: BROWSER_STORAGE}));
const NO_STORAGE_PROPERTIES = ['window', 'globalThis', 'self'].flatMap((object) =>
  STORAGE_AREAS.map((property) => ({object, property, message: BROWSER_STORAGE})),
);
const SOURCE_SYNTAX = [
  {
    selector: "JSXAttribute[name.name='shouldScaleBackground']",
    message:
      'Drawers never scale the background: it moves the fixed tab bar and blackens the body during close.',
  },
  {
    selector:
      "CallExpression[callee.name='useMutation'] > ObjectExpression > Property[key.name=/^(retry|networkMode)$/]",
    message:
      'Mutations never retry or queue for replay: keep the defaults in `src/query-client.ts`.',
  },
];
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
      // React: ignores the promise an event handler returns.
      '@typescript-eslint/no-misused-promises': ['error', {checksVoidReturn: {attributes: false}}],
      '@typescript-eslint/no-unused-vars': ['error', {argsIgnorePattern: '^_'}],
      // TanStack Router: redirects and not-found responses are thrown objects (`throw redirect()`).
      '@typescript-eslint/only-throw-error': 'off',
      'no-nested-ternary': 'error',
      // React Compiler: this rule reports only libraries the compiler would skip memoizing, such as react-hook-form's `watch`.
      'react-hooks/incompatible-library': 'off',
      // eslint-plugin-react: `prop-types` misreads typed forwarded props.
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
    // apps/web/DESIGN.md, "Enforcement": component source reaches colours and sizes through the theme; tests are out of scope.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/routeTree.gen.ts'],
    plugins: {design},
    rules: {
      'design/tokens': 'error',
      'design/bans': 'error',
      'no-restricted-globals': ['error', ...NO_STORAGE_GLOBALS],
      'no-restricted-properties': [
        'error',
        NO_TOAST_PROMISE,
        NO_ACTIVE_ELEMENT,
        ...NO_PAGE_LOAD_PROPERTIES,
        ...NO_STORAGE_PROPERTIES,
      ],
      'no-restricted-syntax': ['error', ...SOURCE_SYNTAX, ...NO_PAGE_LOAD_SYNTAX],
    },
  },
  {
    files: ['src/utils/toast-request.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        NO_ACTIVE_ELEMENT,
        ...NO_PAGE_LOAD_PROPERTIES,
        ...NO_STORAGE_PROPERTIES,
      ],
    },
  },
  {
    files: ['src/utils/saved-data.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        NO_TOAST_PROMISE,
        NO_ACTIVE_ELEMENT,
        ...NO_STORAGE_PROPERTIES,
      ],
      'no-restricted-syntax': ['error', ...SOURCE_SYNTAX],
    },
  },
  {
    files: ['src/utils/storage.ts', 'src/utils/offline-storage.ts'],
    rules: {
      'no-restricted-globals': 'off',
      'no-restricted-properties': [
        'error',
        NO_TOAST_PROMISE,
        NO_ACTIVE_ELEMENT,
        ...NO_PAGE_LOAD_PROPERTIES,
      ],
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
    // docs/wording.md, "Checking": tests are left out, since they quote the text they look for.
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
      // TanStack Router: splits a route file's `Route` export from its components.
      'react-refresh/only-export-components': 'off',
    },
  },
];
