import type {RecurringChange, ScopedOneOffPurchases} from '@wisp/contracts';
import {ArrowDownRight, ArrowUpRight, ChevronRight, Repeat} from 'lucide-react';
import {useLayoutEffect, useRef} from 'react';

import {LinkEnd, TextLink} from '@/components/core/button';
import {MoneyWords} from '@/components/core/figure';
import {RowLink} from '@/components/core/row';
import {RowList} from '@/components/core/row-list';
import {ListSection} from '@/components/shared/list-section';
import {SeriesMark} from '@/features/banking/components/merchant-mark';
import {PriceChange} from '@/features/banking/components/price-change';
import {shortDate} from '@/features/banking/utils/account-freshness';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {
  formatAmount,
  newSeriesTitle,
  priceChangeWords,
} from '@/features/banking/utils/recurring-format';
import {TransactionLinks} from '@/features/transactions/components/transaction-links';
import {useOpenerLinks} from '@/hooks/use-opener';
import {formatMoney} from '@/utils/money';

import {LISTS} from '../utils/list-names';
import {rememberTrendsRows} from '../utils/remembered-rows';
import {type ShownPeriod, nameInSentence} from '../utils/shown-period';

const heightOf = (list: HTMLElement | null) => Math.round(list?.offsetHeight ?? 0);

export function OneOffPurchases({
  purchases,
  today,
}: Pick<ScopedOneOffPurchases, 'purchases'> & {today: string}) {
  const linkFrom = useOpenerLinks('oneOffs');
  const list = useRef<HTMLUListElement>(null);
  const count = purchases.length;
  useLayoutEffect(() => {
    rememberTrendsRows({oneOffs: count, oneOffsHeight: heightOf(list.current)});
  }, [count]);
  if (count === 0) return null;
  return (
    <ListSection title={LISTS.oneOffs} part='oneOffs'>
      <TransactionLinks
        ref={list}
        transactions={purchases}
        today={today}
        linkTo={(id) => linkFrom(id, {to: '/transactions', search: {transactionId: id}})}
      />
    </ListSection>
  );
}

export function RecurringChanges({changes, now}: {changes: RecurringChange[]; now: number}) {
  const linkFrom = useOpenerLinks('changes');
  const list = useRef<HTMLUListElement>(null);
  const count = changes.length;
  useLayoutEffect(() => {
    rememberTrendsRows({changes: count, changesHeight: heightOf(list.current)});
  }, [count]);
  if (count === 0) return null;
  return (
    <ListSection title={LISTS.changes} part='changes'>
      <RowList ref={list} columns={2}>
        {changes.map((change) => {
          const {key} = change.series;
          const name = `${change.kind}-${key}`;
          return (
            <li key={name}>
              <RowLink
                {...linkFrom(name, {to: '/upcoming', search: {series: key}})}
                leading={<SeriesMark series={change.series} />}
                {...drawChange(change, now)}
              />
            </li>
          );
        })}
      </RowList>
    </ListSection>
  );
}

function drawChange(change: RecurringChange, now: number) {
  const {series, amount} = change;
  if (change.kind === 'NEW_SERIES')
    return {
      title: newSeriesTitle(series.name),
      detail: (
        <MoneyWords size='detail'>
          {`${formatAmount({...series, typicalAmount: amount})} · first on ${shortDate(change.firstDate, now)}`}
        </MoneyWords>
      ),
      icon: <Repeat />,
    };
  const rose = Number(change.priceChange.amount) > 0;
  return {
    title: <PriceChange {...priceChangeWords(series, change.priceChange)} />,
    detail: (
      <MoneyWords size='detail'>
        {`${formatMoney(amount, series.currency)} since ${shortDate(change.priceChange.since, now)}`}
      </MoneyWords>
    ),
    icon: rose ? <ArrowUpRight /> : <ArrowDownRight />,
    iconTone: rose ? 'attention' : 'positive',
  } as const;
}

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
