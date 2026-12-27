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

export const NARROW = {
  row: cn(
    '[--row-inset:calc(var(--spacing-mark)+var(--spacing-row-gap))] [--figure-beside:var(--row-inset)]',
    'folded-row:flex folded-row:flex-wrap folded-row:content-center folded-row:items-baseline folded-row:gap-y-0 folded-row:pl-(--row-inset)',
    FOLDED_ROOM,
    'folded-row:after:order-2 folded-row:after:basis-full',
  ),
  text: 'folded-row:contents',
  mark: 'folded-row:*:first:absolute folded-row:*:first:top-1/2 folded-row:*:first:left-0 folded-row:*:first:grid folded-row:*:first:-translate-y-1/2',
  title:
    'folded-row:flex-1 folded-row:basis-title-room folded-row:has-data-pending:basis-title-room-pending',
  value: 'folded-row:order-1 folded-row:ml-auto',
  values: 'folded-row:contents',
  secondValue: 'folded-row:order-5 folded-row:mt-0 folded-row:ml-auto',
  wholeSecondValue:
    'mt-0.75 min-w-0 folded-row:order-5 folded-row:flex-[1_1_auto] folded-row:text-right',
  secondValueUnderValue:
    'folded-row:order-1 folded-row:mt-0 folded-row:basis-full folded-row:text-right',
  lead: 'folded-row:order-3',
  detail: 'folded-row:order-4 folded-row:min-w-0',
  detailTakesRoom: 'folded-row:flex-1',
  afterLead: 'folded-row:ml-[calc(var(--spacing-soft-gap)-var(--spacing-row-gap))]',
};
