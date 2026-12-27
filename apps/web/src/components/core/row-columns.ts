import {cn} from '@/utils/cn';

export const ROW_ROOM = 'py-1.5';
export const FOLDED_ROOM = 'folded-row:py-1';
export const CELLS_ROW = 'wide:min-h-cells-row';
export const WAY_ROOM = 'min-h-way py-3.25';

export const LIST_COLUMNS = {
  1: 'grid grid-cols-1',
  2: 'grid grid-cols-1 @xl:grid-cols-2 @xl:gap-x-10',
} as const;

const PLAIN = 'grid-cols-[minmax(0,1fr)_max-content]';
const LEAD_PLAIN = 'grid-cols-[max-content_minmax(0,1fr)_max-content]';

export const COLUMNS = {
  plain: PLAIN,
  cells: cn(
    PLAIN,
    'wide:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_max(var(--spacing-amount-narrow),var(--figure-column,0px))]',
    'roomy:grid-cols-[minmax(0,1.32fr)_minmax(0,1.1fr)_minmax(0,0.55fr)_max(var(--spacing-amount),var(--figure-column,0px))]',
  ),
};

const DATED =
  'wide:dated-columns wide:[--amount-room:var(--spacing-amount-narrow)] roomy:[--amount-room:var(--spacing-amount)]';

export const LEAD_COLUMNS = {
  plain: LEAD_PLAIN,
  cell: cn(
    LEAD_PLAIN,
    DATED,
    'wide:grid-cols-[max-content_minmax(0,1.25fr)_minmax(var(--category-column),1fr)_var(--amount-column)]',
  ),
  cells: cn(
    LEAD_PLAIN,
    DATED,
    'wide:grid-cols-[max-content_minmax(0,1.32fr)_minmax(var(--category-column),1.1fr)_var(--account-column)_var(--amount-column)]',
  ),
};
