import {expect, test} from '@playwright/test';
import {ISO_COUNTRY_CODES} from '@wisp/contracts';

import {closeNames, countryWithoutBanks, findBanks, toFind} from '../src/banks/find-banks';
import type {FinderBank} from '../src/banks/finder-banks';
import {finderCountry, knownCountries} from '../src/banks/known-countries';

const tested = (name: string, country: string | null, more: Partial<FinderBank> = {}) => ({
  name,
  country,
  guide: name.toLowerCase(),
  ...more,
});
const listed = (name: string, country: string) => ({name, country, listed: [country]});

const BANKS: FinderBank[] = [
  tested('ING', 'NL', {listed: ['NL']}),
  tested('ING', 'DE'),
  tested('bunq', 'NL'),
  tested('Rabobank', 'NL'),
  tested('ASN Bank (also SNS and RegioBank)', 'NL', {also: ['SNS', 'RegioBank']}),
  tested('Deutsche Bank', 'DE'),
  tested('Nordea', 'SE', {also: ['Nordea Bank Abp']}),
  tested('Revolut', null, {listed: ['NL', 'SE']}),
  tested('La Banque Postale', 'FR'),
  tested('Bank of Portugal Example', 'PT'),
  {name: 'ING Bank Śląski', country: 'PL'},
  listed('Exampleville Savings Bank', 'NL'),
  listed('Sparda-Bank Demoberg', 'DE'),
  listed('Sparkasse Demoburg am See', 'DE'),
  listed('Selbank', 'DE'),
  listed('Mockvig Bank', 'DK'),
  listed('Mockvik Bank', 'SE'),
  listed('Crédit Exemple', 'FR'),
];
const WITH_BANKS = new Set(['NL', 'DE', 'SE', 'FR', 'PL', 'AT', 'DK', 'PT']);
const ready = toFind(BANKS, knownCountries(WITH_BANKS));
const found = (query: string) =>
  findBanks(ready, query).map(({bank}) => `${bank.name} ${bank.country ?? '-'}`);
const isListed = (query: string) => findBanks(ready, query)[0]?.isListed;
const answered = (query: string) => countryWithoutBanks(ready, query)?.name;
const close = (query: string) => closeNames(ready, query);

test('every typed word starts a word of the name, another name or the country', () => {
  expect(found('ing')).toEqual(['ING DE', 'ING NL', 'ING Bank Śląski PL']);
  expect(found('ing ger')).toEqual(['ING DE']);
  expect(found('Duitsland ing')).toEqual(['ING DE']);
  expect(found('demoburg sparkasse')).toEqual(['Sparkasse Demoburg am See DE']);
  expect(found('sparda bank')).toEqual(['Sparda-Bank Demoberg DE']);
  expect(found('credit exem')).toEqual(['Crédit Exemple FR']);
  expect(found('sns')).toEqual(['ASN Bank (also SNS and RegioBank) NL']);
  expect(found('vings')).toEqual([]);
  expect(found('no such bank')).toEqual([]);
  expect(found('?')).toEqual([]);
});

test('a word such as bank may be left unmatched beside another word, and a name that has it comes first', () => {
  expect(found('ING Bank').slice(0, 2)).toEqual(['ING DE', 'ING NL']);
  expect(found('bunq bank')).toEqual(['bunq NL']);
  expect(found('nordea bank')).toEqual(['Nordea SE']);
  expect(found('bank revolut')).toEqual(['Revolut -']);
  expect(found('nordea ban')).toEqual(['Nordea SE']);
  expect(found('deutsche bank')[0]).toBe('Deutsche Bank DE');
  expect(found('ing bank s')).toEqual(['ING Bank Śląski PL']);
  expect(found('banque')).toEqual(['La Banque Postale FR']);
  expect(found('bank')).toContain('Mockvik Bank SE');
  expect(found('bank')).not.toContain('bunq NL');
});

