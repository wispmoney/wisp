// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';
import type {BankAccount, BankConnection} from '@wisp/contracts';

import {groupAccounts} from '../../src/features/accounts/utils/account-groups';
import {MOCK_CONNECTION} from '../data/bank-connection.data';

const [current, savings] = MOCK_CONNECTION.bankAccounts;
const card: BankAccount = {
  ...current,
  id: '00000000-0000-4000-8000-0000000000c1',
  cashAccountType: 'CARD',
  currentBalanceAmount: '-312.40',
};
const imported = (id: string, bankName: string | null, overrides: Partial<BankAccount> = {}) => ({
  ...savings,
  id,
  cashAccountType: null,
  bankName,
  ...overrides,
});
const files: BankConnection = {
  ...MOCK_CONNECTION,
  id: '00000000-0000-4000-8000-0000000000f1',
  provider: 'file',
  aspspName: 'Imported files',
  bankAccounts: [
    imported('00000000-0000-4000-8000-0000000000f2', 'Example Bank'),
    imported('00000000-0000-4000-8000-0000000000f3', null),
    // The same bank written another way still meets the synced one.
    imported(
      '00000000-0000-4000-8000-0000000000f4',
      ` ${MOCK_CONNECTION.aspspName.toUpperCase()} `,
    ),
    imported('00000000-0000-4000-8000-0000000000f5', 'example bank', {currency: 'USD'}),
  ],
};

const NOW = Date.now();

const ids = (accounts: {account: BankAccount}[]) => accounts.map(({account}) => account.id);
const [f2, f3, f4, f5] = files.bankAccounts.map(({id}) => id);

test('accounts group by bank: imported ones join a synced bank of their name, others group by name, unknown last', () => {
  const result = groupAccounts(
    [files, {...MOCK_CONNECTION, bankAccounts: [card, current]}],
    NOW,
    true,
  );
  expect(result.groups.map(({key, name}) => [key, name])).toEqual([
    [MOCK_CONNECTION.id, MOCK_CONNECTION.aspspName],
    ['name:example bank', 'Example Bank'],
    ['unknown', null],
  ]);
  expect(result.groups.map(({accounts}) => ids(accounts))).toEqual([
    [card.id, current.id, f4],
    [f2, f5],
    [f3],
  ]);
  // A bank's subtotal needs one currency.
  expect(result.groups.map(({total}) => total)).toEqual([
    {amount: 1022.6, currency: 'EUR'},
    null,
    {amount: 100.44, currency: 'EUR'},
  ]);
});

test('banks whose connection is in trouble come first; without bank sync none is in trouble', () => {
  const healthy = {...MOCK_CONNECTION, id: 'healthy', bankAccounts: [current]};
  const expired = {
    ...MOCK_CONNECTION,
    id: 'expired',
    status: 'EXPIRED' as const,
    bankAccounts: [savings],
  };
  expect(groupAccounts([healthy, expired], NOW, true).groups.map(({key}) => key)).toEqual([
    'expired',
    'healthy',
  ]);
  expect(groupAccounts([healthy, expired], NOW, false).groups.map(({key}) => key)).toEqual([
    'healthy',
    'expired',
  ]);
});

test('hidden accounts leave the groups and the total until shown, and are listed either way', () => {
  const connection = {...MOCK_CONNECTION, bankAccounts: [current, {...savings, isHidden: true}]};
  const hiddenOut = groupAccounts([connection], NOW, true);
  expect(ids(hiddenOut.groups[0].accounts)).toEqual([current.id]);
  expect(ids(hiddenOut.hidden)).toEqual([savings.id]);
  expect(hiddenOut.total).toEqual({amount: 1234.56, currency: 'EUR'});
  const shown = groupAccounts([connection], NOW, true, {showHidden: true});
  expect(ids(shown.groups[0].accounts)).toEqual([current.id, savings.id]);
  expect(shown.groups[0].total).toEqual({amount: 1234.56, currency: 'EUR'});
  expect(shown.total).toEqual({amount: 1234.56, currency: 'EUR'});
});

test('balances in one currency add up in it; mixed currencies only in the reporting currency', () => {
  const inCurrencies = (base: string | null, accounts: Partial<BankAccount>[]) =>
    groupAccounts(
      [
        {
          ...MOCK_CONNECTION,
          baseCurrency: base,
          bankAccounts: accounts.map((overrides, index) => ({
            ...current,
            id: String(index),
            ...overrides,
          })),
        },
      ],
      NOW,
      true,
    ).total;

  expect(inCurrencies(null, [{currency: 'USD'}, {currency: 'USD'}])).toEqual({
    amount: 2469.12,
    currency: 'USD',
  });
  expect(inCurrencies(null, [{currency: 'EUR'}, {currency: 'USD'}])).toBeNull();
  expect(
    inCurrencies('EUR', [
      {currency: 'EUR', currentBalanceAmount: '100.00'},
      {currency: 'USD', currentBalanceAmount: '50.00', currentBalanceInBaseCurrency: '46.00'},
    ]),
  ).toEqual({amount: 146, currency: 'EUR'});
  // A balance without a conversion leaves the total unknown, except a zero, which needs none.
  expect(
    inCurrencies('EUR', [
      {currency: 'EUR'},
      {currency: 'USD', currentBalanceAmount: '50.00', currentBalanceInBaseCurrency: null},
    ]),
  ).toBeNull();
  expect(
    inCurrencies('EUR', [
      {currency: 'EUR', currentBalanceAmount: '10.00'},
      {currency: 'USD', currentBalanceAmount: '0.00', currentBalanceInBaseCurrency: null},
    ]),
  ).toEqual({amount: 10, currency: 'EUR'});
  // Accounts with no balance are left out; with none known there is no total.
  expect(
    inCurrencies('EUR', [
      {currentBalanceAmount: '10.00'},
      {currentBalanceAmount: null, latestBalances: []},
    ]),
  ).toEqual({amount: 10, currency: 'EUR'});
  expect(inCurrencies('EUR', [{currentBalanceAmount: null, latestBalances: []}])).toBeNull();
});
