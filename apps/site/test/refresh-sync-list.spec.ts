import {expect, test} from '@playwright/test';
import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';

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

  const removedLogo = 'data:image/png;base64,AAAA';
  const [sample, ...others] = answer;
  const left = await refreshSyncList({
    answer: [
      {...sample, logo: removedLogo},
      ...others,
      {name: 'Sample Austria', country: 'AT', logo: `${removedLogo}#copy`},
    ],
    folder,
    removed: ['sample bank'],
  });

  expect(JSON.parse(readFileSync(`${folder}/sync-list.json`, 'utf8'))).toEqual({
    AT: ['Bank Without Logo', 'Example Bank', 'Sample Austria'],
    NL: ['Éxample Bank', 'Sample Bank'],
  });
  expect(existsSync(`${folder}/logos/NL/example-bank.png`)).toBe(true);
  expect(existsSync(`${folder}/logos/NL/sample-bank.png`)).toBe(false);
  expect(existsSync(`${folder}/logos/AT/sample-austria.png`)).toBe(false);
  expect(existsSync(`${folder}/logos/NL/gone-bank.png`)).toBe(false);
  expect(existsSync(`${folder}/logos/GB`)).toBe(false);
  expect(left).toEqual(['AT Example Bank']);
  expect(readdirSync(folder).toSorted()).toEqual(['logos', 'sync-list.json']);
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

test('a logo whose download breaks off is reported, and the rest is saved', async ({}, info) => {
  const folder = info.outputPath('banks');
  const server = createServer((_, response) => {
    response.writeHead(200, {'content-type': 'image/png', 'content-length': '500'});
    response.write('half');
    setTimeout(() => response.destroy(), 50);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const broken = `http://127.0.0.1:${(server.address() as AddressInfo).port}/logo.png`;

  const left = await refreshSyncList({
    answer: [
      {name: 'Broken Bank', country: 'NL', logo: broken},
      {name: 'Sample Bank', country: 'NL', logo: PICTURE},
    ],
    folder,
    removed: [],
  });
  server.close();

  expect(left).toEqual(['NL Broken Bank']);
  expect(existsSync(`${folder}/logos/NL/sample-bank.png`)).toBe(true);
  expect(JSON.parse(readFileSync(`${folder}/sync-list.json`, 'utf8'))).toEqual({
    NL: ['Broken Bank', 'Sample Bank'],
  });
});

test('a removed name the provider does not have stops the refresh before it changes anything', async ({}, info) => {
  const folder = info.outputPath('banks');
  await expect(refreshSyncList({answer, folder, removed: ['Former Name']})).rejects.toThrow(
    /No bank in the answer is called Former Name/,
  );
  expect(existsSync(folder)).toBe(false);
});
