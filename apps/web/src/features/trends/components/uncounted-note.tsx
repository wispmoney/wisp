import {MissingAmounts, MissingAmountsAtEnd} from '@/features/banking/components/missing-amounts';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {chosenAccounts} from '@/features/banking/utils/spending-days';
import {useOpenerLinks} from '@/hooks/use-opener';

import type {ReportFigures} from './report-frame';

export function UncountedNote({
  figures: {pace, choice},
  part,
  endsList = false,
}: {
  figures: Pick<ReportFigures, 'pace' | 'choice'>;
  part: string;
  endsList?: boolean;
}) {
  const linkFrom = useOpenerLinks(part);
  const through = pace?.scope.through;
  if (!pace || !through) return null;
  const Note = endsList ? MissingAmountsAtEnd : MissingAmounts;
  return (
    <Note
      count={pace.excluded.missingBaseAmount}
      currency={pace.baseCurrency}
      {...linkFrom('missing', {
        to: '/transactions',
        search: {
          ...periodDrill(pace.start, through),
          ...chosenAccounts(pace, choice.accounts),
          baseAmount: 'MISSING',
        },
      })}
    />
  );
}
