import assert from 'node:assert/strict';
import {test} from 'node:test';

import {checkEmailColours} from './check-email-colours.mjs';

const APP_CSS = `
@theme static {
  --color-ink-soft: #111111;
  --color-paper: #eeeeee;
  --color-on-action: var(--color-paper);
}
@layer base {
  @media (width >= 1000px) {
    :root { --color-paper: #dddddd; }
    .dark { --color-paper: #333333; }
  }
  .dark {
    --color-ink-soft: #cccccc;
    --color-paper: #222222;
  }
}`;
const emails = () => ({
  light: {inkSoft: '#111111', paper: '#eeeeee', onAction: '#eeeeee'},
  dark: {inkSoft: '#cccccc', paper: '#222222', onAction: '#222222'},
});

test("emails with the app's phone colours have no problems", () => {
  assert.deepEqual(checkEmailColours(APP_CSS, emails()), []);
});

test('a changed email colour is named with both values', () => {
  const colours = emails();
  colours.dark.inkSoft = '#cccccd';
  assert.deepEqual(checkEmailColours(APP_CSS, colours), [
    'dark inkSoft is #cccccd in emails and #cccccc in the app (--color-ink-soft)',
  ]);
});

test('a changed app colour is named wherever emails use it', () => {
  assert.deepEqual(checkEmailColours(APP_CSS.replace('#eeeeee', '#efefef'), emails()), [
    'light paper is #eeeeee in emails and #efefef in the app (--color-paper)',
    'light onAction is #eeeeee in emails and #efefef in the app (--color-on-action)',
  ]);
});

test('an email colour the app no longer has is a problem', () => {
  assert.deepEqual(checkEmailColours(APP_CSS.replaceAll('ink-soft', 'ink-mild'), emails()), [
    'light inkSoft is #111111 in emails and missing in the app (--color-ink-soft)',
    'dark inkSoft is #cccccc in emails and missing in the app (--color-ink-soft)',
  ]);
});
