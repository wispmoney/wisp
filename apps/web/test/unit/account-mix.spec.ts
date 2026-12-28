import type {BankAccount, BankConnection} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {
  accountMix,
  mixParts,
  mixTones,
  shareText,
} from '../../src/features/accounts/utils/account-mix';
import {MOCK_CONNECTION} from '../data/bank-connection.data';

const [current] = MOCK_CONNECTION.bankAccounts;

type Given = {id: string} & Partial<BankAccount>;

function mixOf(accounts: Given[], connection: Partial<BankConnection> = {}) {
  const held = {...MOCK_CONNECTION, baseCurrency: 'EUR', ...connection};
  const mix = accountMix(
    accounts.map((account) => ({
      connection: held,
      account: {
        ...current,
        currency: 'EUR',
        latestBalances: [],
        currentBalanceInBaseCurrency: null,
        ...account,
      },
    })),
  );
  return (
    mix && {
      ...mix,
      counted: mix.counted.map(({entry, cents, tenths}) => [entry.account.id, cents, tenths]),
      left: mix.left.map(({entry, reason}) => [entry.account.id, reason]),
    }
  );
}

test('accounts stand largest first, with shares in tenths of a percent that add up to the whole', () => {
  expect(
    mixOf([
      {id: 'a', currentBalanceAmount: '100.00'},
      {id: 'b', currentBalanceAmount: '100.00'},
      {
        id: 'dollars',
        currency: 'USD',
        currentBalanceAmount: '120.00',
        currentBalanceInBaseCurrency: '100.00',
      },
      {id: 'largest', currentBalanceAmount: '300.01'},
    ]),
  ).toEqual({
    currency: 'EUR',
    hasShares: true,
    counted: [
      ['largest', 30_001, 500],
      ['a', 10_000, 167],
      ['b', 10_000, 167],
      ['dollars', 10_000, 166],
    ],
    left: [],
  });
});

test('a balance below zero, or nothing but zeros, leaves amounts without shares', () => {
  expect(
    mixOf([
      {id: 'card', currentBalanceAmount: '-50.00'},
      {id: 'current', currentBalanceAmount: '80.00'},
    ]),
  ).toMatchObject({
    hasShares: false,
    counted: [
      ['current', 8000, 0],
      ['card', -5000, 0],
    ],
  });
  expect(
    mixOf([
      {id: 'a', currentBalanceAmount: '0.00'},
      {id: 'b', currentBalanceAmount: '0.00'},
    ]),
  ).toMatchObject({hasShares: false});
});

test('an account without a balance or an exchange rate is left out of the shares with its reason', () => {
  expect(
    mixOf([
      {id: 'unknown', currentBalanceAmount: null},
      {id: 'dollars', currency: 'USD', currentBalanceAmount: '120.00'},
      {id: 'current', currentBalanceAmount: '80.00'},
    ]),
  ).toEqual({
    currency: 'EUR',
    hasShares: true,
    counted: [['current', 8000, 1000]],
    left: [
      ['unknown', 'No balance known'],
      ['dollars', 'Not counted, because an exchange rate for USD is missing'],
    ],
  });
});

test('there is no mix of one account, of unknown balances, or of currencies without a main one', () => {
  expect(mixOf([{id: 'a', currentBalanceAmount: '5.00'}])).toBeNull();
  expect(
    mixOf([
      {id: 'a', currentBalanceAmount: null},
      {id: 'b', currentBalanceAmount: null},
    ]),
  ).toBeNull();
  expect(
    mixOf(
      [
        {id: 'a', currentBalanceAmount: '5.00'},
        {id: 'b', currency: 'USD', currentBalanceAmount: '5.00'},
      ],
      {baseCurrency: null},
    ),
  ).toBeNull();
});

test('a share has one decimal, and one too small for it says so', () => {
  expect(shareText(500, 30_001)).toBe('50.0%');
  expect(shareText(0, 1)).toBe('<0.1%');
  expect(shareText(0, 0)).toBe('0.0%');
});

test('the bar has a part for each of six accounts, and past six the smallest share the last part', () => {
  const partsOf = (count: number) => {
    const accounts = Array.from({length: count}, (_, index) => ({
      id: `${index}`,
      currentBalanceAmount: `${10 - index}.00`,
    }));
    const entries = accounts.map((account) => ({
      connection: MOCK_CONNECTION,
      account: {...current, latestBalances: [], ...account},
    }));
    return mixParts(accountMix(entries)!).map(({key, size}) => [key, size]);
  };
  expect(partsOf(6)).toHaveLength(6);
  expect(partsOf(8)).toEqual([
    ['0', 1000],
    ['1', 900],
    ['2', 800],
    ['3', 700],
    ['4', 600],
    ['rest', 500 + 400 + 300],
  ]);
});

test('up to six accounts have a tone each, far apart when they are few; past six the smallest share the last', () => {
  const steps = (count: number) => mixTones(count).map((tone) => Number(/\d/.exec(tone)![0]));
  expect(steps(1)).toEqual([1]);
  expect(steps(2)).toEqual([1, 6]);
  expect(steps(4)).toEqual([1, 3, 4, 6]);
  expect(steps(6)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(steps(10)).toEqual([1, 2, 3, 4, 5, 6, 6, 6, 6, 6]);
});
