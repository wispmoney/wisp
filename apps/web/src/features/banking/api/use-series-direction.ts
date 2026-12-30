import type {RecurringSeriesDirection} from '@wisp/contracts';

import {allSeries} from '../utils/hidden-series';
import {useGetRecurringSeries} from './use-get-recurring-series';

export function useSeriesDirection(
  key: string | undefined,
  today: string,
): RecurringSeriesDirection {
  const {data} = useGetRecurringSeries(today, {enabled: key !== undefined});
  const series = data && allSeries(data).find((one) => one.key === key);
  return series?.direction ?? 'EXPENSE';
}
