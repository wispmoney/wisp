import {OFFERED_BANKS} from '@wisp/contracts';
import {SYNC_LIST_SHOWN} from 'astro:env/server';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';

import {isLeftOut} from './bank-names';
import {COUNTRY_CODES, byCountryName, finderCountry} from './countries';
import {finderBanks} from './finder-banks';
import {isLogoRemoved, logoFile} from './logo-files';
import removedLogos from './removed-logos.json';
import savedList from './sync-list.json';

const syncList: {logos: string | null; banks: Record<string, string[]>} = savedList;
const FOLDER = syncList.logos && path.resolve('src/banks/logos', syncList.logos);
const files = FOLDER ? readdirSync(FOLDER, {recursive: true, encoding: 'utf8'}) : [];
const LOGOS = new Map(files.map((file) => [file.replace(/\.\w+$/, ''), file]));

function logoOf(country: string, name: string) {
  const file = LOGOS.get(logoFile(country, name));
  return file && `/guides/logos/${file}`;
}

const nameInFolder = (address: string) => address.replace('/guides/logos/', '');
export const readLogo = (file: string) => readFileSync(`${FOLDER}/${file}`);
const pictureOf = (address: string) =>
  createHash('sha256')
    .update(readLogo(nameInFolder(address)))
    .digest('hex');

export const FINDER_BANKS = finderBanks({
  known: OFFERED_BANKS,
  syncList: SYNC_LIST_SHOWN ? syncList.banks : {},
  logoOf,
  pictureOf,
  isLogoRemoved: (name) => isLogoRemoved(name, removedLogos),
});

const withBanks = new Set(
  SYNC_LIST_SHOWN
    ? Object.keys(syncList.banks)
    : FINDER_BANKS.flatMap(({country}) => country ?? []),
);
export const FINDER_COUNTRIES = [...new Set([...COUNTRY_CODES, ...withBanks])]
  .toSorted(byCountryName)
  .map((code) => finderCountry(code, withBanks.has(code) && !isLeftOut(code)));

const EXAMPLES = ['ing-nl', 'deutsche-bank', 'nordea-se', 'revolut'];
export const FINDER_EXAMPLES = EXAMPLES.flatMap(
  (id) => FINDER_BANKS.find(({guide}) => guide === id) ?? [],
);

export const logoOfTested = (id: string) => FINDER_BANKS.find(({guide}) => guide === id)?.logo;

export const SHOWN_LOGOS = [...new Set(FINDER_BANKS.flatMap(({logo}) => logo ?? []))].map(
  nameInFolder,
);
