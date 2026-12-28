import type {Ref} from 'react';

import {TextBone} from '@/components/shared/loading';
import {useIsOutline} from '@/components/shared/use-outline';
import type {Money} from '@/features/banking/utils/account-groups';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {headlineFigure} from '../utils/account-labels';
import {type BalanceRange, NOTE, longest} from '../utils/balance-range';
import {useBalanceView} from './use-balance-view';

export function TotalSection({
  total,
  range,
  onRange,
  figureRef,
}: {
  total: Money | null | undefined;
  range: BalanceRange;
  onRange: (range: BalanceRange) => void;
  figureRef?: Ref<HTMLParagraphElement>;
}) {
  const view = useBalanceView({range, onRange, waiting: total === undefined});
  const loads = !useIsOutline() && (total === undefined || view.noteLoading);
  const today = total && formatCurrency(total.amount, total.currency);
  const figure = view.shownFigure ?? today;
  const widest = longest([today ?? '', ...view.figures]);
  return (
    <section aria-label='Total balance' aria-busy={loads || undefined} data-testid='accounts-total'>
      <div className='flex flex-wrap items-start justify-between gap-x-4 gap-y-2'>
        <div className='min-w-0'>
          <p className='text-body-small text-muted-foreground'>Across all accounts</p>
          {total === undefined && !view.shownFigure && <FigurePlaceholder />}
          {figure && (
            <div className='mt-1 grid'>
              <p
                ref={figureRef}
                className={cn(headlineFigure(widest), '[grid-area:1/1]')}
                data-testid='accounts-total-figure'
              >
                {figure}
              </p>
              <span
                aria-hidden='true'
                data-widest={widest}
                className={cn(
                  headlineFigure(widest),
                  'invisible [grid-area:1/1] after:content-[attr(data-widest)]',
                )}
              />
            </div>
          )}
        </div>
        <div className='ml-auto'>{view.picker}</div>
      </div>
      {view.note ? (
        <p className={cn(NOTE, 'mt-1')} data-testid='balance-change'>
          {view.note}
        </p>
      ) : (
        view.noteLoading && <NotePlaceholder />
      )}
      {view.line}
    </section>
  );
}

function FigurePlaceholder() {
  const typical = formatCurrency(1000, 'EUR');
  return (
    <p
      aria-hidden='true'
      className={cn(headlineFigure(typical), 'relative mt-1 max-w-full overflow-hidden')}
    >
      <span className='invisible'>{typical}</span>
      <TextBone className='absolute inset-x-0 inset-y-1 h-auto' />
    </p>
  );
}

function NotePlaceholder() {
  return (
    <p aria-hidden='true' className={cn(NOTE, 'mt-1')}>
      <span className='min-w-0'>
        <TextBone className='w-[12em]' />
      </span>
    </p>
  );
}
