import type {RecurringSeries} from '@wisp/contracts';
import {Check} from 'lucide-react';
import {type ReactNode, useLayoutEffect, useRef, useState} from 'react';

import {Row} from '@/components/core/row';
import {SeriesMark} from '@/features/banking/components/merchant-mark';
import {cn} from '@/utils/cn';

import type {Hint} from '../utils/price-hint';

export type SeriesRows = {
  openKey: string | null;
  onOpen: (key: string, button: HTMLButtonElement) => void;
};

const TONES = {attention: 'text-attention', positive: 'text-positive'} as const;

function RoomFor({texts, onFits}: {texts: string[]; onFits: (fits: boolean) => void}) {
  const room = useRef<HTMLSpanElement>(null);
  const key = texts.join('\n');
  useLayoutEffect(() => {
    const element = room.current!;
    const line = element.firstElementChild!;
    const measure = () =>
      onFits(line.getBoundingClientRect().width <= element.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    for (const watched of [element, line]) observer.observe(watched);
    return () => {
      observer.disconnect();
      onFits(true);
    };
  }, [key, onFits]);
  return (
    <span
      aria-hidden
      className='invisible absolute inset-x-0 flex h-0 gap-x-row-gap overflow-hidden'
    >
      <span className='w-mark shrink-0' />
      <span ref={room} className='relative flex-1'>
        <span className='absolute flex gap-x-row-gap font-text text-detail whitespace-nowrap tabular-nums'>
          {texts.map((text) => (
            <span key={text} data-text={text} className='after:content-[attr(data-text)]' />
          ))}
        </span>
      </span>
    </span>
  );
}

export function SeriesRow({
  rows,
  series,
  detail,
  amount,
  hint,
  look = 'usual',
  lit = false,
  hintGivesWayTo,
}: {
  rows: SeriesRows;
  series: RecurringSeries;
  detail: ReactNode;
  amount: string;
  hint?: Hint | null;
  look?: 'usual' | 'paid' | 'past';
  lit?: boolean;
  hintGivesWayTo?: string[];
}) {
  const isQuiet = look !== 'usual';
  const wholeLine = hint && hintGivesWayTo && [hintGivesWayTo.join(' · '), hint.text];
  const [fits, setFits] = useState(true);
  return (
    <li data-series-key={series.key} className='@container/rows relative min-h-row'>
      {wholeLine && <RoomFor texts={wholeLine} onFits={setFits} />}
      <Row
        selected={rows.openKey === series.key}
        data-highlighted={lit || undefined}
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
        title={<span className={cn(isQuiet && 'text-ink-quiet')}>{series.name}</span>}
        detail={detail}
        incoming={!isQuiet && series.direction === 'INCOME'}
        value={<span className={cn(isQuiet && 'text-ink-quiet')}>{amount}</span>}
        secondValue={
          hint && fits && <span className={cn(hint.tone && TONES[hint.tone])}>{hint.text}</span>
        }
      />
    </li>
  );
}
