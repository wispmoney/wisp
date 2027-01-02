import {expect, test} from 'vitest';

import {openingKind} from '@/components/shell/opening/opening-kind';

const kindOf = (
  path: string,
  {hasSavedAccount = true, hasSearch = false, isInSetup = false} = {},
) => openingKind({path, hasSavedAccount, hasSearch, isInSetup});

test('a device with a saved account opens the frame of the page in the address', () => {
  expect(
    ['/', '/transactions/', '/settings', '/settings/security'].map((path) => kindOf(path)),
  ).toEqual(['home', 'transactions', 'settings', 'section']);
});

test('an address with a search, or below a main page, gets only the bar or dock', () => {
  expect(kindOf('/accounts', {hasSearch: true})).toBe('app');
  expect(kindOf('/trends/categories/groceries')).toBe('app');
});

test('a device without a saved account opens the login frame for an address in the app', () => {
  expect(
    ['/', '/settings/security', '/login', '/signup'].map((path) =>
      kindOf(path, {hasSavedAccount: false}),
    ),
  ).toEqual(['login', 'login', 'login', 'signup']);
});

test('a public page has its own frame for a visitor, and the bar or dock with a saved account', () => {
  expect(kindOf('/help', {hasSavedAccount: false})).toBe('document');
  expect(kindOf('/help')).toBe('app');
});

test('Add data has its own frame, during first setup too, and a link from an email or a later step a plain one', () => {
  expect(kindOf('/add-data')).toBe('addData');
  expect(kindOf('/add-data', {isInSetup: true})).toBe('setup');
  expect(kindOf('/reset-password', {hasSavedAccount: false, hasSearch: true})).toBe('reset');
  expect(kindOf('/verify-email', {hasSearch: true})).toBe('link');
  expect(kindOf('/demo')).toBe('demo');
  expect(kindOf('/add-data', {hasSearch: true})).toBe('step');
});
