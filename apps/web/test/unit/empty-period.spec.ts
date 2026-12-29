import {describe, expect, test} from 'vitest';

import {emptyPeriod} from '@/features/banking/utils/empty-period';
import {shownPeriod} from '@/features/banking/utils/shown-period';

const CALENDAR = {today: '2026-12-28', startDay: 1};
const READ = {firstDate: '2025-12-11', lastCoveredDay: '2026-12-19', isKnown: false};
const NOW = {arrival: 'none'} as const;

const week = shownPeriod({interval: 'week', period: '2026-12-21'}, CALENDAR);
const past = (period: string) => shownPeriod({interval: 'month', period}, CALENDAR);

describe('a period without data', () => {
  test('after the last data names its last day and leads to the period that holds it', () => {
    const empty = emptyPeriod(READ, week, CALENDAR, NOW);
    expect(empty).toMatchObject({
      title: 'No data yet',
      detail: 'Your data ends on 19 December 2026.',
    });
    expect([empty?.goTo?.start, empty?.goTo?.end]).toEqual(['2026-12-14', '2026-12-20']);
  });

  test('before the first data names its first day and leads to the period that holds it', () => {
    const empty = emptyPeriod(READ, past('2019-03-01'), CALENDAR, NOW);
    expect(empty).toMatchObject({
      title: 'No data this far back',
      detail: 'Your data starts on 11 December 2025.',
    });
    expect(empty?.goTo?.start).toBe('2025-12-01');
  });

  test('between days with data says the days are missing, not that they are still to come', () => {
    expect(emptyPeriod(READ, past('2026-05-01'), CALENDAR, NOW)).toMatchObject({
      title: 'These days are missing',
      detail: 'Your bank or files gave Wisp no data for them.',
    });
  });

  test('chosen dates lead to a whole month', () => {
    const chosen = shownPeriod(
      {interval: 'custom', period: '2026-12-22', to: '2026-12-24'},
      CALENDAR,
    );
    expect(emptyPeriod(READ, chosen, CALENDAR, NOW)?.goTo?.start).toBe('2026-12-01');
  });

  test('whose last data lies in the period itself has no other period to lead to', () => {
    expect(emptyPeriod(READ, past('2026-12-01'), CALENDAR, NOW)?.goTo).toBeUndefined();
  });

  test('without any transaction tells apart waiting for a bank and having none', () => {
    const none = {firstDate: null, lastCoveredDay: null, isKnown: false};
    expect(emptyPeriod(none, week, CALENDAR, NOW)).toEqual({
      title: 'No transactions yet',
      detail: 'They appear here once an account has some.',
    });
    expect(
      emptyPeriod(none, week, CALENDAR, {arrival: 'awaited', appears: 'Your income appears'}),
    ).toEqual({
      title: 'No data yet',
      detail: 'Your income appears here once your transactions arrive.',
    });
  });

  test('while all accounts are hidden says so, whatever the period', () => {
    const none = {firstDate: null, lastCoveredDay: null, isKnown: false};
    for (const period of [week, past('2019-03-01')])
      expect(emptyPeriod(none, period, CALENDAR, {arrival: 'all-hidden'})).toEqual({
        title: 'All your accounts are hidden',
        detail: 'Show one to see its figures here.',
        isAllHidden: true,
      });
  });

  test('with transactions but no day known to be complete waits for the rest of them', () => {
    for (const arrival of ['awaited', 'none'] as const)
      expect(emptyPeriod({...READ, lastCoveredDay: null}, week, CALENDAR, {arrival})).toEqual({
        title: 'No data yet',
        detail: 'Your spending appears here once all your transactions have arrived.',
      });
  });

  test('with known figures is not empty, also when nothing was spent or nothing was paid yet', () => {
    const known = {...READ, isKnown: true};
    expect(emptyPeriod(known, week, CALENDAR, NOW)).toBeNull();
    expect(emptyPeriod(known, past('2025-11-01'), CALENDAR, NOW)).toBeNull();
  });
});
