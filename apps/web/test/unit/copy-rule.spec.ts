import tsParser from '@typescript-eslint/parser';
import {RuleTester} from 'eslint';
import {describe, test} from 'vitest';

import copy from '../../eslint-rules/copy.js';

RuleTester.describe = (name: string, body: () => void) => describe(name, body);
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
    {name: 'a cancelled bill', code: `const a = 'Example Gym is marked as cancelled.';`},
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
    {
      name: 'Wisp as the app itself',
      code: `const a = <h1>Log in to Wisp</h1>; const b = "Can't reach Wisp"; const c = 'Wisp is busy right now';`,
    },
    {
      name: 'Wisp as the one that failed on a page that may name it',
      code: `const a = <p>Wisp can&apos;t promise it.</p>;`,
      options: [{namesWisp: true}],
    },
    {
      name: 'an MCP server and its address',
      code: `const a = 'Add Wisp as an MCP server'; const b = <Code label='Server URL' />; const c = <p>If it lists MCP
        servers, add Wisp.</p>;`,
    },
    {
      name: 'the server on a page that says where data is kept',
      code: `const a = <p>Backups are kept outside the server.</p>;`,
      options: [{namesServer: true}],
    },
    {
      name: 'a log line',
      code: 'this.logger.warn(`Bank synchronization${run ? ` run ${run.id}` : ""} failed`);',
    },
    {
      name: 'the log line of a lock release',
      code: `releaseLockSafely(lock, this.logger, 'Synchronization lock release failed');`,
    },
    {name: 'a regular expression source', code: 'const a = new RegExp(`^[a-z’]+${tail}`);'},
    {name: 'a raw regular expression part', code: 'const a = String.raw`\\d+[’]`;'},
    {
      name: 'through with another meaning',
      code: `const a = <p>Connected through Enable Banking, through {provider}. It went through 2 checks and may stop partway through.</p>; const b = \`through \${bankName}\`;`,
    },
    {
      name: 'through before a name that only holds the letters of a date',
      code: 'const a = `through ${updates}, through ${candidateCount}, through ${UPDATED_COUNT} and through ${updatedProvider}`; const b = `through ${nameOf(bank, today)}`;',
    },
    {
      name: 'through before a number format',
      code: "const a = `through ${format(amount, '0.00')}`;",
    },
    {
      name: 'a last day',
      code: 'const a = `So far, to ${dayLabel(today)}`; const b = "Up to and including 26 December";',
    },
    {
      name: 'an SQL query',
      code: 'rawQuery(manager, `SELECT 1 -- may pick another rate`); runner.query(`SELECT 1 -- pick`);',
    },
  ],
  invalid: [
    ...[
      `const a = 'Income through 18 June.';`,
      `const a = 'Counted through December';`,
      `const a = 'Counted through the 17th';`,
      `const a = 'Everything through today';`,
      'const a = `So far, through ${dayLabel(today)}`;',
      "const a = `So far, through ${format(parseISO(day), 'd MMM yyyy')}`;",
      'const a = `So far, through ${format(period.lastDay)}`;',
      `const a = <p>Counted through {lastDay}</p>;`,
      'const a = `Counted through ${LAST_DAY}`;',
      'const a = `Counted through ${TODAY}`;',
      "const a = `So far, through ${format(parseISO(to), 'd MMM yyyy')}`;",
    ].map((code) => ({
      name: `through before a date: ${code}`,
      code,
      errors: [{messageId: 'through'}],
    })),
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
      name: 'a server in a failure',
      code: `const a = 'The server had an error.'; const b = <p>Servers are busy.</p>; const c = <p>Copy the server URL.</p>;`,
      errors: [{messageId: 'server'}, {messageId: 'server'}, {messageId: 'server'}],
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
      name: 'cancelled subscription',
      code: `const a = <h2>Cancelled subscriptions</h2>;`,
      errors: [{messageId: 'term'}],
    },
    {
      name: 'unable to',
      code: `const a = 'Unable to load the list of banks.';`,
      errors: [{messageId: 'unable'}],
    },
    ...["couldn't", "can't", "didn't", "doesn't", "hasn't", "isn't", "won't"].map((failure) => ({
      name: `Wisp ${failure}`,
      code: `const a = "Wisp ${failure} read this file.";`,
      errors: [{messageId: 'wispFailed'}],
    })),
    {
      name: 'Wisp as the one that failed across a line break in JSX text',
      code: '<p>If a file is new, Wisp\n  can&apos;t read it.</p>;',
      errors: [{messageId: 'wispFailed'}],
    },
    {
      name: 'another wording problem on a page that may name Wisp',
      code: `const a = <p>Wisp can&apos;t reach it. Please try again.</p>;`,
      options: [{namesWisp: true}],
      errors: [{messageId: 'please'}],
    },
    {
      name: 'text built for a call that is not a log line, a pattern or a query',
      code: 'fail(`Bank synchronization failed for ${name}`); this.logger.warn(show("Pick one"));',
      errors: [{messageId: 'term'}, {messageId: 'term'}],
    },
    {
      name: 'text handed over beside a logger',
      code: `sendEmail(this.logger, "Wisp couldn't sync this bank.");`,
      errors: [{messageId: 'wispFailed'}],
    },
  ],
});
