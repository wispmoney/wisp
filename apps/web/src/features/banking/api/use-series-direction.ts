import type {BankTransaction, RecurringSeriesDirection} from '@wisp/contracts';
import {useState} from 'react';

import {allSeries} from '../utils/hidden-series';
import {useGetRecurringSeries} from './use-get-recurring-series';

type Payments = {
  data: {pages: {transactions: BankTransaction[]}[]} | undefined;
  isPlaceholderData: boolean;
  isPending: boolean;
  fetchStatus: string;
};

export function useSeriesDirection(key: string | undefined, today: string, payments?: Payments) {
  const [known, setKnown] = useState<{key: string; direction: RecurringSeriesDirection}>();
  const lists = useGetRecurringSeries(today, {enabled: key !== undefined});
  const listed = lists.data && allSeries(lists.data).find((one) => one.key === key);
  const isPrevious = payments?.isPlaceholderData ?? false;
  const paid = isPrevious ? undefined : payments?.data?.pages[0]?.transactions[0];
  const read = listed?.direction ?? paid?.direction;
  if (key && read && (known?.key !== key || known.direction !== read))
    setKnown({key, direction: read});
  const direction = read ?? (known?.key === key ? known?.direction : undefined);
  const isReading =
    (lists.isPending && lists.fetchStatus === 'fetching') ||
    ((isPrevious || payments?.isPending) && payments?.fetchStatus === 'fetching');
  return {direction, isWaiting: direction === undefined && isReading === true};
}
