import {expect, test} from '@playwright/test';
import fs, {existsSync, readFileSync, readdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {syncBuiltinESMExports} from 'node:module';
import type {AddressInfo} from 'node:net';

import {readInstitutions, refreshSyncList} from '../scripts/refresh-sync-list';
import {isLogoRemoved, logoFile} from '../src/banks/logo-files';

const PICTURE = 'data:image/png;base64,iVBORw0KGgo=';
const answer = [
  {name: 'Sample Bank', country: 'NL', logo: PICTURE},
  {name: 'Éxample Bank', country: 'NL', logo: PICTURE},
  {name: 'Example Bank', country: 'AT', logo: 'data:text/html,<p>no picture</p>'},
  {name: 'Example Bank', country: 'GB', logo: PICTURE},
  {name: 'Bank Without Logo', country: 'AT', logo: null},
];

type Saved = {logos: string | null; banks: Record<string, string[]>};

function saved(folder: string) {
  const {logos, banks} = JSON.parse(readFileSync(`${folder}/sync-list.json`, 'utf8')) as Saved;
  const files = logos
    ? readdirSync(`${folder}/logos/${logos}`, {recursive: true, encoding: 'utf8'})
    : [];
  const pictures = files
    .filter((file) => /\.\w+$/.test(file))
    .map((file) => [file, readFileSync(`${folder}/logos/${logos}/${file}`, 'base64')]);
  return {banks, logos: Object.fromEntries(pictures) as Record<string, string>};
}

const png = (picture: string) => `data:image/png;base64,${picture}`;

test('a refresh writes names and logos, leaves out UK banks, and a removed logo stays away', async ({}, info) => {
  const folder = info.outputPath('banks');
  await refreshSyncList({
    answer: [
      {name: 'Sample Bank', country: 'NL', logo: png('BBBB')},
      {name: 'Gone Bank', country: 'NL', logo: png('CCCC')},
    ],
    folder,
    removed: [],
  });

  const [sample, ...others] = answer;
  const left = await refreshSyncList({
    answer: [
      {...sample, logo: png('AAAA')},
      ...others,
      {name: 'Sample Austria', country: 'AT', logo: `${png('AAAA')}#copy`},
    ],
    folder,
    removed: ['sample bank'],
  });

  expect(saved(folder)).toEqual({
    banks: {
      AT: ['Bank Without Logo', 'Example Bank', 'Sample Austria'],
      NL: ['Éxample Bank', 'Sample Bank'],
    },
    logos: {'NL/example-bank.png': 'iVBORw0KGgo='},
  });
  expect(left).toEqual(['AT Example Bank']);
  expect(readdirSync(folder).toSorted()).toEqual(['logos', 'sync-list.json']);
  expect(readdirSync(`${folder}/logos`)).toHaveLength(1);
});

test('a refresh stopped at any moment leaves the old list with the old logos, or the new with the new', async ({}, info) => {
  const bank = (name: string, picture: string) => ({name, country: 'NL', logo: png(picture)});
  const before = [bank('Sample Bank', 'AAAA'), bank('Gone Bank', 'BBBB')];
  const after = [bank('Sample Bank', 'CCCC'), bank('New Bank', 'DDDD')];
  const refresh = (folder: string, list: typeof before) =>
    refreshSyncList({answer: list, folder, removed: []});
  const whole = async (name: string, list: typeof before) => {
    await refresh(info.outputPath(name), list);
    return saved(info.outputPath(name));
  };
  const [old, next] = [await whole('old', before), await whole('next', after)];

  const calls = ['mkdirSync', 'writeFileSync', 'renameSync', 'rmSync'] as const;
  const real = Object.fromEntries(calls.map((call) => [call, fs[call]]));
  const seen = new Set<string>();
  let stops = 0;
  for (let isDone = false; !isDone; stops++) {
    const folder = info.outputPath(`stop-${stops}`);
    await refresh(folder, before);
    let left = stops;
    for (const call of calls)
      Object.assign(fs, {
        [call]: (...given: unknown[]) => {
          if (left-- === 0) throw new Error('stopped');
          return (real[call] as (...given: unknown[]) => unknown)(...given);
        },
      });
    syncBuiltinESMExports();
    try {
      await refresh(folder, after);
      isDone = true;
    } catch (error) {
      expect((error as Error).message).toBe('stopped');
    } finally {
      Object.assign(fs, real);
      syncBuiltinESMExports();
    }
    const state = saved(folder);
    expect([old, next], `stopped at step ${stops}`).toContainEqual(state);
    seen.add(JSON.stringify(state));
    await refresh(folder, after);
    expect(saved(folder)).toEqual(next);
    expect(readdirSync(`${folder}/logos`)).toHaveLength(1);
  }
  expect(stops).toBeGreaterThan(5);
  expect(seen.size).toBe(2);
});

test('every page of the provider is read, and a list that misses banks is refused', async () => {
  const banks = Array.from({length: 5}, (_, index) => ({name: `Bank ${index}`, country: 'NL'}));
  const asked: URLSearchParams[] = [];
  let total = banks.length;
  let isStuck = false;
  let lastOf = (_page: number) => 3;
  const server = createServer((request, response) => {
    const {searchParams} = new URL(request.url!, 'http://127.0.0.1');
    if (request.headers.authorization !== 'Bearer sample-token') {
      response.writeHead(401).end();
      return;
    }
    asked.push(searchParams);
    const page = isStuck ? 1 : Number(searchParams.get('page[number]'));
    const start = (page - 1) * 2;
    const meta = {current_page: page, last_page: lastOf(page), total};
    response.end(JSON.stringify({data: banks.slice(start, start + 2), meta}));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/institutions`;
  try {
    expect(await readInstitutions(address, 'sample-token')).toEqual(banks);
    expect(asked.map((one) => one.get('page[number]'))).toEqual(['1', '2', '3']);
    expect(asked.every((one) => one.get('filter[domain]') === 'bank')).toBe(true);
    await expect(readInstitutions(address, 'wrong')).rejects.toThrow(/answered 401/);
    total = 6;
    await expect(readInstitutions(address, 'sample-token')).rejects.toThrow(/6 banks.*held 5/);
    lastOf = (page) => (page === 1 ? 2 : 1);
    await expect(readInstitutions(address, 'sample-token')).rejects.toThrow(/6 banks.*held 4/);
    isStuck = true;
    await expect(readInstitutions(address, 'sample-token')).rejects.toThrow(
      /page 2 and got page 1/,
    );
  } finally {
    server.close();
  }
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
  expect(saved(folder)).toEqual({
    banks: {NL: ['Broken Bank', 'Sample Bank']},
    logos: {'NL/sample-bank.png': 'iVBORw0KGgo='},
  });
});

test('a removed name the provider does not have stops the refresh before it changes anything', async ({}, info) => {
  const folder = info.outputPath('banks');
  await expect(refreshSyncList({answer, folder, removed: ['Former Name']})).rejects.toThrow(
    /No bank in the answer is called Former Name/,
  );
  expect(existsSync(folder)).toBe(false);
});

test('a list without any logo says so, and the logos of the list before it go', async ({}, info) => {
  const folder = info.outputPath('banks');
  const bank = {name: 'Sample Bank', country: 'NL'};
  await refreshSyncList({answer: [bank], folder, removed: []});
  const without = {banks: {NL: ['Sample Bank']}, logos: null};
  const list = () => JSON.parse(readFileSync(`${folder}/sync-list.json`, 'utf8')) as Saved;
  expect(list()).toEqual(without);

  await refreshSyncList({answer: [{...bank, logo: PICTURE}], folder, removed: []});
  expect(Object.keys(saved(folder).logos)).toEqual(['NL/sample-bank.png']);
  await refreshSyncList({answer: [bank], folder, removed: []});
  expect(list()).toEqual(without);
  expect(readdirSync(`${folder}/logos`)).toEqual([]);
});

test('a refresh stops before it changes anything when a removed bank has no readable logo, and names the bank', async ({}, info) => {
  const folder = info.outputPath('banks');
  const copy = {name: 'Copy', country: 'NL', logo: PICTURE};
  for (const logo of ['data:text/html,none', 'data:image/png,', null, undefined])
    await expect(
      refreshSyncList({
        answer: [{name: 'Gone Bank', country: 'AT', logo}, copy],
        folder,
        removed: ['Gone Bank'],
      }),
      String(logo),
    ).rejects.toThrow(/Couldn't read the logo of AT Gone Bank/);
  expect(existsSync(folder)).toBe(false);
});
