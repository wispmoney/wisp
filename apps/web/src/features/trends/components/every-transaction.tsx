import {ChevronRight} from 'lucide-react';

import {LinkEnd, TextLink} from '@/components/core/button';
import {HoldRoom} from '@/components/core/hold-room';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {
  type ShownPeriod,
  longestNames,
  nameInSentence,
} from '@/features/banking/utils/shown-period';
import {useOpenerLinks} from '@/hooks/use-opener';

const sentence = (inPeriod: string) => (
  <span>
    Every transaction{inPeriod}
    <LinkEnd icon={<ChevronRight aria-hidden />}>{'\u2060'}</LinkEnd>
  </span>
);

export function EveryTransaction({
  period,
  today,
  accounts,
}: {
  period: ShownPeriod;
  today: string;
  accounts: string[] | undefined;
}) {
  const linkFrom = useOpenerLinks('every');
  return (
    <div data-opener-part='every' className='font-text'>
      <TextLink
        {...linkFrom('every', {
          to: '/transactions',
          search: {
            ...periodDrill(period.start, period.end),
            ...(accounts && {bankAccountIds: accounts}),
          },
        })}
      >
        <HoldRoom room={longestNames(period, nameInSentence, today).map(sentence)}>
          {sentence(nameInSentence(period))}
        </HoldRoom>
      </TextLink>
    </div>
  );
}
