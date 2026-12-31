import {cn} from '@/utils/cn';

import {FIELD_LARGE, FIELD_LOOK} from './field';

export const SELECT_FIELD = cn(
  FIELD_LOOK,
  'hit-area press focus-inside group/select flex min-h-field w-full gap-2.5 text-left text-field text-ink disabled:opacity-50',
  '[&_svg]:size-field-glyph [&_svg]:shrink-0 [&_svg]:icon-stroke',
);
export const SELECT_BAR = cn(SELECT_FIELD, FIELD_LARGE);
