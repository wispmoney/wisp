import {BrokenPage} from '@/components/shared/layout/broken-page';
import {NotFound} from '@/components/shared/layout/not-found';
import {PAGE_SCROLLER} from '@/utils/page-scroller';

export const ROUTER_SETTINGS = {
  notFoundMode: 'root',
  defaultNotFoundComponent: NotFound,
  defaultErrorComponent: BrokenPage,
  scrollToTopSelectors: [PAGE_SCROLLER],
} as const;
