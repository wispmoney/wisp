import {TextLink} from '@/components/core/button';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {type TransactionsSearch, chosenAccounts} from '@/features/banking/utils/spending-days';
import {useOpenerLinks} from '@/hooks/use-opener';

import type {ReportFigures} from './report-frame';

export function UncountedLink({
  missing,
  search,
  part,
}: {
  missing: number;
  search: TransactionsSearch;
  part: string;
}) {
  const linkFrom = useOpenerLinks(part);
  if (missing === 0) return null;
  return (
    <div className='flex min-h-link items-center font-text text-delta text-ink-quiet'>
      <TextLink
        look='quiet'
        {...linkFrom('missing', {to: '/transactions', search: {...search, baseAmount: 'MISSING'}})}
      >
        {missing === 1
          ? '1 transaction not counted yet'
          : `${missing.toLocaleString()} transactions not counted yet`}
      </TextLink>
    </div>
  );
}

export function UncountedNote({
  figures: {pace, choice},
  part,
}: {
  figures: Pick<ReportFigures, 'pace' | 'choice'>;
  part: string;
}) {
  const through = pace?.scope.through;
  if (!pace || !through) return null;
  const search = {...periodDrill(pace.start, through), ...chosenAccounts(pace, choice.accounts)};
  return <UncountedLink missing={pace.excluded.missingBaseAmount} {...{search, part}} />;
}
