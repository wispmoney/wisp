import type {ReportScope} from '@wisp/contracts';

import type {ReadingDays} from './reading-days';
import {type MissingRuns, type PartlyCovered, joinedInside} from './scope-notes';

export type Uncompared =
  | 'waiting'
  | 'failed'
  | 'only-the-total'
  | 'too-little-history'
  | 'no-balance'
  | (PartlyCovered & {missingDays: MissingRuns; opens?: boolean})
  | {missingRate: string};

export function uncomparedIn(
  comparison: ReadingDays['comparison'],
  scope: ReportScope,
): Uncompared | undefined {
  if (comparison === 'compared') return undefined;
  if (comparison !== 'missing-days') return 'too-little-history';
  return {missingDays: scope.missingDays, newAccounts: joinedInside(scope)};
}
