import {expect, test} from 'vitest';

import {spendingDays} from '../../src/features/banking/utils/spending-days';
import {april} from '../data/spending-pace.data';

test('a finished period’s last day is compared with whole periods, and its earlier days with the same day', () => {
  for (const [against, whole] of [
    ['usual', 4_500],
    ['previous', 13_000],
  ] as const) {
    const {days, counted} = spendingDays(april(30), {against, today: '2026-05-01'});
    expect(counted?.compared).toBe(whole);
    expect(days[28].compared).toBe(2_900);
  }
});

test('a period that still runs or whose data stops early is compared with the same day', () => {
  const comparedAtEnd = (through: number, today: string) =>
    spendingDays(april(through), {against: 'previous', today}).counted?.compared;
  expect(comparedAtEnd(30, '2026-04-30')).toBe(3_000);
  expect(comparedAtEnd(29, '2026-05-01')).toBe(2_900);
});
