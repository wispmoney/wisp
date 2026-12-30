import type {BankImportDoubtfulRow, BankImportNeverSentRow} from '@wisp/contracts';
import {describe, expect, test} from 'vitest';

import {
  type DuplicateAnswers,
  answerTo,
  answerWords,
  dayGap,
  decidedWords,
  questionAfter,
  savedWords,
} from '../../src/features/file-import/utils/duplicate-answers';
import {
  firstRowsOf,
  neverSentGroups,
  neverSentRowTitle,
} from '../../src/features/file-import/utils/never-sent-rows';
import {candidate} from '../data/bank-import-doubtful-row.data';
import {fileRow} from '../data/bank-import-file-row.data';
import {hideAmounts} from './amounts-switch';

const payment = {date: '2026-06-02', amount: '-5.00', description: 'Example Shop'};
const match = candidate({id: 'match', ...payment});

const doubtful = (id: string, changes: Partial<BankImportDoubtfulRow> = {}) =>
  ({
    id,
    bankAccountId: 'account',
    row: fileRow(payment),
    candidates: [match],
    importedTransactionId: null,
    ...changes,
  }) satisfies BankImportDoubtfulRow;

describe('answers about possible duplicates', () => {
  const rows = [doubtful('one'), doubtful('two'), doubtful('three')];
  const kept = {decision: 'new'} as const;
  const same = {decision: 'duplicate', transactionId: 'match'} as const;

  test('the next question is the first later one without an answer, else the page that saves', () => {
    expect(questionAfter(rows, {one: kept}, 1)).toBe(2);
    expect(questionAfter(rows, {one: kept, two: same}, 1)).toBe(3);
    expect(questionAfter(rows, {three: kept}, 3)).toBe(4);
    expect(questionAfter(rows, {one: kept, two: same, three: kept}, 1)).toBe(4);
  });

  test('an answer naming a transaction that no longer matches counts as not given', () => {
    const answers: DuplicateAnswers = {one: same, two: kept};
    expect(answerTo(rows[0], answers)).toEqual(same);
    expect(answerTo(doubtful('one', {candidates: []}), answers)).toBeUndefined();
    expect(answerTo(doubtful('two', {candidates: []}), answers)).toEqual(kept);
  });

  test('an answer says what saving will do, and once saved what was done', () => {
    const alreadyIn = doubtful('one', {importedTransactionId: 'mine'});
    expect(answerWords(rows[0], undefined)).toBe('Not answered');
    expect(answerWords(rows[0], same)).toBe('Already in Wisp');
    expect(answerWords(rows[0], kept)).toBe('Add separately');
    expect(answerWords(alreadyIn, kept)).toBe('Keep both');
    expect(savedWords(rows[0], same)).toBe('Matched');
    expect(savedWords(rows[0], kept)).toBe('Added separately');
    expect(savedWords(alreadyIn, kept)).toBe('Kept both');
  });

  test('the days between two payments are counted from the one in the file', () => {
    expect(dayGap('2026-06-02', '2026-06-02')).toBe('same day');
    expect(dayGap('2026-06-03', '2026-06-02')).toBe('1 day later');
    expect(dayGap('2026-05-30', '2026-06-02')).toBe('3 days earlier');
    expect(dayGap(null, '2026-06-02')).toBeNull();
  });

  test('a saved match names its transaction, and says when that was deleted', () => {
    const decided = {id: 'one', bankAccountId: 'account', row: fileRow(payment)};
    expect(decidedWords({...decided, decision: 'duplicate', transaction: match})).toMatch(
      /^Matched to Example Shop on 2 Jun/,
    );
    expect(decidedWords({...decided, decision: 'duplicate', transaction: null})).toBe(
      'Matched to a transaction that was deleted since',
    );
    expect(decidedWords({...decided, decision: 'new', transaction: match})).toBe(
      'Kept as its own transaction',
    );
    expect(decidedWords({...decided, decision: 'new', transaction: null})).toBe(
      'Kept as its own transaction, deleted since',
    );
  });
});

test('rows a bank never sent are grouped biggest first, and a page of them ends inside a group', () => {
  const neverSent = (id: string, description: string): BankImportNeverSentRow => ({
    id,
    kind: 'not_in_bank',
    bankAccountId: 'account',
    row: fileRow({...payment, description}),
  });
  const groups = neverSentGroups([
    neverSent('1', 'Example Fee'),
    neverSent('2', 'Example Shop'),
    neverSent('3', 'example  shop'),
    neverSent('4', 'Example Shop'),
  ]);
  const shownAt = (count: number) =>
    firstRowsOf(groups, count).map(({group, rows}) => [group.label, rows.map(({id}) => id)]);
  expect(shownAt(2)).toEqual([['Example Shop', ['2', '3']]]);
  expect(shownAt(3)).toEqual([['Example Shop', ['2', '3', '4']]]);
  expect(shownAt(9)).toEqual([
    ['Example Shop', ['2', '3', '4']],
    ['Example Fee', ['1']],
  ]);
});

test('a row a bank never sent is named after its payee, and under a heading with that name by its description', () => {
  const neverSent = (id: string, counterpartyName: string | null): BankImportNeverSentRow => ({
    id,
    kind: 'not_in_bank',
    bankAccountId: 'account',
    row: {...fileRow({...payment, description: 'Card payment'}), counterpartyName},
  });
  const groups = neverSentGroups([
    neverSent('1', 'Example Shop'),
    neverSent('2', 'Example Market'),
    neverSent('3', null),
    neverSent('4', 'Example Pocket'),
    neverSent('5', 'Example Pocket'),
  ]);
  expect(
    groups.map((group) => [group.label, group.rows.map((row) => neverSentRowTitle(row, group))]),
  ).toEqual([
    ['Example Pocket', ['Card payment', 'Card payment']],
    ['Card payment', ['Card payment']],
    ['Example Market', ['Example Market']],
    ['Example Shop', ['Example Shop']],
  ]);
});

test('payees whose shown names end alike stay groups of their own while amounts are hidden', () => {
  hideAmounts(true);
  const neverSent = (id: string, description: string): BankImportNeverSentRow => ({
    id,
    kind: 'not_in_bank',
    bankAccountId: 'account',
    row: fileRow({...payment, description}),
  });
  const groups = neverSentGroups([
    neverSent('1', 'NL91ABNA0417164300'),
    neverSent('2', 'NL64INGB0000004300'),
  ]);
  hideAmounts(false);
  expect(groups.map(({label, rows}) => [label, rows.length])).toEqual([
    ['••4300', 1],
    ['••4300', 1],
  ]);
});
