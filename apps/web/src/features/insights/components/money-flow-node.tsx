import {Link} from '@tanstack/react-router';
import type {ComponentProps, ReactNode} from 'react';

import {useHasMissingBaseAmounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {sourceDrill} from '@/features/dashboard/utils/drill-links';

import type {InsightsSearch} from '../types/insights-search';
import type {MoneyFlowNode} from '../utils/money-flow';
import type {SpendingPeriod} from '../utils/spending-period';

export type FlowLinks = {
  /** The period drawn, which every link opens. */
  period: SpendingPeriod;
  compare: InsightsSearch['compare'];
};

export function NodeLink({
  node: {source, category},
  links: {period, compare},
  children,
  ...props
}: {
  node: MoneyFlowNode;
  links: FlowLinks;
  children: ReactNode;
} & Pick<
  ComponentProps<'a'>,
  'className' | 'style' | 'onPointerEnter' | 'onPointerLeave' | 'onFocus' | 'onBlur'
>) {
  const missingBaseAmounts = useHasMissingBaseAmounts();
  if (source)
    return (
      <Link
        to='/transactions'
        search={sourceDrill(source, period.start, period.end, missingBaseAmounts)}
        {...props}
      >
        {children}
      </Link>
    );
  if (category)
    return (
      <Link
        to='/insights/categories/$category'
        params={{category}}
        search={{
          period: period.interval === 'year' ? Number(period.at) : period.at,
          compare,
          tab: 'cash',
        }}
        {...props}
      >
        {children}
      </Link>
    );
  return <span {...props}>{children}</span>;
}
