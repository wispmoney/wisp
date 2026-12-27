import {ChevronRight} from 'lucide-react';

import {LinkEnd, TextLink} from '@/components/core/button';
import {BandMessage} from '@/components/shared/band-message';
import {type ShownPeriod, calendarPeriodOf} from '@/features/banking/utils/shown-period';
import {formatMonth} from '@/utils/month';

import type {TrendsSearch} from '../types/trends-search';
import {spendingComparison, spendingPeriod} from '../utils/spending-period';
import {cashFlowSearch} from '../utils/trends-links';
import {CashFlowTab} from './cash-flow-tab';

export function CashFlowReport({
  period,
  today,
  accounts,
  compare,
  onChange,
}: {
  period: ShownPeriod;
  today: string;
  accounts: string[] | undefined;
  compare: TrendsSearch['compare'];
  onChange: (next: Partial<TrendsSearch>) => void;
}) {
  const at = calendarPeriodOf(period);
  if (at === null || accounts) {
    const month = (period.end < today ? period.end : today).slice(0, 7);
    const around = period.interval === 'year' ? Number(period.start.slice(0, 4)) : month;
    const offered = at ?? around;
    return (
      <div className='pt-6'>
        <BandMessage
          title='No cash flow for this choice yet'
          after={
            <p className='mt-1.5'>
              <TextLink to='/trends' search={cashFlowSearch(offered)}>
                <span>
                  Show {typeof offered === 'number' ? offered : formatMonth(offered)} for all{' '}
                  <LinkEnd icon={<ChevronRight aria-hidden />}>accounts</LinkEnd>
                </span>
              </TextLink>
            </p>
          }
        >
          Cash flow shows whole calendar months and years, for all accounts.
        </BandMessage>
      </div>
    );
  }
  const shown = spendingPeriod(at, today);
  return (
    <div className='grid grid-cols-1 gap-6 pt-4'>
      <CashFlowTab
        period={shown}
        comparison={spendingComparison(compare, shown)}
        compare={compare}
        onCompare={(next) => onChange({compare: next === 'usual' ? undefined : next})}
        today={today}
      />
    </div>
  );
}
