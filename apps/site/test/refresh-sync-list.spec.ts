import {expect, test} from '@playwright/test';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';

import {refreshSyncList} from '../scripts/refresh-sync-list';
import {isLogoRemoved, logoFile} from '../src/banks/logo-files';

const PICTURE = 'data:image/png;base64,iVBORw0KGgo=';
const answer = [
  {name: 'Sample Bank', country: 'NL', logo: PICTURE},
  {name: 'Éxample Bank', country: 'NL', logo: PICTURE},
  {name: 'Example Bank', country: 'AT', logo: 'data:text/html,<p>no picture</p>'},
  {name: 'Example Bank', country: 'GB', logo: PICTURE},
  {name: 'Bank Without Logo', country: 'AT', logo: null},
];

test('a refresh writes names and logos, leaves out UK banks, and a removed logo stays away', async ({}, info) => {
  const folder = info.outputPath('banks');
  mkdirSync(`${folder}/logos/NL`, {recursive: true});
  writeFileSync(`${folder}/logos/NL/sample-bank.png`, 'an earlier logo');
  writeFileSync(`${folder}/logos/NL/gone-bank.png`, 'a bank that left the list');

  const left = await refreshSyncList({answer, folder, removed: ['sample bank']});

  expect(JSON.parse(readFileSync(`${folder}/sync-list.json`, 'utf8'))).toEqual({
    AT: ['Bank Without Logo', 'Example Bank'],
    NL: ['Éxample Bank', 'Sample Bank'],
  });
  expect(existsSync(`${folder}/logos/NL/example-bank.png`)).toBe(true);
  expect(existsSync(`${folder}/logos/NL/sample-bank.png`)).toBe(false);
  expect(existsSync(`${folder}/logos/NL/gone-bank.png`)).toBe(false);
  expect(existsSync(`${folder}/logos/GB`)).toBe(false);
  expect(left).toEqual(['AT Example Bank']);
});

test('an answer of another shape changes nothing', async ({}, info) => {
  const folder = info.outputPath('banks');
  await expect(refreshSyncList({answer: {items: answer}, folder, removed: []})).rejects.toThrow(
    /not a list of banks/,
  );
  expect(existsSync(folder)).toBe(false);
});

test('a removed logo is not shown either, however its name is written', () => {
  expect(isLogoRemoved('Éxample  Bank', ['example bank'])).toBe(true);
  expect(isLogoRemoved('Example Bank North', ['example bank'])).toBe(false);
  expect(logoFile('NL', 'Éxample & Co. (Bank)')).toBe('NL/example-co-bank');
});
