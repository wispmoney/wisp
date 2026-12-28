import type {ReportScope} from '@wisp/contracts';
import type {ReactNode} from 'react';

import type {ReadingDays} from './reading-days';
import {missingDaysNotes} from './scope-notes';

export type Uncompared =
  | 'waiting'
  | 'failed'
  | 'only-the-total'
  | 'too-little-history'
  | 'no-balance'
  | {missingDays: ReactNode}
  | {missingRate: string};

export function uncomparedIn(
  comparison: ReadingDays['comparison'],
  {missingDays}: Pick<ReportScope, 'missingDays'>,
  names: (id: string) => string,
): Uncompared | undefined {
  if (comparison === 'compared') return undefined;
  if (comparison !== 'missing-days') return 'too-little-history';
  return {missingDays: missingDaysNotes(missingDays, names)};
}
