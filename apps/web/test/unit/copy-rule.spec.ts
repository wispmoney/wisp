// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {test} from '@playwright/test';
import tsParser from '@typescript-eslint/parser';
import {RuleTester} from 'eslint';

import copy from '../../eslint-rules/copy.js';

// Each RuleTester case becomes its own Playwright test.
RuleTester.describe = (name: string, body: () => void) => test.describe(name, body);
RuleTester.it = (name: string, body: () => void) => test(name, body);
RuleTester.itOnly = (name: string, body: () => void) => test.only(name, body);

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    parserOptions: {ecmaFeatures: {jsx: true}},
  },
});

ruleTester.run('copy/text', copy.rules.text, {
  valid: [
    {name: 'straight quotes and one-character ellipsis', code: `const a = "Can't save. Saving…";`},
    {
      name: 'retry copy without please',
      code: `const a = 'Couldn\\'t save the currency. Try again.';`,
    },
    {name: 'the agreed names', code: `const a = <p>Log in to sync, then reconnect the bank.</p>;`},
    {name: 'an id attribute', code: `const a = <section id='sign-in-heading' />;`},
    {name: 'a test id', code: `const a = <button data-testid='sign-out-button' />;`},
    {name: 'a developer error', code: `throw new Error('useAddData needs the signed-in shell');`},
    {name: 'a query list parameter', code: `const a = 'connection.status IN (:...statuses)';`},
    {name: 'the umbrella term', code: `const a = <section aria-label='Internal movement' />;`},
    {name: 'a comment', code: `// Synchronization runs at night.\nconst a = 1;`},
    {
      name: 'a failure that names what failed',
      code: `const a = "Couldn't load the list of banks.";`,
    },
  ],
  invalid: [
    {
      name: 'a curly apostrophe',
      code: `const a = 'Don’t show again';`,
      errors: [{messageId: 'curly'}],
    },
    {
      name: 'curly quotes in JSX text',
      code: `const a = <p>No bank called “{q}”</p>;`,
      errors: [{messageId: 'curly'}, {messageId: 'curly'}],
    },
    {
      name: 'three dots',
      code: `const a = <input placeholder='Search...' />;`,
      errors: [{messageId: 'ellipsis'}],
    },
    {
      name: 'please try again',
      code: 'const a = `Could not save ${x}. Please try again.`;',
      errors: [{messageId: 'please'}],
    },
    {
      name: 'synchronization',
      code: `const a = 'Bank synchronization failed.';`,
      errors: [{messageId: 'term'}],
    },
    {
      name: 're-authorize',
      code: `const a = 'Last day to re-authorize a bank';`,
      errors: [{messageId: 'term'}],
    },
    {
      name: 'sign in in an aria label',
      code: `const a = <p aria-label='Devices signed in' />;`,
      errors: [{messageId: 'term'}],
    },
    {
      name: 'three dots after a colon',
      code: `const a = 'Status:...';`,
      errors: [{messageId: 'ellipsis'}],
    },
    {
      name: 'money movement',
      code: `const a = <section aria-label='Money movement' />;`,
      errors: [{messageId: 'term'}],
    },
    {
      name: 'currency for totals',
      code: `const a = <h2>Currency for totals</h2>;`,
      errors: [{messageId: 'term'}],
    },
    {
      name: 'rate limit exceeded',
      code: `const a = 'Rate limit exceeded';`,
      errors: [{messageId: 'term'}],
    },
    {
      name: 'base currency',
      code: `const a = 'Totals are in the base currency.';`,
      errors: [{messageId: 'term'}],
    },
    {
      name: 'unable to',
      code: `const a = 'Unable to load the list of banks.';`,
      errors: [{messageId: 'unable'}],
    },
  ],
});
