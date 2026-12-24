import {type ReactNode, useLayoutEffect, useRef, useState} from 'react';

import {PageSection} from '@/components/shared/page-section';
import {LoadErrorState} from '@/components/shared/state-message';

import {type RowsShown, insightsRows, rememberInsightsRows} from '../utils/remembered-rows';
import {SpendingList, SpendingListLoading} from './spending-rows';

export function PeriodList({
  title,
  remember,
  rowClassName = '',
  rows,
  failure,
}: {
  title: string;
  remember: RowsShown;
  rowClassName?: string;
  rows: ReactNode[] | undefined;
  failure: {error: unknown; retry: () => unknown} | undefined;
}) {
  const [remembered] = useState(insightsRows);
  const list = useRef<HTMLDivElement>(null);
  const count = rows?.length;
  useLayoutEffect(() => {
    if (count === undefined) return;
    const height = Math.round(list.current?.offsetHeight ?? 0);
    rememberInsightsRows({[remember]: count, [`${remember}Height`]: height});
  }, [count, remember]);

  if (rows?.length === 0) return null;
  if (!rows && !failure && remembered[remember] === 0) return null;
  const name = title.toLowerCase();
  return (
    <PageSection title={title}>
      {!rows && failure && (
        <LoadErrorState
          size='section'
          className='pt-2'
          title={`Couldn't load ${name}`}
          error={failure.error}
          onRetry={failure.retry}
        />
      )}
      {!rows && !failure && (
        <div
          className='overflow-hidden'
          style={{height: remembered[`${remember}Height`] || undefined}}
        >
          <SpendingListLoading
            count={remembered[remember]}
            columns={1}
            rowClassName={rowClassName}
            label={`Loading ${name}`}
          />
        </div>
      )}
      {rows && (
        <div ref={list}>
          <SpendingList columns={1}>{rows}</SpendingList>
        </div>
      )}
    </PageSection>
  );
}
