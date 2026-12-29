import type {ComponentProps} from 'react';

import {cn} from '@/utils/cn';
import {type FigureText, measured} from '@/utils/figure-text';

const LOOK = {
  total: 'figure-display font-figure text-total fit-total',
  'side-total': 'figure-display-even font-figure text-side-total fit-side-total tabular-nums',
  figure:
    'figure-display-even font-figure text-figure fit-figure tabular-nums wide:text-figure-wide wide:fit-figure-wide',
  'step-count': 'figure-display-even font-figure text-step-count fit-step-count tabular-nums',
  portfolio: 'font-text text-portfolio fit-portfolio leading-portfolio-line tabular-nums',
  stat: 'font-text text-stat fit-stat leading-stat-line tabular-nums',
  amount: 'font-text text-amount fit-amount tabular-nums',
  meta: 'font-text fit-meta tabular-nums',
  control: 'font-text fit-control tabular-nums',
  body: 'figure-body fit-body tabular-nums',
  'body-small': 'figure-body fit-body-small',
  delta: 'font-text fit-delta tabular-nums',
  link: 'font-text fit-link',
  detail: 'font-text fit-detail tabular-nums',
  'table-cell': 'font-text fit-row tabular-nums wide:fit-detail',
} as const;

export function Figure({
  size,
  longest,
  className,
  style,
  ...props
}: ComponentProps<'span'> & {size: keyof typeof LOOK; longest: FigureText}) {
  return (
    <span
      className={cn('figure', LOOK[size], className)}
      style={{...measured(longest), ...style}}
      {...props}
    />
  );
}

// Intl.NumberFormat: puts a no-break space, or nothing, between a currency and its amount.
const MONEY = /([^ ]*[\p{Sc}\u00a0\u202f][^ ]*)/u;

export function MoneyWords({size, children}: {size: keyof typeof LOOK; children: string}) {
  return children.split(MONEY).map((part, i) =>
    i % 2 === 0 ? (
      part
    ) : (
      <Figure key={i} size={size} longest={{text: part}}>
        {part}
      </Figure>
    ),
  );
}

type FigureRoomProps = ComponentProps<'div'> & {
  longest: FigureText;
  as?: 'line' | 'pair' | 'column';
};

const ROOM = {line: 'figure-line', pair: 'figure-pair', column: 'figure-column'} as const;

export function FigureRoom({longest, as = 'line', className, ...props}: FigureRoomProps) {
  return <div className={cn('figure', ROOM[as], className)} style={measured(longest)} {...props} />;
}
