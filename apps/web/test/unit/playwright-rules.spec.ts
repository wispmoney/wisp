import tsPlugin from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import {RuleTester} from 'eslint';
import {builtinRules} from 'eslint/use-at-your-own-risk';
import {describe, test} from 'vitest';

import playwright, {SEED_IMPORTS, SPEC_LINES} from '../../eslint-rules/playwright.js';

RuleTester.describe = (name: string, body: () => void) => describe(name, body);
RuleTester.it = (name: string, body: () => void) => test(name, body);
RuleTester.itOnly = (name: string, body: () => void) => test.only(name, body);

const ruleTester = new RuleTester({languageOptions: {parser: tsParser}});

const held = 'let answer; const held = new Promise((resolve) => (answer = resolve));';
const inTest = (body: string) => `test('saves', async () => { ${body} });`;
const errors = [{messageId: 'finally'}];

ruleTester.run('release-in-finally', playwright.rules['release-in-finally'], {
  valid: [
    {
      name: 'released in a finally',
      code: inTest(`${held} try { await pending(); } finally { answer(); }`),
    },
    {
      name: 'released in the try, and again in its finally',
      code: inTest(
        `${held} try { await pending(); answer(); await shown(); } finally { answer(); }`,
      ),
    },
    {
      name: 'every queued reply released in a finally',
      code: inTest(
        'const queue = []; try { await pending(); } finally { for (const release of queue) release(); }',
      ),
    },
    {
      name: 'a queued reply released in the try, and the rest in its finally',
      code: inTest(
        'const queue = []; try { await pending(); queue.shift()!(); } finally { for (const go of queue) go(); }',
      ),
    },
    {
      name: 'a queued reply released in a finally',
      code: inTest('const queue = []; try { await pending(); } finally { queue.shift()?.(); }'),
    },
    {
      name: 'a signal sent from a route handler',
      code: inTest(`${held} await page.route('**/me', () => { answer(); });`),
    },
    {
      name: "a helper object's method called in a finally",
      code: inTest(
        'const api = await holdSettings(page); try { await pending(); api.release(); } finally { api.release(); }',
      ),
    },
    {name: 'a call that releases nothing', code: inTest('const open = () => {}; open();')},
  ],
  invalid: [
    {
      name: 'released after the assertions, whatever the resolver is called',
      code: inTest(`${held} await pending(); answer();`),
      errors,
    },
    {
      name: 'a release function from a helper',
      code: inTest('const {release} = await holdImports(page); await pending(); release();'),
      errors,
    },
    {
      name: 'an awaited release',
      code: inTest('const release = async () => {}; await pending(); await release();'),
      errors,
    },
    {
      name: 'a finally that releases something else',
      code: inTest(`${held} try { await pending(); answer(); } finally { cleanUp(); }`),
      errors,
    },
    {
      name: 'a release outside the try whose finally releases it',
      code: inTest(
        `${held} await pending(); answer(); try { await shown(); } finally { answer(); }`,
      ),
      errors,
    },
    {
      name: 'a method of a helper object',
      code: inTest('const api = await holdSettings(page); await pending(); api.release();'),
      errors,
    },
    {
      name: 'a finally that calls another method of the helper',
      code: inTest(
        'const api = await holdSettings(page); try { await pending(); api.release(); } finally { api.close(); }',
      ),
      errors,
    },
    {
      name: 'a finally that releases it only on a condition',
      code: inTest(`${held} try { await pending(); answer(); } finally { if (checked) answer(); }`),
      errors: [...errors, ...errors],
    },
    {
      name: 'a lone release in a finally, chosen by a condition',
      code: inTest(
        `${held} try { await pending(); } finally { await (saved ? answer() : reset()); }`,
      ),
      errors,
    },
    {
      name: 'a queued reply released after the assertions',
      code: inTest('const queue = []; await pending(); queue.shift()!();'),
      errors,
    },
    {
      name: 'a queued reply released in a finally only on a condition',
      code: inTest(
        'const queue = []; try { await pending(); } finally { saved && queue.shift()?.(); }',
      ),
      errors,
    },
    {
      name: 'a finally that only defines a callback which releases it',
      code: inTest(
        `${held} try { await pending(); answer(); } finally { const later = () => answer(); }`,
      ),
      errors,
    },
    {
      name: 'a catch without a finally',
      code: inTest(`${held} try { await pending(); answer(); } catch {}`),
      errors,
    },
  ],
});

