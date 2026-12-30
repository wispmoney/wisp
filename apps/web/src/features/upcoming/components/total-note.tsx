import type {RecurringSeriesDirection} from '@wisp/contracts';
import {CircleQuestionMark} from 'lucide-react';
import {useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {Layer} from '@/components/core/layer';

import {windowCount} from '../utils/words';

const TITLE = "What's in this total";
const EXPLAINED = {
  EXPENSE: [
    "The bills expected in the next 30 days. Late ones aren't in it.",
    'When a bill changes each time, the total uses its usual amount and says "about".',
  ],
  INCOME: [
    "The income expected in the next 30 days. Late income isn't in it.",
    'When income changes each time, the total uses its usual amount and says "about".',
  ],
} as const;

export function TotalNote({
  count,
  direction,
}: {
  count: number;
  direction: RecurringSeriesDirection;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={button}
        variant='note'
        aria-haspopup='dialog'
        onClick={() => setOpen(true)}
        trailingIcon={<CircleQuestionMark aria-hidden />}
        className='tabular-nums'
      >
        {windowCount(count, direction)}
        <span className='sr-only'>. {TITLE}</span>
      </Button>
      <Layer open={open} title={TITLE} onClose={() => setOpen(false)} opener={() => button.current}>
        <div className='flex flex-col gap-3 text-copy text-pretty text-ink-soft'>
          {EXPLAINED[direction].map((text) => (
            <p key={text}>{text}</p>
          ))}
        </div>
      </Layer>
    </>
  );
}
