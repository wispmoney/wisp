import type {LinkProps} from '@tanstack/react-router';
import type {LucideIcon} from 'lucide-react';

import {matchesWordStart} from '@/utils/text-search';

export type FoundPage = Pick<LinkProps, 'to' | 'search'> & {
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
