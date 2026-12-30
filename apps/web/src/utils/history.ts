import {MAX_RANGE_PERIODS} from '@wisp/contracts';

export const HISTORY_YEARS = Math.min(
  MAX_RANGE_PERIODS.year,
  Math.floor(MAX_RANGE_PERIODS.month / 12),
);

export function historyFrom(today: string) {
  return `${Number(today.slice(0, 4)) - HISTORY_YEARS + 1}-01-01`;
}
