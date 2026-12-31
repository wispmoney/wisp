import {realAccountName} from '@wisp/contracts';
import {afterEach, expect, test} from 'vitest';

import {accountName} from '../../src/features/banking/utils/bank-account-name';
import {resolveBankTransactionDisplayTitle} from '../../src/features/banking/utils/formatters';
import {shownProposal} from '../../src/features/file-import/utils/layout-mapping';
import {readDate} from '../../src/features/file-import/utils/written-dates';
import {shownFileName, withoutAccountNumbers, withoutIbans} from '../../src/utils/account-numbers';
import {layoutProposal} from '../data/bank-import-layout-proposal.data';
import {hideAmounts} from './amounts-switch';

afterEach(() => hideAmounts(false));

const NAMES = [
  ['NL91ABNA0417164300', '••4300'],
  ['NL91 ABNA 0417 1643 00', '••4300'],
  ['nl91abna0417164300', '••4300'],
  ['NL91\u00a0ABNA\u00a00417\u00a01643\u00a000', '••4300'],
  ['NL91\u2009ABNA\u20090417\u20091643\u200900', '••4300'],
  ['NL91\u202fABNA\u202f0417\u202f1643\u202f00', '••4300'],
  ['NL91-ABNA-0417-1643-00', '••4300'],
  ['NL91  ABNA  0417  1643  00', '••4300'],
  ['NL91 ABNA 0417\r\n  1643 00', '••4300'],
  ['NL91 - ABNA - 0417 - 1643 - 00', '••4300'],
  ['0417  164  300', '••4300'],
  ['NL91.ABNA.0417.1643.00', '••4300'],
  ['0417\u00a0164\u2009300', '••4300'],
  ['Rekening: NL91ABNA0417164300', 'Rekening: ••4300'],
  ['NL91 ABNA 0417 1643 00 Savings', '••4300 Savings'],
  ['GB29 NWBK 6016 1331 9268 19 and DE89370400440532013000', '••6819 and ••3000'],
  ['FR1420041010050500013M02606', '••2606'],
  ['1234567', '••4567'],
  ['0417164300', '••4300'],
  ['Current 04.17.16.43.00', 'Current ••4300'],
  ['12-34-56 12345678', '••5678'],
  ['Holiday 2026 0417164300', 'Holiday ••4300'],
];

const ORDINARY = [
  'Savings 2024-2025',
  'Savings 2024 2025 2026',
  'Holiday 01.01.2027',
  'Holiday 1-1-2027',
  'Trip 2027-01-31',
  'From 01.01.2027  -  31.01.2027',
  'From 01.01.2027 - 31.01.2027',
  'House 123456',
  'Credit card ••4242',
  'NL** **** **** 1180',
  'Current account · EUR',
];

test('an account number in a name gives way to its last four while amounts are hidden', () => {
  hideAmounts(true);
  for (const [name, shown] of NAMES) expect(withoutAccountNumbers(name)).toBe(shown);
  for (const name of ORDINARY) expect(withoutAccountNumbers(name)).toBe(name);
  hideAmounts(false);
  for (const [name] of NAMES) expect(withoutAccountNumbers(name)).toBe(name);
});

test("the bank's own text loses only a valid IBAN", () => {
  hideAmounts(true);
  expect(withoutIbans('To NL91ABNA0417164300 ref 1234567890')).toBe('To ••4300 ref 1234567890');
  expect(withoutIbans('To NL91\u00a0ABNA\u00a00417\u00a01643\u00a000')).toBe('To ••4300');
  expect(withoutIbans('NL91ABNA0417164300_2026.csv')).toBe('••4300_2026.csv');
  expect(withoutIbans('To NL92ABNA0417164300')).toBe('To NL92ABNA0417164300');
  expect(
    resolveBankTransactionDisplayTitle({description: 'SEPA NL91ABNA0417164300 Example Shop'}),
  ).toBe('SEPA ••4300 Example Shop');
});

test('every number in a file name gives way while amounts are hidden, and its ending stays', () => {
  const names = [
    ['StatementNL91ABNA0417164300.csv', 'StatementNL••ABNA••.csv'],
    ['NL91ABNA0417164300Statement.csv', 'NL••ABNA••Statement.csv'],
    ['NL91 ABNA 0417 1643 00.xlsx', 'NL•• ABNA •• •• ••.xlsx'],
    ['NL91-ABNA-0417-1643-00.pdf', 'NL••-ABNA-••-••-••.pdf'],
    ['nl91abna0417164300.csv', 'nl••abna••.csv'],
    ['export.0417164300', 'export.••'],
    ['Statement 2026.MT940', 'Statement ••.MT940'],
    ['Statement １２３.csv', 'Statement ••.csv'],
    ['export.csv', 'export.csv'],
  ];
  hideAmounts(true);
  for (const [name, shown] of names) expect(shownFileName(name)).toBe(shown);
  hideAmounts(false);
  for (const [name] of names) expect(shownFileName(name)).toBe(name);
});

test('a column chosen as the date gets the same warning with amounts hidden and shown', () => {
  const proposal = layoutProposal();
  const [column] = proposal.fileColumns;
  const example = 'NL91ABNA041716430…';
  const fits = () => {
    const [cell] = shownProposal({
      ...proposal,
      fileColumns: [{...column, example, readAs: {}}],
    }).fileColumns;
    return readDate({...cell, written: cell.example ?? ''}, 'DD.MM.YYYY').fits;
  };
  expect(fits()).toBe(false);
  hideAmounts(true);
  expect(fits()).toBe(false);
});

test('a valid IBAN that a text is cut in loses all of it', () => {
  hideAmounts(true);
  expect(withoutIbans('Ref 1234 NL91ABNA041716430…')).toBe('Ref 1234 ••…');
  expect(withoutIbans('Ref 1234 NL91 ABNA 0417 1643 …')).toBe('Ref 1234 ••…');
  expect(withoutIbans('To NL91ABNA0417164300…')).toBe('To ••4300…');
  expect(withoutIbans('Invoice 1234567890 for the month of Mar…')).toBe(
    'Invoice 1234567890 for the month of Mar…',
  );
  hideAmounts(false);
  expect(withoutIbans('NL91ABNA041716430…')).toBe('NL91ABNA041716430…');
});

test('a text of 10,000 characters that looks like account numbers loses the real one', () => {
  hideAmounts(true);
  const text = 'NL00 '.repeat(2000);
  expect(withoutAccountNumbers(`${text}NL91ABNA0417164300`)).toMatch(/ ••4300$/);
});

test('the name to edit or send is the real one, also while the shown one is masked', () => {
  const account = {alias: '0417164300', details: null, name: null, cashAccountType: null};
  hideAmounts(true);
  expect(accountName(account)).toBe('••4300');
  expect(realAccountName(account)).toBe('0417164300');
});
