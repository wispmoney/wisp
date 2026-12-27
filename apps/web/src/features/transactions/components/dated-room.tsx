import type {ComponentProps} from 'react';

import {FigureRoom} from '@/components/core/figure';
import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {cn} from '@/utils/cn';
import {type FigureText, longestOf} from '@/utils/figure-text';

import {signedAmount} from '../utils/lines';

const USUAL_AMOUNT = -1234;

export function DatedRoom({
  withYear,
  longest,
  className,
  ...props
}: Omit<ComponentProps<'div'>, 'ref'> & {withYear: boolean; longest?: FigureText}) {
  const currency = useReportingCurrency().data?.currency ?? 'EUR';
  const usual = {text: signedAmount(USUAL_AMOUNT, currency)};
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
