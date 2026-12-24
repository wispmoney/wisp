import {cn} from '@/utils/cn';

export const SPENDING_ROW =
  'grid min-h-14 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-2';
export const SPENDING_LINK = cn(
  SPENDING_ROW,
  '-mx-2 w-auto rounded-md px-2 hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
);