const toasts = `page.locator('[data-sonner-toast]')`;
const countErrors = [{messageId: 'count'}];

ruleTester.run('count-after-toasts', playwright.rules['count-after-toasts'], {
  valid: [
    {
      name: 'counted once they have rendered',
      code: inTest(`expect(await countAfterToasts(page, ${toasts})).toBe(0);`),
    },
    {name: 'waiting for a toast to leave', code: inTest(`await expect(${toasts}).toBeHidden();`)},
    {
      name: 'a retrying count of something else',
      code: inTest(`const rows = page.locator('li'); await expect(rows).toHaveCount(2);`),
    },
    {
      name: 'a retrying count of something else, narrowed in place',
      code: inTest(
        `let rows = page.locator('li'); rows = rows.filter({hasText: 'Example'}); await expect(rows).toHaveCount(2);`,
      ),
    },
  ],
  invalid: [
    {
      name: 'a retrying count',
      code: inTest(`await expect(${toasts}).toHaveCount(1);`),
      errors: countErrors,
    },
    {
      name: 'a retrying count of some toasts',
      code: inTest(`await expect(${toasts}.filter({hasText: 'Example error'})).toHaveCount(0);`),
      errors: countErrors,
    },
    {
      name: 'a retrying count through variables',
      code: inTest(
        `const all = ${toasts}; const failed = all.filter({hasText: 'Example error'}); await expect(failed.first()).toHaveCount(0);`,
      ),
      errors: countErrors,
    },
    {
      name: 'a retrying count through a variable set later',
      code: inTest(`let shown; shown = ${toasts}; await expect(shown).toHaveCount(0);`),
      errors: countErrors,
    },
    {
      name: 'a retrying count of a locator narrowed to toasts in place',
      code: inTest(
        `let shown = page.getByText('Example'); shown = shown.and(${toasts}); await expect(shown).toHaveCount(0);`,
      ),
      errors: countErrors,
    },
    {
      name: 'a retrying count of the toast helper',
      code: inTest(`await expect(toasts(page).filter({hasText: 'Example error'})).toHaveCount(0);`),
      errors: countErrors,
    },
    {
      name: 'a retrying count of elements that are also toasts',
      code: inTest(`await expect(page.getByText('Example').and(${toasts})).toHaveCount(0);`),
      errors: countErrors,
    },
  ],
});

const reasons = {
  'chart marks have no role or name': ['pace-run'],
  'a hidden input has no role': ['bank-import-file-input'],
};
const testIdErrors = [{messageId: 'reason'}];

