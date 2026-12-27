import type {LinkComponentProps} from '@tanstack/react-router';

import {InlineLink} from '@/components/core/button';
import {missingAmountsLabel} from '@/utils/currency-names';

type MissingAmountsProps = Omit<LinkComponentProps<'a'>, 'children' | 'disabled'> & {
  count: number;
  currency: string | null;
};

export function MissingAmounts({count, currency, ...link}: MissingAmountsProps) {
  if (!currency || count === 0) return null;
  return (
    <InlineLink look='note' {...link}>
      {missingAmountsLabel(count, currency)}
    </InlineLink>
  );
}

export function MissingAmountsAtEnd(props: MissingAmountsProps) {
  return (
    <div className='pt-3 text-center font-text text-meta empty:hidden'>
      <MissingAmounts {...props} />
    </div>
  );
}
