// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {test} from '@playwright/test';
import tsParser from '@typescript-eslint/parser';
import {RuleTester} from 'eslint';

import playwright from '../../eslint-rules/playwright.js';

RuleTester.describe = (name: string, body: () => void) => test.describe(name, body);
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
      name: 'a retrying count of elements that are also toasts',
      code: inTest(`await expect(page.getByText('Example').and(${toasts})).toHaveCount(0);`),
      errors: countErrors,
    },
  ],
});
