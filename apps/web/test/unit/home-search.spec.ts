import {defaultParseSearch, defaultStringifySearch} from '@tanstack/react-router';
import {expect, test} from 'vitest';

import {homeSearchSchema} from '../../src/features/home/utils/home-search';

const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_ID = '00000000-0000-4000-8000-000000000002';
const openAddress = (address: string) => homeSearchSchema.parse(defaultParseSearch(address));

test('a typed Home address with one account opens Home on that account', () => {
  expect(openAddress(`?accounts=${ACCOUNT_ID}`)).toEqual({accounts: [ACCOUNT_ID]});
});

test('a Home address keeps the accounts it knows and shows all accounts when none is left', () => {
  expect(openAddress(defaultStringifySearch({accounts: [ACCOUNT_ID, 'abc', OTHER_ID]}))).toEqual({
    accounts: [ACCOUNT_ID, OTHER_ID],
  });
  expect(openAddress('?accounts=abc')).toEqual({});
});
