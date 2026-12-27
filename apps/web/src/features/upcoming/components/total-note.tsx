import type {RecurringSeriesDirection} from '@wisp/contracts';
import {CircleQuestionMark} from 'lucide-react';
import {useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {Layer} from '@/components/core/layer';

import {windowCount} from '../utils/words';

const TITLE = "What's in this total";
const EXPLAINED = {
  EXPENSE: [
    "These are the bills Wisp expects in the next 30 days. Bills that were due before today aren't included.",
    'Some bills change each time. For those, Wisp uses a typical recent amount and writes "about".',
  ],
  INCOME: [
    "This is the income Wisp expects in the next 30 days. Income that was due before today isn't included.",
    'Some income changes each time. For that, Wisp uses a typical recent amount and writes "about".',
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
        <div className='flex flex-col gap-3 text-copy text-balance text-ink-soft'>
          {EXPLAINED[direction].map((text) => (
            <p key={text}>{text}</p>
          ))}
        </div>
      </Layer>
    </>
  );
}
