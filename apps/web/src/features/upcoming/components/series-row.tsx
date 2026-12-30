import type {RecurringSeriesLine} from '@wisp/contracts';
import {Check} from 'lucide-react';
import type {ReactNode} from 'react';

import {Row, type RowDetail} from '@/components/core/row';
import {SeriesMark} from '@/features/banking/components/merchant-mark';
import {withoutIbans} from '@/utils/account-numbers';
import {cn} from '@/utils/cn';

import type {Hint} from '../utils/price-hint';

export type SeriesRows = {
  openKey: string | null;
  onOpen: (key: string, button: HTMLButtonElement) => void;
};

const TONES = {
  attention: 'text-attention',
  negative: 'text-negative',
  positive: 'text-positive',
} as const;

export function SeriesRow({
  rows,
  series,
  amount,
  hint,
  look = 'usual',
  lit = false,
  onLight,
  action,
  ...detail
}: {
  rows: SeriesRows;
  series: RecurringSeriesLine;
  amount: string;
  hint?: Hint | null;
  look?: 'usual' | 'paid' | 'past';
  lit?: boolean;
  onLight?: (by: 'pointer' | 'focus', isLit: boolean) => void;
  action?: ReactNode;
} & RowDetail) {
  const isQuiet = look !== 'usual';
  return (
    <li
      data-series-key={series.key}
      onPointerEnter={({pointerType}) => {
        if (pointerType !== 'touch') onLight?.('pointer', true);
      }}
      onPointerLeave={() => onLight?.('pointer', false)}
      onFocus={({target}) => onLight?.('focus', target.matches(':focus-visible'))}
      onBlur={() => onLight?.('focus', false)}
      className='@container/rows relative min-h-row'
    >
      <Row
        data-opens={series.key}
        selected={rows.openKey === series.key}
        data-lit={onLight && lit}
        onClick={(event) => rows.onOpen(series.key, event.currentTarget)}
        leading={
          <span className='relative flex'>
            <SeriesMark series={series} />
            {look === 'paid' && (
              <span className='absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full bg-paper text-positive'>
                <Check aria-hidden className='size-3 icon-stroke-current' />
              </span>
            )}
          </span>
        }
        title={<span className={cn(isQuiet && 'text-ink-quiet')}>{withoutIbans(series.name)}</span>}
        {...detail}
        incoming={!isQuiet && series.direction === 'INCOME'}
        value={<span className={cn(isQuiet && 'text-ink-quiet')}>{amount}</span>}
        secondValue={hint && <span className={cn(hint.tone && TONES[hint.tone])}>{hint.text}</span>}
      />
      {action && (
        <div className='flex flex-wrap gap-x-5 pl-[calc(var(--spacing-mark)+var(--spacing-row-gap))]'>
          {action}
        </div>
      )}
    </li>
  );
}
