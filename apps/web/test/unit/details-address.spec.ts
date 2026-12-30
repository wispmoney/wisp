import {expect, test} from 'vitest';

import {detailsSearchSchema, placeForDetails} from '@/utils/details-address';

const ID = '3f0c2a52-6c1e-4a53-9c55-0d8a4f6f3b11';
const OTHER = '8d7b1c7e-2f43-4f0a-8a35-5f1f6f1f2c22';
const named = `transaction.${ID}`;

test.each([
  ['details of a known kind', named, named],
  ['an unknown kind', `secret.${ID}`, undefined],
  ['a malformed id', 'transaction.1', undefined],
  ['an address of another site', '//elsewhere.example/', undefined],
  ['something that is no text', {to: 'https://elsewhere.example'}, undefined],
])('an address with %s keeps only what names details', (_, open, kept) => {
  expect(detailsSearchSchema.parse({open}).open).toBe(kept);
});

const onHome = (first: string, open: string) => ({
  pathname: '/',
  search: {accounts: ['a'], open: `transaction.${open}`},
  state: {
    details: {
      start: {index: 0, isOwnPage: false},
      first: {
        kind: 'transaction' as const,
        search: {search: 'shop', transactionId: first},
      },
      below: [],
    },
  },
});

test.each([
  {
    where: 'opened from a copied address go to their own page',
    location: {...onHome(ID, ID), state: {}},
    isWide: false,
    place: {to: '/transactions', search: {transactionId: ID}, keepsState: false},
  },
  {where: 'on a phone stay over Home', location: onHome(ID, ID), isWide: false, place: undefined},
  {
    where: 'in a wide window go to their own page, with the list they were opened from',
    location: onHome(ID, ID),
    isWide: true,
    place: {
      to: '/transactions',
      search: {search: 'shop', transactionId: ID, open: undefined},
      keepsState: true,
    },
  },
  {
    where: 'opened from other details go to the page of the first ones',
    location: onHome(ID, OTHER),
    isWide: true,
    place: {
      to: '/transactions',
      search: {search: 'shop', transactionId: ID, open: `transaction.${OTHER}`},
      keepsState: true,
    },
  },
  {
    where: 'on the page of the first ones stay there',
    location: {...onHome(ID, OTHER), pathname: '/transactions/'},
    isWide: true,
    place: undefined,
  },
])('details $where', ({location, isWide, place}) => {
  expect(placeForDetails(location, isWide)).toEqual(place);
});
