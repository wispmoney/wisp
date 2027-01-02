import {describe, expect, test} from 'vitest';

import {balanceStarts, startedIn} from '../../src/features/banking/utils/balance-starts';

type Start = [from: string, opensWithMoney: boolean] | null;

const accountsOf = (starts: Record<string, Start>) =>
  Object.entries(starts).map(([bankAccountId, start]) => ({
    bankAccountId,
    balance: start && {from: start[0], opensWithMoney: start[1]},
  }));
const named = (starts: Record<string, Start>, start: string, end: string, chosen?: string[]) =>
  startedIn(balanceStarts(accountsOf(starts), chosen), {start, end}).map(
    ({bankAccountId, coveredFrom}) => [bankAccountId, coveredFrom],
  );

const EVERYDAY: Start = ['2024-11-04', false];

describe('the accounts a balance line says count from a later date', () => {
  test.each<[string, Record<string, Start>, [string, string], string[][]]>([
    [
      'an account added in the first month of a monthly line',
      {everyday: EVERYDAY, savings: ['2026-01-10', true]},
      ['2026-01-01', '2026-12-31'],
      [['savings', '2026-01-10']],
    ],
    [
      'an account added in the first week of a weekly line',
      {everyday: EVERYDAY, savings: ['2026-10-02', true]},
      ['2026-10-01', '2026-12-31'],
      [['savings', '2026-10-02']],
    ],
    [
      'an account added on the last day shown',
      {everyday: EVERYDAY, savings: ['2026-12-31', true]},
      ['2026-12-01', '2026-12-31'],
      [['savings', '2026-12-31']],
    ],
    [
      'several accounts, the earliest first',
      {card: ['2026-12-20', true], everyday: EVERYDAY, savings: ['2026-12-10', true]},
      ['2026-12-01', '2026-12-31'],
      [
        ['savings', '2026-12-10'],
        ['card', '2026-12-20'],
      ],
    ],
    [
      'none for an account that started at zero or has no balance',
      {everyday: EVERYDAY, savings: ['2026-12-10', false], card: null},
      ['2026-12-01', '2026-12-31'],
      [],
    ],
    [
      'none on the first day shown, before it or after the last one',
      {
        everyday: EVERYDAY,
        savings: ['2026-12-01', true],
        card: ['2026-11-30', true],
        joint: ['2027-01-01', true],
      },
      ['2026-12-01', '2026-12-31'],
      [],
    ],
    [
      'none when every account starts on the same day',
      {everyday: ['2026-12-10', true], savings: ['2026-12-10', true]},
      ['2026-12-01', '2026-12-31'],
      [],
    ],
  ])('%s', (_when, starts, [start, end], expected) => {
    expect(named(starts, start, end)).toEqual(expected);
  });

  test('only among the chosen accounts', () => {
    const starts = {
      everyday: EVERYDAY,
      savings: ['2026-12-10', true] as Start,
      card: ['2026-12-20', true] as Start,
    };
    const december = ['2026-12-01', '2026-12-31'] as const;
    expect(named(starts, ...december, ['savings'])).toEqual([]);
    expect(named(starts, ...december, ['savings', 'card'])).toEqual([['card', '2026-12-20']]);
  });
});
