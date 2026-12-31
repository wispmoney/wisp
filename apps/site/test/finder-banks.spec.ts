import {expect, test} from '@playwright/test';

import {findBanks, toFind} from '../src/banks/find-banks';
import {finderBanks} from '../src/banks/finder-banks';
import {isLogoRemoved} from '../src/banks/logo-files';

const known = (id: string, name: string, country: string | null, more = {}) => ({
  id,
  name,
  country,
  status: 'verified' as const,
  ...more,
});

const BANKS = finderBanks({
  known: [
    known('example', 'Example (also Old Example)', 'NL'),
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
      also: 'example EXAMPLE Bank N.V.',
    },
  ]);
  expect(named('EXAMPLE Bank N.V.')).toEqual([]);
  expect(named('Traveller')).toEqual([
    {name: 'Traveller', country: null, guide: 'traveller', listed: ['NL', 'AT'], also: 'traveller'},
  ]);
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
  expect(named('Untested Bank')).toEqual([
    {name: 'Untested Bank', country: 'NL', also: 'untested'},
  ]);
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
  expect(banks).toEqual([{name: 'Example', country: 'NL', guide: 'example', also: 'example'}]);
});

test('finds banks by every word of the name, the country in English and its own languages, and the code', () => {
  const countries = [
    {code: 'NL', name: 'Netherlands', own: ['Nederland']},
    {code: 'DE', name: 'Germany', own: ['Deutschland']},
    {code: 'AT', name: 'Austria', own: ['Österreich']},
  ];
  const ready = toFind(BANKS, countries);
  const found = (query: string, country: string | null = null) =>
    findBanks(ready, {query, country}).map(({bank}) => `${bank.name} ${bank.country}`);
  const answers = (query: string, country: string | null = null) =>
    findBanks(ready, {query, country}).map(({isListed}) => isListed);

  expect(found('mockbank')).toEqual(['Mockbank AT', 'Mockbank NL']);
  expect(found('bank mock österreich')).toEqual(['Mockbank AT']);
  expect(found('osterreich')).toEqual([
    'Mockbank AT',
    'Samplekasse Elsewhere AT',
    'Traveller null',
  ]);
  expect(found('nl')).toEqual([
    'Example (also Old Example) NL',
    'Mockbank NL',
    'Untested Bank NL',
    'Traveller null',
  ]);
  for (const query of ['traveller nl', 'traveller netherlands', 'Österreich traveller'])
    expect(found(query), query).toEqual(['Traveller null']);
  expect(answers('traveller')).toEqual([true]);
  for (const [name, isListed] of [
    ['Netherlands', true],
    ['Germany', false],
  ] as const)
    expect(answers(`traveller ${name}`), name).toEqual([isListed]);
  expect(answers('traveller', 'DE')).toEqual([false]);
  expect(found('traveller nederland deutschland')).toEqual([]);
  expect(found('example bank nl')).toEqual(['Example (also Old Example) NL']);
  expect(found('Nederland')).toEqual(found('nl'));
  expect(found('netherl')).toEqual(found('nl'));
  expect(found('example')).toEqual(['Example (also Old Example) NL', 'Example DE']);
  expect(found('demoburg samplekasse')).toEqual(['City Samplekasse Demoburg DE']);
  expect(found('', 'AT')).toEqual(['Traveller null', 'Mockbank AT', 'Samplekasse Elsewhere AT']);
  expect(found('traveller', 'DE')).toEqual(['Traveller null']);
  expect(found('no such bank')).toEqual([]);
});

test('a typed country code means that country, not one whose name starts with it or a part of the bank name', () => {
  const countries = [
    {code: 'DE', name: 'Germany', own: ['Deutschland']},
    {code: 'DK', name: 'Denmark', own: ['Danmark']},
    {code: 'LU', name: 'Luxembourg', own: []},
  ];
  const ready = toFind([{name: 'Moluna DK', country: null, listed: ['DK']}], countries);
  const bank = (name: string, country: string) => ({name, country, guide: name});
  const local = toFind(
    [bank('Aarbank', 'DK'), bank('Demobank', 'LU'), bank('Zeitbank', 'DE')],
    countries,
  );
  expect(findBanks(local, {query: 'de', country: null}).map((one) => one.bank.name)).toEqual([
    'Zeitbank',
    'Demobank',
    'Aarbank',
  ]);
  for (const [query, isListed] of [
    ['moluna', true],
    ['moluna dk', true],
    ['moluna de', false],
    ['moluna den', true],
    ['moluna lu', false],
    ['moluna dk lu', false],
    ['de', false],
  ] as const)
    expect(findBanks(ready, {query, country: null})[0]?.isListed, query).toBe(isListed);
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
