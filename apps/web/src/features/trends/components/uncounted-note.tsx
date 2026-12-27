import type {ReactNode} from 'react';

import {HoldRoom} from '@/components/core/hold-room';
import {MissingAmounts, MissingAmountsAtEnd} from '@/features/banking/components/missing-amounts';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {type TransactionsSearch, chosenAccounts} from '@/features/banking/utils/spending-days';
import {useOpenerLinks} from '@/hooks/use-opener';
import {missingAmountsLabel} from '@/utils/currency-names';

import type {ReportFigures} from './report-frame';

const LONGEST_NOTE = missingAmountsLabel(888, 'MWK');

export const NoteBesideLabel = ({children}: {children: ReactNode}) => (
  <div className='flex items-center text-right font-text text-meta'>
    <HoldRoom as='text' room={[LONGEST_NOTE]}>
      {children}
    </HoldRoom>
  </div>
);

export function UncountedLink({
  count,
  currency,
  search,
  part,
  endsList = false,
}: {
  count: number;
  currency: string | null;
  search: TransactionsSearch;
  part: string;
  endsList?: boolean;
}) {
  const linkFrom = useOpenerLinks(part);
  const Note = endsList ? MissingAmountsAtEnd : MissingAmounts;
  return (
    <Note
      {...{count, currency}}
      {...linkFrom('missing', {to: '/transactions', search: {...search, baseAmount: 'MISSING'}})}
    />
  );
}

export function UncountedNote({
  figures: {pace, choice},
  ...place
}: {
  figures: Pick<ReportFigures, 'pace' | 'choice'>;
  part: string;
  endsList?: boolean;
}) {
  const through = pace?.scope.through;
  if (!pace || !through) return null;
  return (
    <UncountedLink
      count={pace.excluded.missingBaseAmount}
      currency={pace.baseCurrency}
      search={{...periodDrill(pace.start, through), ...chosenAccounts(pace, choice.accounts)}}
      {...place}
    />
  );
}
