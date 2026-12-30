import {expect, test} from 'vitest';

import {detailsSearchSchema} from '@/utils/details-address';
import {renamed, shownOnPage, withoutLeftDetails} from '@/utils/details-trail';
import {placeForDetails} from '@/utils/place-for-details';

const ID = '3f0c2a52-6c1e-4a53-9c55-0d8a4f6f3b11';
const OTHER = '8d7b1c7e-2f43-4f0a-8a35-5f1f6f1f2c22';
const SHOP = 'k_0123456789abcdef0123456789abcdef';
const SERIES = '0123456789abcdef0123456789abcdef';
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

const merchantOver = {
  details: {
    start: {index: 0, isOwnPage: false},
    first: {kind: 'merchant' as const, search: {merchant: SHOP}},
    below: [],
  },
};

test.each([
  {
    where: 'opened from a copied address go to their own page',
    location: {...onHome(ID, ID), state: {}},
    isWide: false,
    place: {to: '/transactions', search: {transactionId: ID}, state: {}},
  },
  {where: 'on a phone stay over Home', location: onHome(ID, ID), isWide: false, place: undefined},
  {
    where: 'in a wide window go to their own page, with the list they were opened from',
    location: onHome(ID, ID),
    isWide: true,
    place: {
      to: '/transactions',
      search: {search: 'shop', transactionId: ID, open: undefined},
      state: onHome(ID, ID).state,
    },
  },
  {
    where: 'opened from other details go to the page of the first ones',
    location: onHome(ID, OTHER),
    isWide: true,
    place: {
      to: '/transactions',
      search: {search: 'shop', transactionId: ID, open: `transaction.${OTHER}`},
      state: onHome(ID, OTHER).state,
    },
  },
  {
    where: 'on the page of the first ones stay there',
    location: {
      ...onHome(ID, OTHER),
      pathname: '/transactions/',
      search: {transactionId: ID, open: `transaction.${OTHER}`},
    },
    isWide: true,
    place: undefined,
  },
  {
    where: 'opened over balances go to the view that lists merchants',
    location: {
      pathname: '/trends',
      search: {view: 'balance', open: `merchant.${SHOP}`},
      state: merchantOver,
    },
    isWide: true,
    place: {to: '/trends', search: {merchant: SHOP, open: undefined}, state: merchantOver},
  },
  {
    where: 'opened over a page that can show them are named by that page',
    location: {
      pathname: '/trends/categories/HEALTH',
      search: {accounts: ['a'], open: `merchant.${SHOP}`},
      state: merchantOver,
    },
    isWide: true,
    place: {
      to: '/trends/categories/HEALTH',
      search: {accounts: ['a'], merchant: SHOP, open: undefined},
      state: merchantOver,
    },
  },
  {
    where: 'of a payment named with its recurring payment open over it',
    location: {
      pathname: '/upcoming',
      search: {kind: 'income', series: SERIES, payment: ID},
      state: {},
    },
    isWide: false,
    place: {
      to: '/upcoming',
      search: {kind: 'income', series: SERIES, open: `transaction.${ID}`},
      state: {
        details: {
          first: {kind: 'recurring', search: {kind: 'income', series: SERIES}},
          below: [`recurring.${SERIES}`],
          linked: 1,
        },
      },
    },
  },
  {
    where: 'of a recurring payment named with all recurring open over them',
    location: {pathname: '/upcoming/', search: {view: 'changes', series: SERIES}, state: {}},
    isWide: true,
    place: {
      to: '/upcoming',
      search: {view: 'changes', open: `recurring.${SERIES}`},
      state: {
        details: {
          first: {kind: 'allRecurring', search: {view: 'changes'}},
          below: ['allRecurring.all'],
          linked: 1,
        },
      },
    },
  },
  {
    where: 'with a malformed recurring payment stay where they are',
    location: {pathname: '/upcoming', search: {view: 'all', series: 'x', payment: ID}, state: {}},
    isWide: true,
    place: undefined,
  },
])('details $where', ({location, isWide, place}) => {
  expect(placeForDetails(location, isWide)).toEqual(place);
});

test('an account opened while a question about joining is open takes its place', () => {
  expect(shownOnPage('/accounts', {range: '3m', join: OTHER}, {accountId: ID})).toEqual({
    range: '3m',
    join: undefined,
    accountId: ID,
    open: undefined,
  });
});

test('balances in Trends have no place for a merchant', () => {
  expect(shownOnPage('/trends', {view: 'balance'}, {merchant: SHOP})).toBeUndefined();
});

test('a page that leaves the first details leaves the ones opened from them too', () => {
  const before = {merchant: SHOP, open: named};
  expect(withoutLeftDetails('/trends', before, {view: 'balance', open: named})).toEqual({
    view: 'balance',
    open: undefined,
  });
  const sorted = {...before, by: 'merchant'};
  expect(withoutLeftDetails('/trends', before, sorted)).toEqual(sorted);
});

test('details over another page that get a new id are the first ones by that id', () => {
  const trail = {first: {kind: 'recurring' as const, search: {series: SERIES}}, below: []};
  const next = SERIES.replace('0', 'f');
  const moved = renamed('/', {open: `recurring.${SERIES}`}, trail, {kind: 'recurring', id: next});
  expect(moved?.search).toEqual({open: `recurring.${next}`});
  expect(moved?.details.first.search).toEqual({series: next});
});
