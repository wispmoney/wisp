import {X} from 'lucide-react';

import {Button} from '@/components/core/button';
import {HoldRoom} from '@/components/core/hold-room';
import {WordBone} from '@/components/core/line-bone';
import {WidestLabel} from '@/components/core/widest-label';
import type {ShownPeriod} from '@/features/banking/utils/shown-period';
import {daysBetween, rangeLabel} from '@/utils/day-labels';

const RANGE = 'flex min-h-link items-center tabular-nums';

function widestRange({start, end}: Pick<ShownPeriod, 'start' | 'end'>) {
  const ranges = daysBetween(start, end).map((day) => rangeLabel(start, day));
  return ranges.reduce((widest, range) => (range.length > widest.length ? range : widest));
}

export function CountedRange({
  period,
  through,
  isLoading = false,
  onReset,
}: {
  period: ShownPeriod;
  through?: string;
  isLoading?: boolean;
  onReset?: () => void;
}) {
  const range = through && rangeLabel(period.start, through);
  return (
    <HoldRoom
      align='end'
      room={[
        <Button key='widest' variant='text' icon={<X />} className='tabular-nums'>
          <WidestLabel labels={[widestRange(period)]}>{null}</WidestLabel>
        </Button>,
      ]}
    >
      {onReset ? (
        <Button
          variant='text'
          icon={<X aria-hidden />}
          aria-label={`${range}, show the whole period`}
          className='tabular-nums'
          onClick={onReset}
        >
          {range}
        </Button>
      ) : (
        <span className={RANGE}>{isLoading ? <WordBone className='w-16' /> : range}</span>
      )}
    </HoldRoom>
  );
}
