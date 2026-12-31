import {type BankAccount, realAccountNames} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {accountSubline, besideName} from '../../src/features/banking/utils/bank-account-name';

type Named = Parameters<typeof realAccountNames>[0][number];

const account = (id: string, fields: Partial<BankAccount> = {}): Named => ({
  id,
  alias: null,
  details: null,
  name: 'A. Example',
  cashAccountType: 'CACC',
  bankName: 'Example Bank',
  currency: 'EUR',
  maskedIdentifier: 'NL** **** **** 4300',
  ...fields,
});

const names = (...accounts: Named[]) => [...realAccountNames(accounts).values()];

test('an account keeps its plain name while no other account has it, whatever else they share', () => {
  expect(
    names(
      account('a', {alias: 'Daily'}),
      account('b', {bankName: null}),
      account('c', {name: null}),
      account('d', {name: null, cashAccountType: null, bankName: null}),
    ),
  ).toEqual(['Daily', 'A. Example', 'Current account', 'Bank account']);
});

test('a source with only spaces gives way to the next one, down to the type and "Bank account"', () => {
  const blank = {alias: ' ', details: '  '};
  const none = {...blank, name: ' '};
  expect(
    names(
      account('a', {...blank, name: ' A. Example '}),
      account('b', none),
      account('c', {...none, cashAccountType: ' '}),
    ),
  ).toEqual(['A. Example', 'Current account', 'Bank account']);
});

test('accounts with one name are told apart by the first details that differ, and by no others', () => {
  expect(names(account('a'), account('b', {bankName: 'Other Bank'}))).toEqual([
    'Example Bank\u00a0· A. Example',
    'Other Bank\u00a0· A. Example',
  ]);
  expect(names(account('a'), account('b', {currency: 'USD'}))).toEqual([
    'A. Example\u00a0· EUR',
    'A. Example\u00a0· USD',
  ]);
  expect(names(account('a'), account('b', {cashAccountType: 'SVGS'}))).toEqual([
    'A. Example\u00a0· Current account',
    'A. Example\u00a0· Savings',
  ]);
  expect(names(account('a'), account('b', {maskedIdentifier: 'NL** **** **** 1234'}))).toEqual([
    'A. Example\u00a0· ••4300',
    'A. Example\u00a0· ••1234',
  ]);
});

test('each account among several with one name gets only the details it needs', () => {
  expect(
    names(
      account('a', {alias: 'Current account'}),
      account('b', {alias: 'current account ', currency: 'USD'}),
      account('c', {alias: 'Current account', bankName: 'Other Bank'}),
      account('d', {alias: 'Current account', bankName: null}),
      account('e', {alias: 'Savings'}),
    ),
  ).toEqual([
    'Example Bank\u00a0· Current account\u00a0· EUR',
    'Example Bank\u00a0· current account\u00a0· USD',
    'Other Bank\u00a0· Current account',
    'Current account',
    'Savings',
  ]);
});

test('the line below an account’s name gives its type and last digits, except those its name already shows', () => {
  const daily = account('a', {alias: 'Daily'});
  expect(accountSubline(daily)).toBe('Current account\u00a0· ••4300');
  expect(accountSubline(daily, 'Daily\u00a0· Current account')).toBe('••4300');
  expect(accountSubline(daily, 'Example Bank\u00a0· Daily\u00a0· ••4300')).toBe('Current account');
  expect(accountSubline(account('b', {name: null}))).toBe('••4300');
  expect(accountSubline(account('c', {alias: 'Daily · Current account'}))).toBe('••4300');
  for (const name of ['NL91 ABNA 0417 1643 00', 'NL91ABNA0417164300'])
    expect(accountSubline(account('d', {name}))).toBe('Current account');
  for (const name of ['Daily · EUR', 'Daily\u00a0· EUR'])
    expect(besideName(name, ['EUR', '••4300'])).toBe('••4300');
});
