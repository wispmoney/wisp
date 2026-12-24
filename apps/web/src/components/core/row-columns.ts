import {cn} from '@/utils/cn';

const PLAIN = 'grid-cols-[minmax(0,1fr)_max-content]';
const LEAD_PLAIN = 'grid-cols-[max-content_minmax(0,1fr)_max-content]';

export const NARROW_ROWS_WITH_SECOND_VALUES = '[--dated-row:var(--spacing-tall-row)]';

export const COLUMNS = {
  plain: PLAIN,
  cells: cn(
    PLAIN,
    'wide:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_max(var(--spacing-amount-narrow),var(--figure-column,0px))]',
    'roomy:grid-cols-[minmax(0,1.32fr)_minmax(0,1.1fr)_minmax(0,0.55fr)_max(var(--spacing-amount),var(--figure-column,0px))]',
  ),
};

export const LEAD_COLUMNS = {
  plain: LEAD_PLAIN,
  cells: cn(
    LEAD_PLAIN,
    'wide:grid-cols-[max-content_minmax(0,1.25fr)_minmax(0,1fr)_max(var(--spacing-amount-narrow),var(--figure-column,0px))]',
    'roomy:grid-cols-[max-content_minmax(0,1.32fr)_minmax(0,1.1fr)_minmax(0,0.55fr)_max(var(--spacing-amount),var(--figure-column,0px))]',
  ),
};
