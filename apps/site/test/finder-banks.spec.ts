import {expect, test} from '@playwright/test';

import {findBanks, toFind} from '../src/banks/find-banks';
import {finderBanks} from '../src/banks/finder-banks';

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
});
const named = (name: string) => BANKS.filter((bank) => bank.name === name);

test('a tested bank keeps its guide and says in which countries bank sync lists it', () => {
  expect(named('Example (also Old Example)')).toEqual([
    {
      name: 'Example (also Old Example)',
      country: 'NL',
      guide: 'example',
      listed: ['NL'],
      also: 'example',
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
    findBanks(ready, {query, country}).map((bank) => `${bank.name} ${bank.country}`);

  expect(found('mockbank')).toEqual(['Mockbank AT', 'Mockbank NL']);
  expect(found('bank mock österreich')).toEqual(['Mockbank AT']);
  expect(found('osterreich')).toEqual(['Mockbank AT', 'Samplekasse Elsewhere AT']);
  expect(found('nl')).toEqual(['Example (also Old Example) NL', 'Mockbank NL', 'Untested Bank NL']);
  expect(found('Nederland')).toEqual(found('nl'));
  expect(found('netherl')).toEqual(found('nl'));
  expect(found('example')).toEqual(['Example (also Old Example) NL', 'Example DE']);
  expect(found('demoburg samplekasse')).toEqual(['City Samplekasse Demoburg DE']);
  expect(found('', 'AT')).toEqual(['Traveller null', 'Mockbank AT', 'Samplekasse Elsewhere AT']);
  expect(found('traveller', 'DE')).toEqual(['Traveller null']);
  expect(found('no such bank')).toEqual([]);
});
