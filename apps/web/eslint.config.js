import {FlatCompat} from '@eslint/eslintrc';
import js from '@eslint/js';
import playwrightRecommended from 'eslint-plugin-playwright';
import reactRefresh from 'eslint-plugin-react-refresh';
import reactX from 'eslint-plugin-react-x';
import * as espree from 'espree';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import apiErrorText from './eslint-rules/api-error-text.js';
import copy from './eslint-rules/copy.js';
import design from './eslint-rules/design.js';
import layers from './eslint-rules/layers.js';
import money from './eslint-rules/money.js';
import playwright, {SEED_IMPORTS, SPEC_LINES} from './eslint-rules/playwright.js';
import queries from './eslint-rules/queries.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const compat = new FlatCompat({
  baseDirectory: __dirname,
  recommendedConfig: js.configs.recommended,
});

export const PART_IMPORTS = {
  transactions: ['merchants', 'reporting-currency', 'add-data'],
  merchants: ['reporting-currency'],
  'add-data': ['file-import'],
  notifications: ['file-import', 'install'],
  'quick-search': ['transactions', 'merchants', 'add-data'],
  'to-do': ['add-data', 'file-import', 'install', 'notifications'],
};

const NO_ACTIVE_ELEMENT = {
  object: 'document',
  property: 'activeElement',
  message:
    'Take the focus-return target from event.currentTarget: Safari on iPhone does not focus a tapped button.',
};
const NO_CHECK_VISIBILITY = {
  property: 'checkVisibility',
  message:
    'Use isShown (src/utils/is-shown.ts): Safari has checkVisibility only from 17.4 (apps/web/docs/env-boundaries.md, "Supported browsers").',
};
const PAGE_LOAD_CLOCK =
  'Only src/utils/saved-data.ts keeps the page-load time; use loadedThisPage or withinOfflineLimit (apps/web/docs/frontend-conventions.md, "Query caches").';
