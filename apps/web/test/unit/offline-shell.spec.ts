import {expect, test} from '@playwright/test';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

import {namesNeedingEncoding, unlistedPublicFiles} from '../../config/offline-shell';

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

test('the offline build check names each cached file whose URL path the browser or server would change', () => {
  expect(
    namesNeedingEncoding([
      'icon-192.png',
      'help/quick guide.svg',
      'assets/index-a1B2.js',
      'café.svg',
      'help%20guide.svg',
    ]),
  ).toEqual(['help/quick guide.svg', 'café.svg', 'help%20guide.svg']);
});
