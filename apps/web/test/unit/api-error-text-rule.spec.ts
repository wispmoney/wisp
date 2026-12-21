import tsParser from '@typescript-eslint/parser';
import {RuleTester} from 'eslint';
import {describe, test} from 'vitest';

import apiErrorText from '../../eslint-rules/api-error-text.js';

RuleTester.describe = (name: string, body: () => void) => describe(name, body);
RuleTester.it = (name: string, body: () => void) => test(name, body);
RuleTester.itOnly = (name: string, body: () => void) => test.only(name, body);

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    parserOptions: {ecmaFeatures: {jsx: true}},
  },
});

const errors = [{messageId: 'copied'}];

ruleTester.run('api-error-text/from-contracts', apiErrorText.rules['from-contracts'], {
  valid: [
    {name: 'a general fallback', code: `const a = "Couldn't save the balance. Try again.";`},
    {name: 'an error code', code: `const a = errorCode(error, ['tag_name_taken']);`},
    {name: 'words an error text is built from', code: `const a = "your bank's";`},
    {
      name: 'a text the config allows',
      code: `const a = 'Try again in a moment.';`,
      options: [{reasons: {'any failure says it': ['Try again in a moment.']}}],
    },
    {
      name: 'a longer sentence that starts like an error text',
      code: `const a = "Couldn't find this account's logo.";`,
    },
  ],
  invalid: [
    {name: 'a message', code: `const a = 'You already have a tag with this name.';`, errors},
    {name: 'a title', code: `const a = <Panel title="Couldn't find this transaction" />;`, errors},
    {
      name: 'a description',
      code: `const a = 'There are no transactions with this merchant, or its name changed.';`,
      errors,
    },
    {
      name: 'a title and description joined',
      code: `const a = "Couldn't find that device. It may already be logged out.";`,
      errors,
    },
    {
      name: 'a message in JSX text over two lines',
      code: `const a = <p>\n  The email or password\n  is wrong.\n</p>;`,
      errors,
    },
    {
      name: 'one of two wordings',
      code: 'const a = `This code is wrong or has expired. Check it, or ask for a new one.`;',
      errors,
    },
  ],
});
