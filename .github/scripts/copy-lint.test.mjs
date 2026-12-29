import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

import copy, {checkFiles} from './copy-lint.mjs';

const script = new URL('./copy-lint.mjs', import.meta.url).pathname;
const webRequire = createRequire(new URL('../../apps/web/package.json', import.meta.url));

function file(content) {
  const dir = mkdtempSync(path.join(tmpdir(), 'copy-lint-'));
  const target = path.join(dir, 'template.hbs');
  writeFileSync(target, content);
  return target;
}

test('a template in the agreed wording has no problems', () => {
  assert.deepEqual(checkFiles([file("<p>You now log in with {{email}}. Can't sync? Try again.</p>")]), []);
});

test('a template names each problem with its file', () => {
  const target = file('<p>Please try again… You now sign in. Don’t wait...</p>');
  assert.deepEqual(checkFiles([target]), [
    `${target}: Use straight quotes and apostrophes in UI text.`,
    `${target}: Use "…" (one character) instead of "...".`,
    `${target}: Say it without "Please": "Try again.", "Enter your password." (docs/wording.md).`,
    `${target}: "sign in": the UI calls this "log in or log out" (docs/wording.md).`,
  ]);
});

test('a rejected wording names the one to use', () => {
  const found = (text) => checkFiles([file(`<p>${text}</p>`)]).map((problem) => problem.replace(/^.*?: /, ''));
  assert.deepEqual(found('Please enter your password.'), [
    'Say it without "Please": "Try again.", "Enter your password." (docs/wording.md).',
  ]);
  for (const [rejected, agreed] of [
    ['Try again later', 'Try again in a moment'],
    ['overdue', 'late'],
    ['AI limit', 'AI allowance'],
    ['internal movements', 'own transfers and exchanges'],
    ['automatic sync', 'bank sync'],
    ['rate-limited', 'The bank limits syncing'],
    ['unlinked from', 'kept apart from'],
    ['automatic updates', 'bank sync'],
    ['verification link', 'confirmation link'],
    ['AI provider', 'AI service'],
    ['money movement', 'own transfers and exchanges'],
  ]) {
    const problem = `"${rejected}": the UI calls this "${agreed}" (docs/wording.md).`;
    assert.deepEqual(found(`${rejected}.`), [problem]);
    assert.deepEqual(found(`${rejected.replaceAll(' ', '\n    ')}.`), [problem]);
  }
});

test('a template may name Wisp as the app, but not as the one that failed', () => {
  assert.deepEqual(checkFiles([file('<h1>Your Wisp password was changed</h1>')]), []);
  const target = file("<h1>Wisp can't sync {{bankName}}</h1>");
  assert.deepEqual(checkFiles([target]), [
    `${target}: "Wisp can't": leave Wisp out and start with what failed, such as "Couldn't …" or "Can't …" (docs/wording.md).`,
  ]);
  assert.equal(checkFiles([file('Wisp can&#39;t sync'), file('Wisp can&apos;t sync')]).length, 2);
});

test('a template says up to a last day, and may use through with another meaning', () => {
  const other = file('Through {{bankName}} and through {{updatedProvider}}, up to and including {{lastDay}}');
  assert.deepEqual(checkFiles([other]), []);
  for (const expression of ['lastDay', 'LAST_DAY', 'format_date paidUntil']) {
    const target = file(`<p>Your payments through {{${expression}}}</p>`);
    assert.deepEqual(checkFiles([target]), [
      `${target}: Before a date, a label says "to 26 Dec" and a sentence "up to and including 26 December", not "through" (docs/wording.md).`,
    ]);
  }
});

test('run on files, it fails with a problem and passes without one', () => {
  const bad = spawnSync(process.execPath, [script, file('Don’t wait')], {encoding: 'utf8'});
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /straight quotes/);
  assert.equal(spawnSync(process.execPath, [script, file("Don't wait")]).status, 0);
});

test('in a contracts source, an error wording breaks the rule', () => {
  const {Linter} = webRequire('eslint');
  const problems = new Linter().verify(
    [
      "export type AuthErrorCode = 'sign_up_paused' | 'invalid_password';",
      'export const AUTH_ERROR_MESSAGES: Record<AuthErrorCode, string> = {',
      "  sign_up_paused: 'Sign-ups are paused for today. Try again tomorrow.',",
      "  invalid_password: 'That password is wrong. Please try again.',",
      '};',
    ].join('\n'),
    {
      files: ['**/*.ts'],
      languageOptions: {parser: webRequire('@typescript-eslint/parser')},
      plugins: {copy},
      rules: {'copy/text': 'error'},
    },
    'packages/contracts/src/auth.ts',
  );
  assert.deepEqual(
    problems.map(({line, message}) => ({line, message})),
    [{line: 4, message: 'Say it without "Please": "Try again.", "Enter your password." (docs/wording.md).'}],
  );
});
