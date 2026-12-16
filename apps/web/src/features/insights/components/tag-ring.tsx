import {signed, wholeCents} from '@/features/dashboard/utils/format';

import {NEUTRAL_SLICE_COLOR, isShare, shareLabel} from '../utils/spending-slices';
import {RADIUS, WIDTH} from './spending-donut';

const AROUND = 2 * Math.PI * RADIUS;
const MIN_ARC = 2;

export type TagShare = {label: string; cents: number; color?: string};

/**
 * How much of the period's spending one part covers: every tag together, or the tag pointed at. One arc at a time, as a
 * purchase can carry several tags and slices would count it more than once.
 */
export function TagRing({
  shown,
  total,
  currency,
}: {
  shown: TagShare;
  /** Cents of the whole period; zero without spending to take a share of. */
  total: number;
  currency: string | null;
}) {
  const share = total > 0 ? shown.cents / total : 0;
  // A part that is there shows, however small.
  const arc = share > 0 ? Math.max(MIN_ARC, Math.min(1, share) * AROUND) : 0;
  return (
    <div className='relative aspect-square w-full'>
      <svg aria-hidden='true' viewBox='0 0 100 100' className='size-full -rotate-90'>
        <circle
          cx='50'
          cy='50'
          r={RADIUS}
          fill='none'
          stroke='var(--color-sunk)'
          strokeWidth={WIDTH}
        />
        <circle
          cx='50'
          cy='50'
          r={RADIUS}
          fill='none'
          stroke={shown.color ?? NEUTRAL_SLICE_COLOR}
          strokeWidth={WIDTH}
          strokeDasharray={`${arc} ${AROUND}`}
          className='transition-[stroke-dasharray,stroke] duration-200 motion-reduce:transition-none'
        />
      </svg>
      <div
        data-testid='donut-centre'
        className='pointer-events-none absolute inset-0 grid grid-cols-1 place-content-center px-[18%] text-center'
      >
        <span dir='auto' className='line-clamp-2 text-caption text-muted-foreground'>
          {shown.label}
        </span>
        <span className='numeric text-body font-semibold'>
          {shown.cents < 0 ? signed(shown.cents, currency) : wholeCents(shown.cents, currency)}
        </span>
        {isShare(share) && (
          <span className='numeric text-caption text-muted-foreground'>
            {shareLabel(share)} of spending
          </span>
        )}
      </div>
    </div>
  );
}
