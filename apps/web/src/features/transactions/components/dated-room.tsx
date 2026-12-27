import type {ComponentProps} from 'react';

import {FigureRoom} from '@/components/core/figure';
import {useAccountCurrency} from '@/hooks/use-current-account';
import {cn} from '@/utils/cn';
import {type FigureText, longestOf} from '@/utils/figure-text';
import {signedAmount} from '@/utils/format-currency';

const USUAL_AMOUNT = -1234;

export function DatedRoom({
  withYear,
  longest,
  className,
  ...props
}: ComponentProps<'div'> & {withYear: boolean; longest?: FigureText}) {
  const usual = {text: signedAmount(USUAL_AMOUNT, useAccountCurrency() ?? 'EUR')};
  return (
    <FigureRoom
      as='column'
      longest={longest ? longestOf([usual, longest]) : usual}
      className={cn(
        withYear ? '[--lead-width:var(--spacing-date-year)]' : '[--lead-width:var(--spacing-date)]',
        className,
      )}
      {...props}
    />
  );
}
