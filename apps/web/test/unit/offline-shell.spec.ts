// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

import {unlistedPublicFiles} from '../../config/offline-shell';

test('the offline build check names each public file that is neither cached nor left out', () => {
  const publicDir = mkdtempSync(path.join(tmpdir(), 'wisp-public-'));
  try {
    mkdirSync(path.join(publicDir, 'icons'));
    for (const name of ['icon-192.png', 'social-preview.png', 'icons/cached.svg', 'icons/new.svg'])
      writeFileSync(path.join(publicDir, name), '');

    expect(unlistedPublicFiles(publicDir, ['icon-192.png', 'icons/cached.svg'])).toEqual([
      'icons/new.svg',
    ]);
  } finally {
    rmSync(publicDir, {recursive: true});
  }
});
