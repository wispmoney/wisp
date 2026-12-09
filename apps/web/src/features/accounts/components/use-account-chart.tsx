import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {type BalanceRange, NOTE, longest} from '../utils/balance-range';
import {type ChartAccount, useBalanceView} from './use-balance-view';

/** The account panel's balance line, with the headline it takes over while a point is shown. */
export function useAccountChart({
  account,
  coveredThrough,
  range,
  onRange,
}: {
  account: ChartAccount;
  coveredThrough?: string | null;
  range: BalanceRange;
  onRange: (range: BalanceRange) => void;
}) {
  const view = useBalanceView({range, onRange, account, coveredThrough});
  const chart: ReactNode = (
    <div>
      {/* The line under the note wraps rather than pushing the range picker off its row. */}
      <div className='flex items-start justify-between gap-3'>
        <p className={cn(NOTE, 'min-w-0 flex-1 self-center')} data-testid='balance-change'>
          {view.note}
        </p>
        {view.picker}
      </div>
      {view.line}
    </div>
  );
  return {figure: view.shownFigure, longest: longest(view.figures), chart};
}