ruleTester.run('test-id', playwright.rules['test-id'], {
  valid: [
    {
      name: 'found by role and name',
      code: inTest(`await page.getByRole('button', {name: 'Save'}).click();`),
      options: [{reasons}],
    },
    {
      name: 'a test id listed under a reason',
      code: inTest(`await expect(page.getByTestId('pace-run')).toHaveCount(3);`),
      options: [{reasons}],
    },
    {
      name: 'a test id listed under another reason',
      code: inTest(`await page.getByTestId('bank-import-file-input').setInputFiles([]);`),
      options: [{reasons}],
    },
  ],
  invalid: [
    {
      name: 'a test id listed under no reason',
      code: inTest(`await page.getByTestId('app-sidebar').click();`),
      options: [{reasons}],
      errors: testIdErrors,
    },
    {
      name: 'a test id built from a template',
      code: inTest('await page.getByTestId(`bank-transaction-row-${id}`).click();'),
      options: [{reasons}],
      errors: testIdErrors,
    },
    {
      name: 'test ids matched by a pattern',
      code: inTest('await expect(page.getByTestId(/^pace-/)).toHaveCount(3);'),
      options: [{reasons}],
      errors: testIdErrors,
    },
    {
      name: 'a test id held in a variable',
      code: inTest(`const id = 'pace-run'; await page.getByTestId(id).click();`),
      options: [{reasons}],
      errors: testIdErrors,
    },
    {
      name: 'a raw test-id selector, even for a listed id',
      code: inTest(`await page.locator('[data-testid="pace-run"]').click();`),
      options: [{reasons}],
      errors: testIdErrors,
    },
    {
      name: 'a raw test-id selector in a template',
      code: inTest('await page.locator(`main [data-testid^="${prefix}"]`).click();'),
      options: [{reasons}],
      errors: testIdErrors,
    },
    {
      name: 'a test id read as an attribute',
      code: inTest(`const id = await row.getAttribute('data-testid');`),
      options: [{reasons}],
      errors: testIdErrors,
    },
  ],
});

const toastErrors = [{messageId: 'helper'}];

ruleTester.run('toast-helper', playwright.rules['toast-helper'], {
  valid: [
    {name: 'the toast helper', code: inTest(`await expect(toasts(page)).toBeHidden();`)},
    {
      name: 'a toast selector the helper does not cover',
      code: inTest(
        `await expect(page.locator('[data-sonner-toast][data-removed="false"]')).toBeVisible();`,
      ),
    },
  ],
  invalid: [
    {
      name: 'the raw toast selector',
      code: inTest(`await expect(page.locator('[data-sonner-toast]')).toBeHidden();`),
      errors: toastErrors,
    },
    {
      name: 'the raw toast selector in a template',
      code: inTest('const shown = scope.page().locator(`[data-sonner-toast]`);'),
      errors: toastErrors,
    },
  ],
});

const lines = (count: number) =>
  Array.from({length: count}, (_, line) => `const a${line} = ${line};`).join('\n');

ruleTester.run('spec size', builtinRules.get('max-lines')!, {
  valid: [{name: 'a spec at the cap', code: lines(800), options: [SPEC_LINES]}],
  invalid: [
    {
      name: 'a spec one line over the cap',
      code: lines(801),
      options: [SPEC_LINES],
      errors: [{messageId: 'exceed'}],
    },
    {
      name: 'blank and comment lines count',
      code: `${lines(799)}\n\n// Example comment`,
      options: [SPEC_LINES],
      errors: [{messageId: 'exceed'}],
    },
  ],
});

const SPEC = 'test/e2e/banking/example.spec.ts';
const HELPER = 'test/utils/api-mocks.ts';
const typedErrors = [{messageId: 'type'}];
const contractErrors = [{messageId: 'contract'}];
const fulfillErrors = [{messageId: 'fulfill'}];
const CONTRACT_IMPORT =
  "import type {Account, BankSyncRun, CodedErrorResponse} from '@wisp/contracts';";

