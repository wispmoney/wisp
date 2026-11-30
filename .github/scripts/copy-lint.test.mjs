import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

import {checkFiles} from './copy-lint.mjs';

const script = new URL('./copy-lint.mjs', import.meta.url).pathname;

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
    `${target}: Retry copy says "Try again", without "Please".`,
    `${target}: "sign in": the UI calls this "log in or log out" (frontend-conventions.md, Copy).`,
  ]);
});

test('run on files, it fails with a problem and passes without one', () => {
  const bad = spawnSync(process.execPath, [script, file('Don’t wait')], {encoding: 'utf8'});
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /straight quotes/);
  assert.equal(spawnSync(process.execPath, [script, file("Don't wait")]).status, 0);
});
