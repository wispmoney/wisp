import {REPORT_CUSTOM_PERIOD_MAX_DAYS} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {
  RANGE_PROBLEMS,
  daysIn,
  neighbour,
  periodAround,
  rangeProblem,
} from '../../src/features/banking/utils/report-period';
import {datedRangeLabel, daysAfter} from '../../src/utils/day-labels';

const span = ({from, to}: {from: string; to: string}) => `${from} ${to}`;

test('a week runs from Monday to Sunday, whatever day the month starts', () => {
  for (const day of ['2026-10-05', '2026-10-08', '2026-10-11'])
    expect(span(periodAround('week', day, 25))).toBe('2026-10-05 2026-10-11');
  expect(span(periodAround('week', '2027-01-01', 1))).toBe('2026-12-28 2027-01-03');
});

test("months, quarters and years are made of the owner's months", () => {
  expect(span(periodAround('month', '2026-02-14', 1))).toBe('2026-02-01 2026-02-28');
  expect(span(periodAround('quarter', '2026-02-14', 1))).toBe('2026-01-01 2026-03-31');
  expect(span(periodAround('year', '2026-02-14', 1))).toBe('2026-01-01 2026-12-31');

  expect(span(periodAround('month', '2026-10-24', 25))).toBe('2026-09-25 2026-10-24');
  expect(span(periodAround('month', '2026-10-25', 25))).toBe('2026-10-25 2026-11-24');
  expect(span(periodAround('quarter', '2026-01-10', 25))).toBe('2025-10-25 2026-01-24');
  expect(span(periodAround('year', '2026-01-10', 25))).toBe('2025-01-25 2026-01-24');
});

test('a month starting on day 31 starts on the last day of a shorter month', () => {
  expect(span(periodAround('month', '2026-02-27', 31))).toBe('2026-01-31 2026-02-27');
  expect(span(periodAround('month', '2026-02-28', 31))).toBe('2026-02-28 2026-03-30');
  expect(span(periodAround('month', '2028-02-29', 31))).toBe('2028-02-29 2028-03-30');
  expect(span(periodAround('month', '2026-03-31', 31))).toBe('2026-03-31 2026-04-29');
  expect(span(periodAround('quarter', '2026-05-01', 31))).toBe('2026-04-30 2026-07-30');
});

test('the previous and next period meet without a gap or a shared day', () => {
  for (const startDay of [1, 25, 31])
    for (const interval of ['week', 'month', 'quarter', 'year', 'custom'] as const) {
      let period =
        interval === 'custom'
          ? {from: '2026-02-03', to: '2026-02-12'}
          : periodAround(interval, '2026-02-15', startDay);
      for (let step = 0; step < 14; step += 1) {
        const next = neighbour(interval, period, 1, startDay);
        const where = `${interval} from day ${startDay}, ${span(period)}`;
        expect(next.from, where).toBe(daysAfter(period.to, 1));
        expect(neighbour(interval, next, -1, startDay), where).toEqual(period);
        if (interval === 'custom') expect(daysIn(next), where).toBe(10);
        period = next;
      }
    }
});

test('a chosen range is refused with the reason and the field to change', () => {
  const today = '2026-10-12';
  const problem = (from: string, to: string) => rangeProblem({from, to}, today);
  expect(problem('2026-10-12', '2026-10-31')).toBeNull();
  expect(problem('', '2026-10-01')).toEqual({field: 'from', text: RANGE_PROBLEMS.missing});
  expect(problem('2026-10-01', '')).toEqual({field: 'to', text: RANGE_PROBLEMS.missing});
  expect(problem('2026-10-13', '2026-10-31')).toEqual({
    field: 'from',
    text: RANGE_PROBLEMS.startsLater,
  });
  expect(problem('2026-10-05', '2026-10-04')).toEqual({
    field: 'to',
    text: RANGE_PROBLEMS.endsFirst,
  });
  for (const [from, to, field] of [
    ['20266-10-12', '2026-10-12', 'from'],
    ['12026-10-12', '12026-10-13', 'from'],
    ['2026-10-01', '20266-10-12', 'to'],
    ['2026-10-01', '122026-10-12', 'to'],
  ])
    expect(problem(from, to), `${from} ${to}`).toEqual({field, text: RANGE_PROBLEMS.longYear});
  const longest = daysAfter('2016-01-01', REPORT_CUSTOM_PERIOD_MAX_DAYS - 1);
  expect(problem('2016-01-01', longest)).toBeNull();
  expect(problem('2016-01-01', daysAfter(longest, 1))).toEqual({
    field: 'to',
    text: 'Choose at most 3,660 days.',
  });
});

test('a range names its year unless it is this one', () => {
  const today = '2026-10-12';
  expect(datedRangeLabel('2026-10-01', '2026-10-31', today)).toBe('1 – 31 Oct');
  expect(datedRangeLabel('2025-01-01', '2025-12-31', today)).toBe('1 Jan – 31 Dec 2025');
  expect(datedRangeLabel('2025-12-28', '2026-01-03', today)).toBe('28 Dec 2025 – 3 Jan 2026');
  expect(datedRangeLabel('2025-10-05', '2025-10-05', today)).toBe('5 Oct 2025');
});
