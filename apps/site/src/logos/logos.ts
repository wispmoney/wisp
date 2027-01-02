import {SYNC_LIST_SHOWN} from 'astro:env/server';

import {fileName} from '../banks/logo-files';
import removedLogos from '../banks/removed-logos.json';
import {homepageBanks} from './homepage-banks';

const FILES = import.meta.glob<string>('./*/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const shopLogo = (shop: string) => FILES[`./shops/${fileName(shop)}.png`];

export const BANKS_WITH_LOGOS = (SYNC_LIST_SHOWN ? homepageBanks(removedLogos) : []).map(
  (name) => ({name, logo: FILES[`./banks/${fileName(name)}.png`]!}),
);
