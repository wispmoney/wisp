import {expect, test} from 'vitest';

import {type ScopeNotes, heldBackNote} from '../../src/features/banking/utils/scope-notes';

const NOTES: ScopeNotes = {
  chosen: undefined,
  through: '2026-11-02',
  behind: ['Savings'],
  others: ['Current'],
  outOfDate: [],
};
const same = (id: string) => id;

test.each<[string, Partial<ScopeNotes>, string | undefined]>([
  ['one account', {}, 'Savings has no data after 2 Nov'],
  ['a day in an earlier year', {through: '2025-11-02'}, 'Savings has no data after 2 Nov 2025'],
  ['two accounts', {behind: ['Savings', 'Card']}, '2 accounts have no data after 2 Nov'],
  ['none', {behind: []}, undefined],
  ['every account equally', {others: []}, undefined],
])('names what holds a total back: %s', (_name, notes, words) => {
  expect(heldBackNote({...NOTES, ...notes}, same, '2026-11-12')).toBe(words);
});

test("an account's own details name what ends its line even when no account goes further", () => {
  const notes = {...NOTES, others: []};
  expect(heldBackNote(notes, same, '2026-11-12', {isOfOneAccount: true})).toBe(
    'Savings has no data after 2 Nov',
  );
});
