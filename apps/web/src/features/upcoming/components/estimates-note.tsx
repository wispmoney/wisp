import {CircleQuestionMark} from 'lucide-react';
import {useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {Layer} from '@/components/core/layer';
import {rangeLabel} from '@/utils/day-labels';

import {paymentsLabel} from '../utils/words';

const TITLE = 'How estimates work';

export function EstimatesNote({count, from, to}: {count: number; from: string; to: string}) {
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
        {paymentsLabel(count)} · Next 30 days
        <span className='sr-only'>. {TITLE}</span>
      </Button>
      <Layer open={open} title={TITLE} onClose={() => setOpen(false)} opener={() => button.current}>
        <div className='flex flex-col gap-3 text-copy text-pretty text-ink-soft'>
          <p>
            The total adds up the payments expected in the next 30 days, {rangeLabel(from, to)}. A
            weekly payment can count five times.
          </p>
          <p>
            Late payments and ones without bank data yet were due earlier. They count in what is
            left this month, not in the total.
          </p>
          <p>
            A payment whose amount changes counts at the middle of its recent amounts, shown with
            &quot;about&quot;.
          </p>
          <p>Amounts in another currency count once they are converted.</p>
        </div>
      </Layer>
    </>
  );
}
