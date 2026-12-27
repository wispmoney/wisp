import {ChevronRight} from 'lucide-react';

import {LinkEnd, TextLink} from '@/components/core/button';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {type ShownPeriod, nameInSentence} from '@/features/banking/utils/shown-period';
import {useOpenerLinks} from '@/hooks/use-opener';

export function EveryTransaction({
  period,
  accounts,
}: {
  period: ShownPeriod;
  accounts: string[] | undefined;
}) {
  const linkFrom = useOpenerLinks('every');
  return (
    <p data-opener-part='every' className='font-text'>
      <TextLink
        {...linkFrom('every', {
          to: '/transactions',
          search: {
            ...periodDrill(period.start, period.end),
            ...(accounts && {bankAccountIds: accounts}),
          },
        })}
      >
        <span>
          Every transaction{nameInSentence(period)}
          <LinkEnd icon={<ChevronRight aria-hidden />}>{'\u2060'}</LinkEnd>
        </span>
      </TextLink>
    </p>
  );
}
