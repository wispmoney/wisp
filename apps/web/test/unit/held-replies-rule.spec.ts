// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {test} from '@playwright/test';
import tsParser from '@typescript-eslint/parser';
import {RuleTester} from 'eslint';

import heldReplies from '../../eslint-rules/held-replies.js';

// Each RuleTester case becomes its own Playwright test.
RuleTester.describe = (name: string, body: () => void) => test.describe(name, body);
RuleTester.it = (name: string, body: () => void) => test(name, body);
RuleTester.itOnly = (name: string, body: () => void) => test.only(name, body);

const ruleTester = new RuleTester({languageOptions: {parser: tsParser}});

const held = 'let answer; const held = new Promise((resolve) => (answer = resolve));';
const inTest = (body: string) => `test('saves', async () => { ${body} });`;
const errors = [{messageId: 'finally'}];

ruleTester.run('held-replies/release-in-finally', heldReplies.rules['release-in-finally'], {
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
      name: 'a signal sent from a route handler',
      code: inTest(`${held} await page.route('**/me', () => { answer(); });`),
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
      name: 'a catch without a finally',
      code: inTest(`${held} try { await pending(); answer(); } catch {}`),
      errors,
    },
  ],
});
