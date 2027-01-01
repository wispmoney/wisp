import {
  PLOT_HEIGHT,
  PLOT_WIDTH,
  indexScale,
  shareFromLeft,
  shareFromTop,
  smoothPath,
  valueScale,
} from '@/components/charts/value-scale';
import {Figure, FigureRoom} from '@/components/core/figure';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';

import type {homeFigures} from '../../home-figures';
import {centsInEuros, dayInWords} from '../../words';
import {CategoryDot, NotePiece, ShopMark} from './piece';
import {startsAt} from './starts-at';

type Month = ReturnType<typeof homeFigures>['month'];

const USUAL_NAMED_AT = 26;
const LINES = {
  viewBox: `0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`,
  preserveAspectRatio: 'none',
  className: 'absolute inset-0 size-full overflow-visible',
  fill: 'none',
};

function MonthLines({days}: Pick<Month, 'days'>) {
  const spent = days.flatMap(({spent: cents}, index) => (cents === null ? [] : [{index, cents}]));
  const usual = days.map(({usual: cents}, index) => ({index, cents}));
  const x = indexScale(days.length);
  const {y, base} = valueScale(
    [...spent, ...usual].map(({cents}) => cents),
    {top: 0},
  );
  const latest = spent.at(-1)!;
  const line = smoothPath(spent, x, y);
  const named = [days[0]!, days[latest.index]!, days.at(-1)!];
  return (
    <div className='mt-5 mb-6 flex grow flex-col font-text text-axis text-ink-quiet'>
      <div className='relative min-h-site-chart grow border-b border-rule'>
        <svg {...LINES}>
          <path
            d={smoothPath(usual, x, y)}
            stroke='var(--color-usual)'
            strokeWidth='1.6'
            strokeDasharray='4 4'
            vectorEffect='non-scaling-stroke'
          />
        </svg>
        <svg {...LINES} data-draws>
          <linearGradient id='month-wash' x2='0' y2='1'>
            <stop stopColor='var(--color-spending)' stopOpacity='.24' />
            <stop offset='1' stopColor='var(--color-spending)' stopOpacity='0' />
          </linearGradient>
          <path d={`${line} V${y(base)} H0 Z`} fill='url(#month-wash)' />
          <path
            d={line}
            stroke='var(--color-spending)'
            strokeWidth='2.45'
            strokeLinecap='round'
            vectorEffect='non-scaling-stroke'
          />
        </svg>
        <span
          data-arrives
          className='absolute -mt-[calc(var(--spacing-chart-end)/2)] -ml-[calc(var(--spacing-chart-end)/2)] size-chart-end rounded-full border-2 border-spending bg-paper'
          style={{
            left: shareFromLeft(x(latest.index)),
            top: shareFromTop(y(latest.cents)),
            ...startsAt(0.75),
          }}
        />
        <span
          className='absolute -translate-x-full -translate-y-[calc(100%+0.625rem)]'
          style={{
            left: shareFromLeft(x(USUAL_NAMED_AT)),
            top: shareFromTop(y(usual[USUAL_NAMED_AT]!.cents)),
          }}
        >
          Usual
        </span>
      </div>
      <div className='relative mt-2 flex justify-between'>
        {named.map(({date}, index) => (
          <span
            key={date}
            className={index === 1 ? 'absolute -translate-x-1/2' : undefined}
            style={index === 1 ? {left: shareFromLeft(x(latest.index))} : undefined}
          >
            {dayInWords(date)}
          </span>
        ))}
      </div>
    </div>
  );
}

export function MonthPicture({month}: {month: Month}) {
  const {days, spent, aboveUsual, rises, dearer} = month;
  const [largest] = rises;
  const total = centsInEuros(spent);
  return (
    <div className='flex h-full flex-col'>
      <div>
        <FigureRoom longest={{text: total}} className='text-ink'>
          <Figure size='figure' longest={{text: total}}>
            {total}
          </Figure>
        </FigureRoom>
        <div className='mt-1 text-copy text-negative tabular-nums'>
          {centsInEuros(aboveUsual)} more than usual
        </div>
      </div>
      <MonthLines days={days} />
      <div className='space-y-2'>
        <NotePiece
          at={0.85}
          mark={<CategoryDot category={largest!.category} />}
          title={`${categoryLabel(largest!.category)} is ${centsInEuros(largest!.more)} above usual`}
          detail={`${centsInEuros(largest!.spent)} so far · usually ${centsInEuros(largest!.usual)}`}
        />
        <NotePiece
          at={1}
          mark={<ShopMark name={dearer.name} category='ENTERTAINMENT' />}
          title={`${dearer.name} went up ${centsInEuros(dearer.more)}`}
          detail={`${centsInEuros(dearer.cents)} since ${dayInWords(dearer.since)}`}
        />
      </div>
    </div>
  );
}
