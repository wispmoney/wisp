import type {LinkProps} from '@tanstack/react-router';
import type {LucideIcon} from 'lucide-react';

import type {BankTransactionSearchParams} from '@/features/banking/types/bank-transaction';
import {matchesWordStart} from '@/utils/text-search';

export type FoundPage = Pick<LinkProps, 'to'> & {
  search?: Pick<BankTransactionSearchParams, 'organize'>;
  label: string;
  icon: LucideIcon;
  isIn?: string;
  alsoFoundBy?: readonly string[];
};

export const findPages = (pages: readonly FoundPage[], query: string) =>
  query
    ? pages.filter(({label, alsoFoundBy = []}) =>
        [label, ...alsoFoundBy].some((words) => matchesWordStart(words, query)),
      )
    : [];
