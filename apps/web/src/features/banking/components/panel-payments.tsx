import type {MouseEvent} from 'react';

import {TextLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {FigureRoom} from '@/components/core/figure';
import {ListEnd} from '@/components/core/list-end';
import {PropertyGroup} from '@/components/core/property-row';
import {RowLink} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {loadFailureText} from '@/components/shared/load-failure';
import type {PageLink} from '@/hooks/use-opener';
import {countText} from '@/utils/count-label';

import {useListedAmounts} from '../api/use-listed-amounts';
import {FIRST_PANEL_ROWS, type PanelPaymentsRead} from '../api/use-panel-payments';
import {formatBankTransactionCompactDate} from '../utils/formatters';
import type {MainCurrency} from '../utils/transaction-lines';
import {PaymentMark} from './merchant-mark';
import {drawTransaction} from './transaction-drawing';

export function PanelPayments({
  title,
  noun,
  label,
  count,
  main,
  payments: {query, listed, more, failure},
  currentId,
  withoutRecurring,
  linkToAll,
  linkTo,
  onPress,
}: {
  title: string;
  noun: string;
  label: string;
  count: number;
  main: MainCurrency;
  payments: PanelPaymentsRead;
  currentId?: string;
  withoutRecurring?: boolean;
  linkToAll: PageLink;
  linkTo: (id: string) => PageLink;
  onPress?: (id: string, event: MouseEvent) => void;
}) {
  const pages = query.data?.pages;
  const total = pages?.[pages.length - 1]?.total ?? count;
  const {items, longest} = useListedAmounts(listed, main);
  const dateOf = ({id, date}: {id: string; date: string | null}) =>
    [formatBankTransactionCompactDate(date), id === currentId && 'This payment']
      .filter(Boolean)
      .join(' · ');
  return (
    <PropertyGroup
      title={title}
      action={<TextLink {...linkToAll}>All {countText(total)}</TextLink>}
    >
      {!query.data && !failure && (
        <div role='status' aria-label={`Loading ${noun}`}>
          <RowBones count={Math.min(FIRST_PANEL_ROWS, total)} />
        </div>
      )}
      {failure && <FailedLoad titleAs='h3' title={`Couldn't load ${noun}`} failure={failure} />}
      {query.data && (
        <>
          <FigureRoom as='column' longest={longest}>
            <ul aria-label={label} className='flex flex-col'>
              {items.map(({transaction, second}) => (
                <li
                  key={transaction.id}
                  data-transaction-id={transaction.id}
                  className='@container/rows min-h-row'
                >
                  <RowLink
                    look='list'
                    {...linkTo(transaction.id)}
                    selected={transaction.id === currentId || undefined}
                    onClick={(event) => onPress?.(transaction.id, event)}
                    leading={<PaymentMark transaction={transaction} />}
                    {...drawTransaction({
                      transaction,
                      account: null,
                      isAccountAwaited: false,
                      second,
                      dateInDetail: dateOf(transaction),
                      withoutRecurring,
                    })}
                  />
                </li>
              ))}
            </ul>
          </FigureRoom>
          <ListEnd
            pages={more}
            loaded={listed.length}
            noun={noun}
            failure={
              more.isFetchNextPageError
                ? loadFailureText(`Couldn't load more ${noun}`, more.error)
                : null
            }
          />
        </>
      )}
    </PropertyGroup>
  );
}