ruleTester.run('typed-mock', playwright.rules['typed-mock'], {
  valid: [
    {
      name: 'a mock that names its response type',
      code: `${CONTRACT_IMPORT}\n${inTest(`await mockApi<Account>(page, '**/accounts/me', account);`)}`,
    },
    {
      name: 'a route answer that names its response type',
      code: `${CONTRACT_IMPORT}\n${inTest(`await bankSync(page, url, (route) => fulfillJson<BankSyncRun>(route, run));`)}`,
    },
    {
      name: 'a list, a union, a coded error or null from the contracts',
      code: `${CONTRACT_IMPORT}\n${inTest(
        `await mockApi<Account[]>(page, a, []); await mockApi<Account | null>(page, b, null); await mockApi<CodedErrorResponse<typeof CODE>>(page, c, body);`,
      )}`,
    },
    {
      name: 'a local alias of contract types',
      code: `${CONTRACT_IMPORT}\ntype Body = Account | BankSyncRun[];\n${inTest(`await mockApi<Body>(page, url, body);`)}`,
    },
    {
      name: "a helper's own type parameter",
      code: `function reply<Body>(route, body: Body) { return fulfillJson<Body>(route, body); }`,
    },
    {
      name: 'a reply with no JSON body: a status, a page, an image or a fetched reply as it came',
      filename: SPEC,
      code: inTest(
        `await bankSync(page, a, (route) => route.fulfill({status: 204})); await bankProvider(page, b, (route) => route.fulfill({contentType: 'text/html', body: '<h1>Example Bank</h1>'})); await bankProvider(page, c, (route) => route.fulfill({status: 200, contentType: 'image/svg+xml', body: LOGO})); await holdRequests(page, d, {then: (route) => route.fulfill({response})});`,
      ),
    },
    {
      name: 'the mock helpers sending JSON',
      filename: HELPER,
      code: `export const rateLimited = (route, body) => route.fulfill({status: 429, contentType: 'application/json', body: JSON.stringify(body)});`,
    },
  ],
  invalid: [
    {
      name: 'a ReturnType of a test builder',
      code: `${CONTRACT_IMPORT}\n${inTest(`await mockApi<ReturnType<typeof build>>(page, url, build());`)}`,
      errors: contractErrors,
    },
    {
      name: 'a shape written in the test',
      code: inTest(`await mockApi<{message: string}>(page, url, {message: 'Example'});`),
      errors: contractErrors,
    },
    {
      name: 'a type imported from test data',
      code: `import type {HomePace} from '../data/home.data';\n${inTest(`await mockApi<HomePace>(page, url, pace);`)}`,
      errors: contractErrors,
    },
    {
      name: 'a local alias of a local shape',
      code: `${CONTRACT_IMPORT}\ntype Body = Account | {extra: true};\n${inTest(`await mockApi<Body>(page, url, body);`)}`,
      errors: contractErrors,
    },
    {
      name: 'a mock without a response type',
      code: inTest(`await mockApi(page, '**/accounts/me', account);`),
      errors: typedErrors,
    },
    {
      name: 'a route answer without a response type',
      code: inTest(
        `await bankSync(page, url, (route) => fulfillJson(route, {status: 'SUCCEEDED'}));`,
      ),
      errors: typedErrors,
    },
    {
      name: 'a JSON body sent with fulfill',
      filename: SPEC,
      code: inTest(
        `await holdRequests(page, url, {then: (route) => route.fulfill({status: 500, json: {message: 'Example'}})});`,
      ),
      errors: fulfillErrors,
    },
    {
      name: 'a fetched reply changed with fulfill',
      filename: 'test/utils/bank-refresh.ts',
      code: `export const watch = (page) => routeBankConnectionsApi(page, async (route) => { const response = await route.fetch(); await route.fulfill({response, json: []}); });`,
      errors: fulfillErrors,
    },
    {
      name: 'a JSON string sent with fulfill',
      filename: SPEC,
      code: inTest(
        `await outsideService(page, url, (route) => route.fulfill({status: 404, contentType: 'application/json', body: '{}'}));`,
      ),
      errors: fulfillErrors,
    },
  ],
});

const helperErrors = [{messageId: 'helper'}];

