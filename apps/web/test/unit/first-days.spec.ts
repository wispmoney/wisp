import {expect, test} from 'vitest';

import {isInFirstDays} from '@/utils/first-days';

test.each([
  {startDay: 1, first: '2026-11-01', last: '2026-11-07', after: '2026-11-08', before: '2026-10-31'},
  {
    startDay: 25,
    first: '2026-10-25',
    last: '2026-10-31',
    after: '2026-11-01',
    before: '2026-10-24',
  },
  {
    startDay: 31,
    first: '2026-02-28',
    last: '2026-03-06',
    after: '2026-03-07',
    before: '2026-02-27',
  },
  {
    startDay: 29,
    first: '2028-02-29',
    last: '2028-03-06',
    after: '2028-03-07',
    before: '2028-02-28',
  },
])(
  'a month from day $startDay has its first 7 days from $first to $last',
  ({startDay, first, last, after, before}) => {
    const isIn = (day: string) => isInFirstDays(day, startDay);
    expect([before, first, last, after].map(isIn)).toEqual([false, true, true, false]);
  },
);