const NO_PAGE_LOAD_PROPERTIES = ['timeOrigin', 'timing'].map((property) => ({
  object: 'performance',
  property,
  message: PAGE_LOAD_CLOCK,
}));
export const NO_PAGE_LOAD_SYNTAX = [
  {
    selector:
      "CallExpression[callee.property.name='getEntriesByType'][arguments.0.value='navigation']",
    message: PAGE_LOAD_CLOCK,
  },
  {
    selector:
      "CallExpression[callee.object.name='Date'][callee.property.name='now']:not(:function CallExpression, PropertyDefinition[static=false] CallExpression)",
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
const STEPS_BACK_UNSEEN =
  'Go back through the router\'s history: a failed save waits for the steps back asked for there (apps/web/docs/frontend-conventions.md, "Feedback: one message per event").';
const SAMPLES_WITH_STEPS_OF_THEIR_OWN = ['src/catalogue/interactive.tsx'];
const NO_BROWSER_HISTORY = {name: 'history', message: STEPS_BACK_UNSEEN};
const SPREADS_WITHOUT_KEY =
  "JSXElement > JSXOpeningElement:has(> JSXSpreadAttribute):not(:has(> JSXAttribute[name.name='key']))";
const ON_A_CONDITION = ' > :matches(ConditionalExpression, LogicalExpression)';
const LIST_ITEM_PLACES = [
  'ArrayExpression',
  ...[
    '',
    ' > BlockStatement > ReturnStatement',
    ' > BlockStatement > IfStatement > ReturnStatement',
    ' > BlockStatement > IfStatement > BlockStatement > ReturnStatement',
  ]
    .map((body) => `CallExpression[callee.property.name=/^(map|flatMap|from)$/] > :function${body}`)
    .flatMap((shown) => [shown, shown + ON_A_CONDITION]),
];
// eslint-plugin-react-x: `no-missing-key` skips an element that spreads props.
const NO_SPREAD_WITHOUT_KEY = {
  selector: LIST_ITEM_PLACES.map((place) => `${place} > ${SPREADS_WITHOUT_KEY}`).join(', '),
  message: 'Give the list item its own `key`: spread props do not count as one.',
};
const SOURCE_SYNTAX = [
  NO_SPREAD_WITHOUT_KEY,
  {
    selector:
      "MemberExpression[property.name=/^(back|forward|go)$/][object.property.name='history'][object.object.name=/^(window|globalThis|self)$/]",
    message: STEPS_BACK_UNSEEN,
  },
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
const MONEY_WRITTEN_ELSEWHERE = {
  'src/utils/money.ts': 'the formatters',
  'src/utils/format-currency.ts': 'the formatters',
  'src/utils/cents.ts': 'an amount to send or write in a file',
  'src/catalogue/**': 'sample data in the shape the API sends',
};
const NEVER_HOLDS_IBAN = {
  Account: "the person's own name",
  Bank: 'a bank in the list Wisp ships',
  BankConnectionAspsp: "a bank in the provider's list",
  ErrorCopy: "Wisp's own words",
  PersonalAccessToken: 'a name the person gives a token',
  Session: 'a browser and a device',
  Tag: 'a name the person gives a tag',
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
const LONG_CLOCK_JUMP = {
  selector:
    "CallExpression[callee.object.property.name='clock'][callee.property.name=/^(runFor|fastForward)$/]:not([arguments.0.value<15000])",
  message:
    'Jump the clock with runClock or skipClock (test/utils/clock.ts), or write a jump under 15 seconds as plain milliseconds (apps/web/docs/e2e-helpers.md, "Helpers").',
};
const SHARED_TEST_RULES = [NO_STILL_TEST_NAME, REAL_SCROLL];
const TEST_RULES = [...SHARED_TEST_RULES, LONG_CLOCK_JUMP];
const CLOCK_JUMP_FILES = {
  'waits for open requests before it moves the clock': ['test/utils/clock.ts'],
};
const THEME_HELPERS =
  'Set the theme with storeTheme and assert it with expectTheme (test/utils/layout.ts).';
const THEME_MECHANISM_FILES = ['test/utils/layout.ts', 'test/e2e/settings/theme.spec.ts'];

const SHARED_WITH_API_ERRORS = {
  'the short wait, where waiting helps (docs/wording.md)': ['Try again in a moment.'],
};

export const THEME_SYNTAX = [
  {selector: "ObjectExpression > Property[key.name='colorScheme']", message: THEME_HELPERS},
  {selector: "Literal[value='vite-ui-theme']", message: THEME_HELPERS},
  {
    selector:
      "CallExpression[callee.object.property.name='classList'][callee.object.object.property.name='documentElement'][callee.property.name=/^(add|remove|replace|toggle)$/]",
    message: THEME_HELPERS,
  },
];

const LOOK_AT_PLACE_OF_USE = {
  'a box with no look of its own: what it holds decides': {
    components: ['ScrollArea', 'FigureRoom'],
    looks: ['border', 'corner', 'least size', 'padding'],
  },
  'an amount takes the ink of the line it stands in, struck through when left out': {
    components: ['Figure'],
    looks: ['colour', 'line'],
  },
  'a grey bar stands for text and is as high as that text': {
    components: ['WordBone'],
    looks: ['type'],
  },
};

const TEST_ID_REASONS = {
  'a chart mark, which has no role or name': [
    'balance-line',
    'left-over-bar',
    'money-flow-band',
    'usual-line',
  ],
  'a hidden file input, which has no role': ['bank-import-file-input'],
  'a decorative part a layout check measures': [
    'bank-import-account-tile',
    'bank-step-skeleton',
    'category-icon',
    'account-bank-logo',
    'accounts-header-total',
    'merchant-logo-tile',
  ],
  'a layout box a layout check measures, which has no role': [
    'app-phone-header',
    'chart-room',
    'page-content',
    'page-title-row',
  ],
  'a scroll container a layout check scrolls, which has no role': [
    'category-impact-body',
    'category-impact-step',
    'join-pairs-scroll',
  ],
};
const SEEDED_EMAILS = [
  ...readFileSync(
    path.join(__dirname, '../api/scripts/seed-data/seed.constants.ts'),
    'utf8',
  ).matchAll(/_EMAIL = '([^']+)'/g),
].map(([, email]) => email);

export const MAY_SCROLL_BY_THEMSELVES = {
  'draws the fades itself': [
    ...['scroll-area', 'menu', 'popup-content', 'tabs'].map(
      (name) => `src/components/core/${name}.tsx`,
    ),
  ],
  'shows a part inside a stand-in for the page': ['src/catalogue/**'],
};

const PICTURE_FOR_EACH_THEME = {
  'the logo is a drawing with its own colours, the same size in both themes': [
    'src/components/core/wordmark.tsx',
    'src/components/core/brand-symbol.tsx',
  ],
};
const READS_THE_THEME = {
  'the setting shows which theme is chosen': [
    'src/features/settings/components/theme-switcher.tsx',
  ],
};

export default [
  ...compat.config({
    env: {browser: true, es2020: true},
    extends: [
      'eslint:recommended',
      'plugin:@tanstack/eslint-plugin-query/recommended',
      'plugin:@typescript-eslint/recommended-type-checked',
      'plugin:react-hooks/recommended',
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
      project: ['./tsconfig.app.json', './tsconfig.test.json', './tsconfig.node.json'],
      tsconfigRootDir: __dirname,
    },
    rules: {
      // React: ignores the promise an event handler returns.
      '@typescript-eslint/no-misused-promises': ['error', {checksVoidReturn: {attributes: false}}],
      '@typescript-eslint/no-unused-vars': ['error', {argsIgnorePattern: '^_'}],
      // TanStack Router: redirects and not-found responses are thrown objects (`throw redirect()`).
      '@typescript-eslint/only-throw-error': 'off',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      'no-nested-ternary': 'error',
      // React Compiler: this rule reports only libraries the compiler would skip memoizing, such as react-hook-form's `watch`.
      'react-hooks/incompatible-library': 'off',
    },
  }),
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {'react-refresh': reactRefresh, 'react-x': reactX},
    rules: {
      'react-x/no-missing-key': 'error',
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
      'design/values': 'error',
      'no-restricted-globals': ['error', NO_BROWSER_HISTORY, ...NO_STORAGE_GLOBALS],
      'no-restricted-properties': [
        'error',
        NO_ACTIVE_ELEMENT,
        NO_CHECK_VISIBILITY,
        ...NO_PAGE_LOAD_PROPERTIES,
        ...NO_STORAGE_PROPERTIES,
      ],
      'no-restricted-syntax': ['error', ...SOURCE_SYNTAX, ...NO_PAGE_LOAD_SYNTAX],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: Object.values(MAY_SCROLL_BY_THEMSELVES).flat(),
    plugins: {design},
    rules: {'design/scrollers': 'error'},
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: Object.values(PICTURE_FOR_EACH_THEME).flat(),
    plugins: {design},
    rules: {'design/themes': 'error'},
  },
  {
    files: Object.values(READS_THE_THEME).flat(),
    plugins: {design},
    rules: {'design/themes': ['error', {mayReadTheme: true}]},
  },
  {
    files: ['src/**/*.tsx'],
    ignores: ['src/components/core/**'],
    plugins: {design},
    rules: {'design/restyle': ['error', {reasons: LOOK_AT_PLACE_OF_USE}]},
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/routeTree.gen.ts'],
    plugins: {layers, queries},
    rules: {
      'layers/imports': ['error', {partImports: PART_IMPORTS}],
      'queries/shared-options': 'error',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: Object.keys(MONEY_WRITTEN_ELSEWHERE),
    plugins: {money},
    rules: {
      'money/formatters': 'error',
      'money/personal-text': ['error', {neverHoldsIban: NEVER_HOLDS_IBAN}],
    },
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
    files: ['src/utils/saved-data.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        NO_ACTIVE_ELEMENT,
        NO_CHECK_VISIBILITY,
        ...NO_STORAGE_PROPERTIES,
      ],
      'no-restricted-syntax': ['error', ...SOURCE_SYNTAX],
    },
  },
  {
    files: SAMPLES_WITH_STEPS_OF_THEIR_OWN,
    rules: {'no-restricted-globals': ['error', ...NO_STORAGE_GLOBALS]},
  },
  {
    files: ['src/utils/storage.ts', 'src/utils/offline-storage.ts'],
    rules: {
      'no-restricted-globals': ['error', NO_BROWSER_HISTORY],
      'no-restricted-properties': [
        'error',
        NO_ACTIVE_ELEMENT,
        NO_CHECK_VISIBILITY,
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
    plugins: {copy, 'api-error-text': apiErrorText},
    rules: {
      'copy/text': 'error',
      'api-error-text/from-contracts': ['error', {reasons: SHARED_WITH_API_ERRORS}],
    },
  },
  {
    files: ['src/features/support/components/{terms,privacy}-page.tsx'],
    rules: {'copy/text': ['error', {namesWisp: true, namesServer: true}]},
  },
  {
    files: ['test/**/*.{ts,tsx}'],
    plugins: {'wisp-playwright': playwright},
    rules: {
      'wisp-playwright/release-in-finally': 'error',
      'wisp-playwright/count-after-toasts': 'error',
      'no-restricted-syntax': ['error', ...TEST_RULES, ...THEME_SYNTAX],
    },
  },
  {
    ...playwrightRecommended.configs['flat/recommended'],
    files: ['test/**/*.ts'],
    ignores: ['test/unit/**'],
  },
  {
    files: ['test/**/*.ts'],
    ignores: ['test/unit/**'],
    plugins: {'wisp-playwright': playwright},
    rules: {
      'playwright/expect-expect': ['warn', {assertFunctionPatterns: ['^expect[A-Z]']}],
      'playwright/no-skipped-test': ['warn', {allowConditional: true}],
      'wisp-playwright/test-id': ['error', {reasons: TEST_ID_REASONS}],
      'wisp-playwright/toast-helper': 'error',
      'wisp-playwright/typed-mock': 'error',
      'wisp-playwright/mock-helper': 'error',
      'wisp-playwright/seeded-account': ['error', {emails: SEEDED_EMAILS}],
      '@typescript-eslint/no-restricted-imports': ['error', SEED_IMPORTS],
    },
  },
  {
    files: ['test/utils/toasts.ts'],
    rules: {'wisp-playwright/toast-helper': 'off'},
  },
  {
    files: ['test/**/*.spec.ts'],
    rules: {'max-lines': ['error', SPEC_LINES]},
  },
  {
    files: THEME_MECHANISM_FILES,
    rules: {'no-restricted-syntax': ['error', ...TEST_RULES]},
  },
  {
    files: Object.values(CLOCK_JUMP_FILES).flat(),
    rules: {'no-restricted-syntax': ['error', ...SHARED_TEST_RULES, ...THEME_SYNTAX]},
  },
  {
    files: ['test/e2e/**/*.{ts,tsx}'],
    rules: {
      'wisp-playwright/max-checks': ['error', {max: 20}],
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
          ...SEED_IMPORTS,
        },
      ],
    },
  },
  {
    files: ['public/*.js'],
    languageOptions: {
      parser: espree,
      ecmaVersion: 5,
      sourceType: 'script',
      parserOptions: {project: null},
    },
    plugins: {copy},
    rules: {'copy/text': 'error'},
  },
  // apps/web/docs/env-boundaries.md, "The first frame": this script needs to run in supported browsers only.
  {files: ['public/first-theme.js'], languageOptions: {ecmaVersion: 2019}},
  {
    files: ['src/routes/**/*.{ts,tsx}'],
    rules: {
      // TanStack Router: splits a route file's `Route` export from its components.
      'react-refresh/only-export-components': 'off',
    },
  },
];
