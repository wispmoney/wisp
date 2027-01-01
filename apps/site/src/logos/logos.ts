import {fileName, isLogoRemoved} from '../banks/logo-files';
import removedLogos from '../banks/removed-logos.json';

const FILES = import.meta.glob<string>('./*/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const shopLogo = (shop: string) => FILES[`./shops/${fileName(shop)}.png`];

const BANKS = [
  'ING',
  'Deutsche Bank',
  'UniCredit',
  'Crédit Agricole',
  'KBC',
  'Nordea',
  'Santander',
  'Rabobank',
  'Raiffeisen',
  'bunq',
];

export const BANKS_WITH_LOGOS = BANKS.filter((name) => !isLogoRemoved(name, removedLogos)).map(
  (name) => ({name, logo: FILES[`./banks/${fileName(name)}.png`]!}),
);
