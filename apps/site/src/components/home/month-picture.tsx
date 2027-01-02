import {LineDrawing} from '@/components/charts/line-drawing';
import {indexScale, shareFromLeft, shareFromTop, valueScale} from '@/components/charts/value-scale';
import {Figure, FigureRoom} from '@/components/core/figure';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';

import type {homeFigures} from '../../home-figures';
import {centsInEuros, dayInWords} from '../../words';
import {CategoryDot, NotePiece, ShopMark} from './piece';

type Month = ReturnType<typeof homeFigures>['month'];

const USUAL_NAMED_AT = 26;

function MonthLines({days, spent}: Pick<Month, 'days' | 'spent'>) {
  const known = days.flatMap(({spent: cents}, index) => (cents === null ? [] : [{index, cents}]));
  const usual = days.map(({usual: cents}, index) => ({index, cents}));
  const x = indexScale(days.length);
  const scale = valueScale(
    [...known, ...usual].map(({cents}) => cents),
    {top: 0},
  );
  const today = known.length - 1;
  const last = days.length - 1;
  return (
    <div className='mt-5 mb-6 flex grow flex-col font-text text-axis text-ink-quiet'>
      <div className='relative min-h-site-chart grow'>
        <LineDrawing
          scale={{...scale, x}}
          count={days.length}
          known={[known]}
          compared={[usual]}
          unfinished={{index: today, cents: spent}}
        />
        {usual.slice(USUAL_NAMED_AT, USUAL_NAMED_AT + 1).map(({index, cents}) => (
          <span
            key={index}
            className='absolute -translate-x-full -translate-y-[calc(100%+0.625rem)]'
            style={{left: shareFromLeft(x(index)), top: shareFromTop(scale.y(cents))}}
          >
            Usual
          </span>
        ))}
      </div>
      <div className='relative mt-2 flex justify-between'>
        {days.map(
          ({date}, index) =>
            [0, today, last].includes(index) && (
              <span
                key={date}
                className={index === today ? 'absolute -translate-x-1/2' : undefined}
                style={index === today ? {left: shareFromLeft(x(index))} : undefined}
              >
                {dayInWords(date)}
              </span>
            ),
        )}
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
      <MonthLines days={days} spent={spent} />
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
