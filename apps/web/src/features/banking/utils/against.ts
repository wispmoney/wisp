import type {SpendingComparison} from '@wisp/contracts';
import type {ReactNode} from 'react';

export type Against = {
  value: SpendingComparison;
  name: string;
  title: string;
  choice?: ReactNode;
  widestChoice?: ReactNode;
  roundsSmallChanges?: boolean;
};

export const AGAINST_USUAL: Against = {value: 'usual', name: 'usual', title: 'Usual'};
