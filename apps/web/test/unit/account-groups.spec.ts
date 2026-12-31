import type {BankAccount, BankConnection} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {groupAccounts} from '../../src/features/banking/utils/account-groups';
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

test('a bank stays in the list without an account to show when it has a problem to name', () => {
  const hidden = {...savings, isHidden: true};
  const failed: BankConnection = {
    ...MOCK_CONNECTION,
    id: 'failed',
    createdAt: new Date(NOW).toISOString(),
    lastSyncedAt: null,
    lastSuccessfulSyncAt: null,
    syncStatus: 'FAILED',
    bankAccounts: [],
  };
  const unfinished: BankConnection = {
    ...MOCK_CONNECTION,
    id: 'unfinished',
    status: 'PENDING_AUTHORIZATION',
    bankAccounts: [],
  };
  const ended: BankConnection = {
    ...MOCK_CONNECTION,
    id: 'ended',
    status: 'EXPIRED',
    bankAccounts: [hidden],
  };
  const healthy = {...MOCK_CONNECTION, id: 'healthy', bankAccounts: [hidden]};
  const keys = (bankSync: boolean) =>
    groupAccounts([healthy, failed, unfinished, ended], NOW, bankSync).groups.map(({key}) => key);
  expect(keys(true)).toEqual(['failed', 'unfinished', 'ended']);
  expect(keys(false)).toEqual([]);
});

test('hidden accounts are listed apart from the groups and count in no total', () => {
  const connection = {...MOCK_CONNECTION, bankAccounts: [current, {...savings, isHidden: true}]};
  const {groups, hidden, total} = groupAccounts([connection], NOW, true);
  expect(ids(groups[0].accounts)).toEqual([current.id]);
  expect(ids(hidden)).toEqual([savings.id]);
  expect(groups[0].total).toEqual({amount: 1234.56, currency: 'EUR'});
  expect(total).toEqual({amount: 1234.56, currency: 'EUR'});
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
  expect(
    inCurrencies('EUR', [
      {currentBalanceAmount: '10.00'},
      {currentBalanceAmount: null, latestBalances: []},
    ]),
  ).toEqual({amount: 10, currency: 'EUR'});
  expect(inCurrencies('EUR', [{currentBalanceAmount: null, latestBalances: []}])).toBeNull();
});
