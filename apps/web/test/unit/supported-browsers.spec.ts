// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';
import {readFileSync} from 'node:fs';
import path from 'node:path';

import {SUPPORTED_BROWSERS} from '../../src/features/support/constants';

const packageJson = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, '../../package.json'), 'utf8'),
) as {browserslist: string[]};

/** The minimum version a `browserslist` entry of package.json sets, such as 16.4 for `safari >= 16.4`. */
function oldest(browser: string) {
  const query = packageJson.browserslist.find((entry) => entry.startsWith(`${browser} >= `));
  if (!query) throw new Error(`package.json's browserslist sets no minimum for ${browser}`);
  return Number(query.split(' >= ')[1]);
}

test('the supported browsers Help and Terms state are the minimums of the browserslist in package.json', () => {
  expect(oldest('edge')).toBe(oldest('chrome'));
  expect(oldest('and_chr')).toBe(oldest('chrome'));
  expect(oldest('and_ff')).toBe(oldest('firefox'));
  expect(oldest('ios_saf')).toBe(oldest('safari'));
  expect(SUPPORTED_BROWSERS).toBe(
    `Chrome and Edge ${oldest('chrome')} or later, Firefox ${oldest('firefox')} or later, ` +
      `Safari ${oldest('safari')} or later, and Samsung Internet ${oldest('samsung')} or later`,
  );
});

test('the old-browser message names the same supported browsers', () => {
  const script = readFileSync(
    path.resolve(import.meta.dirname, '../../public/browser-check.js'),
    'utf8',
  );
  expect(script).toContain(`Wisp works in ${SUPPORTED_BROWSERS}.`);
});
