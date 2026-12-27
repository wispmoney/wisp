import {TextLink} from '@/components/core/button';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {chosenAccounts} from '@/features/banking/utils/spending-days';
import {useOpenerLinks} from '@/hooks/use-opener';

import type {ReportFigures} from './report-frame';

export function UncountedNote({
  figures: {pace, choice},
  part,
}: {
  figures: Pick<ReportFigures, 'pace' | 'choice'>;
  part: string;
}) {
  const linkFrom = useOpenerLinks(part);
  const through = pace?.scope.through;
  const missing = pace?.excluded.missingBaseAmount ?? 0;
  if (!pace || !through || missing === 0) return null;
  return (
    <div className='flex min-h-link items-center font-text text-delta text-ink-quiet'>
      <TextLink
        look='quiet'
        {...linkFrom('missing', {
          to: '/transactions',
          search: {
            ...periodDrill(pace.start, through),
            ...chosenAccounts(pace, choice.accounts),
            baseAmount: 'MISSING',
          },
        })}
      >
        {missing === 1
          ? '1 transaction not counted yet'
          : `${missing.toLocaleString()} transactions not counted yet`}
      </TextLink>
    </div>
  );
}