ruleTester.run('mock-helper', playwright.rules['mock-helper'], {
  valid: [
    {
      name: 'a spec that mocks through a named helper',
      filename: SPEC,
      code: inTest(`await errorReply(page, '**/tags', {status: 500});`),
    },
    {
      name: 'a helper that routes requests',
      filename: HELPER,
      code: `export const errorReply = (page, url) => page.route(url, (route) => route.fulfill({status: 500}));`,
    },
    {
      name: 'a spec that removes a route',
      filename: SPEC,
      code: inTest(`await page.unroute('**/tags');`),
    },
  ],
  invalid: [
    {
      name: 'a page route in a spec',
      filename: SPEC,
      code: inTest(`await page.route('**/tags', (route) => route.fulfill({status: 500}));`),
      errors: helperErrors,
    },
    {
      name: 'a browser context route in a spec',
      filename: SPEC,
      code: inTest(`await context.route('**/auth/logout', (route) => route.abort());`),
      errors: helperErrors,
    },
    {
      name: 'a web socket or recorded route in a spec',
      filename: SPEC,
      code: inTest(
        `await page.routeWebSocket('wss://example.com', () => {}); await page.routeFromHAR('example.har');`,
      ),
      errors: [...helperErrors, ...helperErrors],
    },
  ],
});

const seeded = [{emails: ['verified@test.com']}];
const seededErrors = [{messageId: 'seeded'}];

ruleTester.run('seeded-account', playwright.rules['seeded-account'], {
  valid: [
    {
      name: 'a made-up address',
      code: inTest(`await loginForm(page).logIn('nobody@test.com', 'example');`),
      options: seeded,
    },
  ],
  invalid: [
    {
      name: 'signing in as a seeded account',
      code: inTest(`await loginForm(page).logIn('verified@test.com', 'verified');`),
      options: seeded,
      errors: seededErrors,
    },
    {
      name: "a seeded account's address in any case or a template",
      code: inTest('const email = `Verified@Test.com`;'),
      options: seeded,
      errors: seededErrors,
    },
  ],
});

const checks = (count: number) =>
  inTest(`await page.goto('/');${'\nawait expect(page).toHaveURL("/");'.repeat(count)}`);
const cap = [{max: 20}];

ruleTester.run('max-checks', playwright.rules['max-checks'], {
  valid: [
    {name: 'a test with 20 checks', code: checks(20), options: cap},
    {name: 'two tests with 20 checks each', code: `${checks(20)} ${checks(20)}`, options: cap},
    {
      name: 'a helper declared outside the tests, with 21 checks',
      code: `async function opens() {${'\nawait expect(page).toHaveURL("/");'.repeat(21)}\n} ${checks(20)}`,
      options: cap,
    },
  ],
  invalid: [
    {
      name: 'a test with 25 checks, reported once at its 21st',
      code: checks(25),
      options: cap,
      errors: [{messageId: 'tooMany', line: 22}],
    },
    {
      name: 'checks in a step and in a callback count toward their test',
      code: inTest(
        `await test.step('opens', async () => {${'\nawait expect(page).toHaveURL("/");'.repeat(20)}\n}); const later = () => expect.soft(page).toHaveURL("/");`,
      ),
      options: cap,
      errors: [{messageId: 'tooMany', line: 22}],
    },
  ],
});

const restrictedImport = tsPlugin.rules['no-restricted-imports'] as unknown as Parameters<
  typeof ruleTester.run
>[1];

ruleTester.run('seed imports', restrictedImport, {
  valid: [
    {
      name: 'the fixtures',
      code: `import {test} from '../../fixtures';`,
      options: [SEED_IMPORTS],
    },
  ],
  invalid: [
    {
      name: "the web's copy of the seed constants",
      code: `import {VERIFIED_ACCOUNT_EMAIL} from '../../constants/seed.constants';`,
      options: [SEED_IMPORTS],
      errors: [{messageId: 'patternWithCustomMessage'}],
    },
    {
      name: "the API's seed constants",
      code: `import {HOME_ACCOUNT_EMAIL} from '../../../../api/scripts/seed-data/seed.constants';`,
      options: [SEED_IMPORTS],
      errors: [{messageId: 'patternWithCustomMessage'}],
    },
    {
      name: "the API's seed data",
      code: `import {seedHomeData} from '../../../../api/scripts/seed-data/seed-home-data';`,
      options: [SEED_IMPORTS],
      errors: [{messageId: 'patternWithCustomMessage'}],
    },
  ],
});
