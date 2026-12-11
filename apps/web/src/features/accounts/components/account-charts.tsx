import {TextBone} from '@/features/dashboard/components/loading';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import type {Money} from '../utils/account-groups';
import {headlineFigure} from '../utils/account-labels';
import {type BalanceRange, NOTE, longest} from '../utils/balance-range';
import {useBalanceView} from './use-balance-view';

export function TotalSection({
  total,
  range,
  onRange,
}: {
  total: Money | null;
  range: BalanceRange;
  onRange: (range: BalanceRange) => void;
}) {
  const view = useBalanceView({range, onRange});
  const today = total && formatCurrency(total.amount, total.currency);
  const figure = view.shownFigure ?? today;
  const widest = longest([today ?? '', ...view.figures]);
  return (
    <section aria-label='Total balance' data-testid='accounts-total'>
      {/*
       * The range picker sits on the figure's row while the widest figure the line can show fits beside it, and moves
       * under it otherwise; the hidden widest figure holds that width, so scrubbing never moves the picker.
       */}
      <div className='flex flex-wrap items-start justify-between gap-x-4 gap-y-2'>
        <div className='min-w-0'>
          <p className='text-body-small text-muted-foreground'>Across all accounts</p>
          {/* Mixed currencies add up only in the reporting currency, and only with every conversion. */}
          {figure && (
            <div className='mt-1 grid'>
              <p
                className={cn(headlineFigure(widest), '[grid-area:1/1]')}
                data-testid='accounts-total-figure'
              >
                {figure}
              </p>
              {/* Drawn as generated content, so the page's text holds the figure once. */}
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

/** The note's line while the balance line loads, so the line under it doesn't move when the note arrives. */
export function NotePlaceholder() {
  return (
    <p aria-hidden='true' className={cn(NOTE, 'mt-1')}>
      <span>
        <TextBone className='w-[12em]' />
      </span>
    </p>
  );
}
