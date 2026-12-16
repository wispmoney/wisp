import {Link, type LinkProps} from '@tanstack/react-router';
import type {ReactNode} from 'react';

import {TextBone} from '@/features/dashboard/components/loading';
import {cn} from '@/utils/cn';

// Its width asks only for the figure, so the notes wrap before the band's two figures part.
const FIGURE =
  'block min-w-0 flex-[1_1_min-content] rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring';

const PRIMARY_SIZE = {short: 'text-3xl leading-9', long: 'text-2xl leading-9'};

/** One headline figure with its label and note; placeholders where `figure` or `note` is still loading. */
export function BandFigure({
  label,
  figure,
  note,
  to,
  size = 'primary',
  testId,
}: {
  label: string;
  figure: string | undefined;
  /** Null leaves the line empty. */
  note: ReactNode;
  to: LinkProps['to'];
  size?: 'primary' | 'secondary';
  testId: string;
}) {
  const primary = size === 'primary';
  return (
    <Link
      to={to}
      data-testid={testId}
      aria-busy={figure === undefined || note === undefined || undefined}
      className={cn('group', FIGURE, !primary && 'text-right')}
    >
      <span className='block text-body-small text-muted-foreground'>{label}</span>
      <span
        data-testid={`${testId}-figure`}
        className={cn(
          'mt-1 block numeric font-semibold tracking-tight whitespace-nowrap group-hover:underline',
          primary
            ? PRIMARY_SIZE[figure && figure.length > 12 ? 'long' : 'short']
            : 'text-xl leading-9',
        )}
      >
        {figure ?? <TextBone className='w-[3em]' />}
      </span>
      <span
        data-testid={`${testId}-note`}
        className='mt-1 block min-h-[1lh] text-body-small text-muted-foreground'
      >
        {note === undefined ? (
          <TextBone className={cn('w-[4.5em]', primary ? '@xl:w-[14em]' : '@xl:w-[7em]')} />
        ) : (
          note
        )}
      </span>
    </Link>
  );
}
