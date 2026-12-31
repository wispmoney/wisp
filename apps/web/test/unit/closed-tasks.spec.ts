import type {ClosedTask, ClosedTaskRequest} from '@wisp/contracts';
import {describe, expect, test} from 'vitest';

import {isTaskClosed} from '../../src/features/banking/utils/closed-tasks';

const DAY_MS = 24 * 60 * 60 * 1000;
const CLOSED_AT = '2027-01-04T09:00:00.000Z';
const daysLater = (days: number) => Date.parse(CLOSED_AT) + days * DAY_MS;

const BANK = 'example-bank';
type OpenTask = Parameters<typeof isTaskClosed>[0];
const access = (status: 'ending' | 'ended', until: string | null) =>
  ({kind: 'bankAccess', bankConnectionId: BANK, status, until}) as const;
const failing = (lastSuccessfulSyncAt: string | null, bankConnectionId = BANK) =>
  ({kind: 'syncFailing', bankConnectionId, lastSuccessfulSyncAt}) as const;
const closedStatement = (coveredThrough: string | null) =>
  ({kind: 'statement', bankAccountId: 'example-account', coveredThrough}) as const;
const statement = (coveredThrough: string | null, importedAt = BEFORE) => ({
  ...closedStatement(coveredThrough),
  importedAt,
});
const uncategorized = (newestAt: string) => ({kind: 'uncategorized', newestAt}) as const;
const waiting = (until: string, last = until) => ({kind: 'waiting', until, last}) as const;

const JANUARY = '2027-01-09T12:00:00.000Z';
const APRIL = '2027-04-09T12:00:00.000Z';
const BEFORE = '2027-01-02T08:00:00.000Z';
const AFTER = '2027-01-06T08:00:00.000Z';

describe('a closed task', () => {
  test.each<[string, ClosedTaskRequest, OpenTask, number]>([
    ['access that ends at the same time', access('ending', JANUARY), access('ending', JANUARY), 4],
    ['access that ended at the same time', access('ended', JANUARY), access('ended', JANUARY), 400],
    [
      'access that ends at the same time, written without a fraction',
      access('ending', '2027-01-09T12:00:00Z'),
      access('ending', JANUARY),
      4,
    ],
    [
      'a sync failing since the same success, written without a fraction',
      failing('2027-01-02T08:00:00Z'),
      failing(BEFORE),
      400,
    ],
    ['a sync failing since the same success', failing(BEFORE), failing(BEFORE), 400],
    ['a sync that never worked', failing(null), failing(null), 400],
    ['a sync that worked since, within a day', failing(BEFORE), failing(AFTER), 0.99],
    ['the same old statement', closedStatement('2026-11-20'), statement('2026-11-20'), 400],
    ['a statement with fewer days', closedStatement('2026-11-20'), statement('2026-10-20'), 4],
    ['newer rows to categorize before 30 days', uncategorized(BEFORE), uncategorized(AFTER), 29.99],
    ['the same rows to categorize', uncategorized(BEFORE), uncategorized(BEFORE), 400],
    [
      'others waiting before 30 days',
      {kind: 'waiting', last: '2027-01-12'},
      waiting('2027-01-13'),
      29.99,
    ],
    [
      'some of the same still waiting',
      {kind: 'waiting', last: '2027-02-12'},
      waiting('2027-02-12', '2027-03-01'),
      30,
    ],
    ['Wisp on the Home Screen', {kind: 'homeScreen'}, {kind: 'homeScreen'}, 400],
  ])('stays closed: %s', (_case, closed, open, days) => {
    const closedTasks: ClosedTask[] = [{...closed, closedAt: CLOSED_AT}];
    expect(isTaskClosed(open, closedTasks, daysLater(days))).toBe(true);
  });

  test.each<[string, ClosedTaskRequest, OpenTask, number]>([
    ['access that has ended', access('ending', JANUARY), access('ended', JANUARY), 5],
    ['access that ends at another time', access('ending', JANUARY), access('ending', APRIL), 90],
    ['a sync that worked and failed again', failing(BEFORE), failing(AFTER), 1],
    ['a first sync that worked and then failed', failing(null), failing(AFTER), 3],
    [
      'a newer statement that is old too',
      closedStatement('2026-11-20'),
      statement('2027-01-20', AFTER),
      50,
    ],
    [
      'a file imported since, with no later day, that is old too',
      closedStatement('2026-11-20'),
      statement('2026-11-20', AFTER),
      50,
    ],
    ['a first statement that is old', closedStatement(null), statement('2027-01-20', AFTER), 50],
    ['newer rows to categorize after 30 days', uncategorized(BEFORE), uncategorized(AFTER), 30],
    [
      'rows to categorize newer by a fraction of a second',
      uncategorized('2027-01-02T08:00:00Z'),
      uncategorized('2027-01-02T08:00:00.500Z'),
      30,
    ],
    [
      'others waiting after 30 days',
      {kind: 'waiting', last: '2027-01-12'},
      waiting('2027-02-04'),
      30,
    ],
  ])('shows again: %s', (_case, closed, open, days) => {
    const closedTasks: ClosedTask[] = [{...closed, closedAt: CLOSED_AT}];
    expect(isTaskClosed(open, closedTasks, daysLater(days))).toBe(false);
  });

  test('says nothing about another task or another bank', () => {
    const closedTasks: ClosedTask[] = [{...failing(BEFORE), closedAt: CLOSED_AT}];
    expect(isTaskClosed(failing(BEFORE, 'other-bank'), closedTasks, daysLater(0))).toBe(false);
    expect(isTaskClosed(access('ended', null), closedTasks, daysLater(0))).toBe(false);
  });
});