test('a country is found by its names and its code, and a code means no other country', () => {
  const sweden = ['Nordea SE', 'Mockvik Bank SE', 'Revolut -'];
  for (const query of ['sweden', 'Sverige', 'zweden', 'Suède'])
    expect(found(query), query).toEqual(expect.arrayContaining(sweden));
  expect(found('se').toSorted()).toEqual([...sweden, 'Selbank DE'].toSorted());
  expect(found('se')[0]).toBe('Nordea SE');
  expect(found('Denmark')).toEqual(['Mockvig Bank DK', 'Revolut -']);
  expect(found('de')).not.toContain('Mockvig Bank DK');
  for (const [query, expected] of [
    ['revolut', true],
    ['revolut se', true],
    ['revolut sweden', true],
    ['revolut de', false],
    ['revolut switzerland', false],
  ] as const)
    expect(isListed(query), query).toBe(expected);
  expect(found('revolut sweden germany')).toEqual([]);
});

test('a country without banks has its own answer, by any of its names or its code', () => {
  for (const query of ['Switzerland', 'zwitserland', 'CH', 'Schweiz', 'Suisse', 'swit']) {
    expect(found(query), query).toEqual([]);
    expect(answered(query), query).toBe('Switzerland');
  }
  expect(answered('Example Trust Switzerland')).toBe('Switzerland');
  expect(answered('uk')).toBe('United Kingdom');
  expect(answered('united states')).toBe('United States');
  for (const [query, name] of [
    ['Uruguay', 'Uruguay'],
    ["cote d'ivoire", "Côte d'Ivoire"],
    ['Ivory Coast', "Côte d'Ivoire"],
    ['trinidad and tobago', 'Trinidad & Tobago'],
    ['Saint Lucia', 'St. Lucia'],
    ['Papua New Guinea', 'Papua New Guinea'],
    ['Guinea', 'Guinea'],
    ['Niger', 'Niger'],
    ['Hong Kong', 'Hong Kong SAR China'],
  ] as const)
    expect(answered(query), query).toBe(name);
  for (const query of ['Sweden', 'se', 'example', 'united', 'Austria'])
    expect(answered(query), query).toBeUndefined();
});

test('a bank stays found while its name is typed, also where the letters are a country code', () => {
  for (const query of ['r', 're', 'rev', 'revolut'])
    expect(found(query), query).toContain('Revolut -');
});

test('a country named beside a bank counts, and the letters of a bank name do not', () => {
  expect(found('Revolut Switzerland')).toEqual(['Revolut -']);
  for (const query of [
    'Revolut Switzerland',
    'ING CH',
    'CH ING',
    'ING CH Bank',
    'Bank of Portugal CH',
  ])
    expect(answered(query), query).toBe('Switzerland');
  for (const query of [
    'Revolut Sweden',
    'ING DE',
    'DE ING',
    'Deutsche Bank DE',
    'Bank of Portugal',
    'La Banque',
  ])
    expect(answered(query), query).toBeUndefined();
  expect(answered('no such example')).toBeUndefined();
});

test('every country of the world is known by its English name and its code', () => {
  for (const code of ISO_COUNTRY_CODES) {
    const country = finderCountry(code, {hasBanks: WITH_BANKS.has(code), isOffered: false});
    if (country.hasBanks) continue;
    expect(answered(country.name), code).toBe(country.name);
    for (const own of country.own)
      if (/\p{L}/u.test(own)) expect(answered(own), `${code} ${own}`).toBeDefined();
  }
});

test('a typing mistake gets the closest names, and a word that is no bank gets none', () => {
  for (const [query, names] of [
    ['rabobnk', ['Rabobank']],
    ['revolute', ['Revolut']],
    ['deutche bank', ['Deutsche Bank']],
    ['mockvikk', ['Mockvik Bank']],
    ['regiobnak', ['RegioBank']],
    ['spardabank demoberg', ['Sparda-Bank Demoberg']],
    ['switzerlnd', ['Switzerland']],
    ['united', ['United Arab Emirates', 'United Kingdom', 'United States']],
  ] as const)
    expect(close(query), query).toEqual(names);
  for (const query of ['chase', 'barclays', 'unq', 'savings', 'xyz', 'kitchen'])
    expect(close(query), query).toEqual([]);
});
