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
const found = (query: string, country: string | null = null) =>
  findBanks(ready, {query, country}).map(({bank}) => `${bank.name} ${bank.country ?? '-'}`);
const isListed = (query: string, country: string | null = null) =>
  findBanks(ready, {query, country})[0]?.isListed;
const answered = (query: string, country: string | null = null) =>
  countryWithoutBanks(ready, {query, country})?.name;
const close = (query: string, country: string | null = null) => closeNames(ready, {query, country});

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
  expect(found('', 'FR')).toEqual(['La Banque Postale FR', 'Revolut -', 'Crédit Exemple FR']);
  for (const [query, country, expected] of [
    ['revolut', null, true],
    ['revolut se', null, true],
    ['revolut sweden', null, true],
    ['revolut de', null, false],
    ['revolut', 'DE', false],
    ['revolut switzerland', null, false],
  ] as const)
    expect(isListed(query, country), `${query} ${country}`).toBe(expected);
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
  expect(answered('', 'CH')).toBe('Switzerland');
  expect(answered('example', 'CH')).toBe('Switzerland');
  expect(found('', 'CH')).toEqual([]);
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
  for (const country of [null, 'NL', 'DE'])
    for (const query of ['r', 're', 'rev', 'revolut'])
      expect(found(query, country), `${query} in ${country}`).toContain('Revolut -');
});

test('a typed country counts over the chosen one', () => {
  for (const query of ['Switzerland', 'Revolut Switzerland', 'ch']) {
    expect(found(query, 'NL'), query).toEqual([]);
    expect(answered(query, 'NL'), query).toBe('Switzerland');
  }
  for (const query of ['Sweden', 'Revolut Sweden', 'ING Germany']) {
    expect(found(query, 'NL'), query).toEqual([]);
    expect(answered(query, 'NL'), query).toBeUndefined();
    expect(answered(query, 'CH'), query).toBeUndefined();
  }
  expect(found('Revolut Netherlands', 'NL')).toEqual(['Revolut -']);
  for (const query of ['ING DE', 'DE ING', 'ING DE Bank', 'Deutsche Bank DE', 'Bank of Portugal'])
    expect(answered(query, 'CH'), query).toBeUndefined();
  for (const query of ['ING CH', 'CH ING', 'ING CH Bank'])
    for (const country of [null, 'NL', 'CH'])
      expect(answered(query, country), `${query} in ${country}`).toBe('Switzerland');
  expect(answered('Bank of Portugal CH')).toBe('Switzerland');
  for (const query of ['La Banque', 'La Banque Postale']) {
    expect(answered(query, 'DE'), query).toBeUndefined();
    expect(answered(query, 'CH'), query).toBe('Switzerland');
  }
  expect(answered('no such example', 'NL')).toBeUndefined();
  expect(answered('Example CH', 'CH')).toBe('Switzerland');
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
  expect(close('rabobnk', 'DE')).toEqual([]);
});
