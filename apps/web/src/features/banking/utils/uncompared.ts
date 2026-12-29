import type {ReportScope} from '@wisp/contracts';

import type {ReadingDays} from './reading-days';
import type {MissingRuns} from './scope-notes';

export type Uncompared =
  | 'waiting'
  | 'failed'
  | 'only-the-total'
  | 'too-little-history'
  | 'no-balance'
  | {missingDays: MissingRuns; on?: string; opens?: boolean}
  | {missingRate: string};

export function uncomparedIn(
  comparison: ReadingDays['comparison'],
  {missingDays}: Pick<ReportScope, 'missingDays'>,
): Uncompared | undefined {
  if (comparison === 'compared') return undefined;
  if (comparison !== 'missing-days') return 'too-little-history';
  return {missingDays};
}
