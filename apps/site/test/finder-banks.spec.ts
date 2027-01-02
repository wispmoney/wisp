import {expect, test} from '@playwright/test';

import {countriesWithSync, finderBanks} from '../src/banks/finder-banks';
import {isLogoRemoved} from '../src/banks/logo-files';
import {homepageBanks} from '../src/logos/homepage-banks';

const known = (id: string, name: string, country: string | null, more = {}) => ({
  id,
  name,
  country,
  status: 'verified' as const,
  ...more,
});

const BANKS = finderBanks({
  known: [
    known('example', 'Example (also Old Example)', 'NL', {memberNames: ['Old Example']}),
    known('group', 'Samplekasse', 'DE', {memberNames: ['Samplekasse', 'City Samplekasse']}),
    known('traveller', 'Traveller', null),
    known('untested', 'Untested Bank', 'NL', {status: 'unverified'}),
    known('british', 'British Example', 'GB'),
  ],
  syncList: {
    NL: ['EXAMPLE Bank N.V.', 'Traveller', 'Mockbank'],
    DE: ['Samplekasse Mockstadt', 'City Samplekasse Demoburg', 'Samplekassen Service', 'Example'],
    AT: ['Traveller', 'Mockbank', 'Samplekasse Elsewhere'],
    GB: ['Mockbank of London'],
  },
  logoOf: (country, name) => (name === 'Mockbank' ? `/${country}.png` : undefined),
  pictureOf: (logo) => logo,
  isLogoRemoved: () => false,
});
const named = (name: string) => BANKS.filter((bank) => bank.name === name);

test('a tested bank keeps its guide and says in which countries bank sync lists it', () => {
  expect(named('Example (also Old Example)')).toEqual([
    {
      name: 'Example (also Old Example)',
      country: 'NL',
      guide: 'example',
      listed: ['NL'],
      also: ['Old Example', 'EXAMPLE Bank N.V.'],
    },
  ]);
  expect(named('EXAMPLE Bank N.V.')).toEqual([]);
  expect(named('Traveller')).toEqual([
    {name: 'Traveller', country: null, guide: 'traveller', listed: ['NL', 'AT']},
  ]);
});

test('only a bank that works across countries names where its bank sync works', () => {
  const sample = {name: 'Sample Bank', listed: ['NL', 'DE', 'AT']};
  expect(countriesWithSync({...sample, country: null})).toEqual([
    'Austria',
    'Germany',
    'the Netherlands',
  ]);
  expect(countriesWithSync({...sample, country: 'NL'})).toBeUndefined();
  expect(countriesWithSync({name: 'Sample Bank', country: null})).toBeUndefined();
});

test("a member of a tested group has the group's guide, and a bank of the same name elsewhere has none", () => {
  expect(named('Samplekasse Mockstadt')[0]).toMatchObject({guide: 'group', listed: ['DE']});
  expect(named('City Samplekasse Demoburg')[0]).toMatchObject({guide: 'group', listed: ['DE']});
  expect(named('Samplekasse')[0]).toMatchObject({guide: 'group', listed: ['DE']});
  expect(named('Samplekassen Service')).toEqual([
    {name: 'Samplekassen Service', country: 'DE', listed: ['DE']},
  ]);
  expect(named('Example')).toEqual([{name: 'Example', country: 'DE', listed: ['DE']}]);
  expect(named('Samplekasse Elsewhere')).toEqual([
    {name: 'Samplekasse Elsewhere', country: 'AT', listed: ['AT']},
  ]);
});

test('a bank only bank sync lists has no guide, an untested bank neither, and no UK bank is there', () => {
  expect(named('Mockbank')).toEqual([
    {name: 'Mockbank', country: 'NL', listed: ['NL'], logo: '/NL.png'},
    {name: 'Mockbank', country: 'AT', listed: ['AT'], logo: '/AT.png'},
  ]);
  expect(named('Untested Bank')).toEqual([{name: 'Untested Bank', country: 'NL'}]);
  expect(
    BANKS.filter(({country, name}) => country === 'GB' || /London|British/.test(name)),
  ).toEqual([]);
});

test('without the sync list only the known banks are left, with no word on bank sync', () => {
  const banks = finderBanks({
    known: [known('example', 'Example', 'NL')],
    syncList: {},
    logoOf: () => undefined,
    pictureOf: (logo) => logo,
    isLogoRemoved: () => false,
  });
  expect(banks).toEqual([{name: 'Example', country: 'NL', guide: 'example'}]);
});

test('a removed logo is gone under every name the bank has here or at the provider, and wherever its picture is used', () => {
  for (const removed of ['Example', 'example (also old example)', 'Example Bank N.V.']) {
    const banks = finderBanks({
      known: [known('example', 'Example (also Old Example)', 'NL')],
      syncList: {NL: ['EXAMPLE Bank N.V.', 'Mockbank'], AT: ['Former Name']},
      logoOf: (country, name) => `/${country}/${name}.png`,
      pictureOf: (logo) => (logo.includes('Mockbank') ? 'mock' : 'example'),
      isLogoRemoved: (name) => isLogoRemoved(name, [removed]),
    });
    expect(
      banks.map(({name, logo}) => [name, logo]),
      removed,
    ).toEqual([
      ['Example (also Old Example)', undefined],
      ['Mockbank', '/NL/Mockbank.png'],
      ['Former Name', undefined],
    ]);
  }
});

test('a bank leaves the homepage when its logo is removed under any name it is listed by', () => {
  const all = homepageBanks([]);
  expect(all).toHaveLength(10);
  for (const [removed, bank] of [
    ['ING Bank', 'ING'],
    ['Deutsche Bank', 'Deutsche Bank'],
    ['HypoVereinsbank', 'UniCredit'],
    ['UniCredit Bulbank', 'UniCredit'],
    ["Credit Agricole d'Aquitaine", 'Crédit Agricole'],
    ['KBC Bank', 'KBC'],
    ['Nordea Danmark', 'Nordea'],
    ['Banco Santander', 'Santander'],
    ['Rabobank', 'Rabobank'],
    ['Raiffeisenbank Exampleburg', 'Raiffeisen'],
    ['Raiffeisen-Landesbank Exampleburg AG', 'Raiffeisen'],
    ['bunq', 'bunq'],
  ])
    expect(homepageBanks([removed!]), removed).toEqual(all.filter((name) => name !== bank));
  expect(homepageBanks(['Ingsample Savings Bank'])).toEqual(all);
});
