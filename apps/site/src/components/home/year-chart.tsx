import {useRef, useState} from 'react';

import {ReadingArea} from '@/components/charts/reading-area';
import {Figure, FigureRoom} from '@/components/core/figure';
import {cn} from '@/utils/cn';

import {centsInEuros, monthDates, monthInWords, shortMonth} from '../../words';

export type YearChartProps = {
  from: string;
  to: string;
  total: number;
  parts: {name: string; colour: string; cents: number}[];
  months: {month: string; total: number; parts: number[]}[];
};

const ignore = () => undefined;

export function YearChart({from, to, total, parts, months}: YearChartProps) {
  const [chosen, setChosen] = useState<number | null>(null);
  const chosenBefore = useRef(chosen);
  const month = chosen === null ? undefined : months[chosen];
  const shown = {
    dates: month ? monthDates(month.month) : `${monthInWords(from)} to ${monthInWords(to)}`,
    total: centsInEuros(month?.total ?? total),
    parts: month?.parts ?? parts.map(({cents}) => cents),
  };
  const highest = Math.max(...months.map((one) => one.total));
  const longest = {text: centsInEuros(total)};
  const at = chosen ?? months.length - 1;
  const chooseAgain = (index: number) => setChosen(chosen === index ? null : index);
  return (
    <div className='@container w-full text-ink'>
      <div className='text-detail text-ink-quiet'>{shown.dates}</div>
      <FigureRoom longest={longest} className='mt-1.5 mb-5'>
        <Figure size='figure' longest={longest}>
          {shown.total}
        </Figure>
      </FigureRoom>
      <div
        onPointerDownCapture={() => {
          chosenBefore.current = chosen;
        }}
        onClick={() => {
          if (chosen !== null && chosen === chosenBefore.current) setChosen(null);
        }}
      >
        <ReadingArea
          label='Spending by month'
          valueText={`${shown.dates}, spent ${shown.total}`}
          at={at}
          isPicked={chosen !== null}
          count={months.length}
          indexAt={(share) => Math.min(months.length - 1, Math.floor(share * months.length))}
          onPick={setChosen}
          onPoint={ignore}
          onOpen={() => chooseAgain(at)}
        >
          <div className='flex w-0 min-w-full'>
            {months.map(({month: name, total: spent, parts: cents}, index) => (
              <div
                key={name}
                className='month-name flex min-w-0 flex-1 flex-col items-center gap-2'
              >
                <div className='flex h-site-columns w-full items-end border-b border-rule px-[7%]'>
                  <div
                    data-grows
                    className={cn(
                      'flex w-full flex-col-reverse gap-px overflow-hidden rounded-t-site-column transition-opacity duration-change ease-settle motion-reduce:transition-none',
                      chosen !== null && chosen !== index && 'opacity-40',
                    )}
                    style={{
                      height: `${(spent / highest) * 100}%`,
                      ['--at' as string]: `${(0.12 + index * 0.066).toFixed(2)}s`,
                    }}
                  >
                    {cents.map((part, place) => (
                      <span
                        key={parts[place]!.name}
                        style={{flex: part, backgroundColor: parts[place]!.colour}}
                      />
                    ))}
                  </div>
                </div>
                <span
                  className={cn(
                    'text-axis text-ink-quiet',
                    chosen === index && 'visible! text-ink',
                  )}
                >
                  {shortMonth(name)}
                </span>
              </div>
            ))}
          </div>
        </ReadingArea>
      </div>
      <div className='mt-5 grid gap-x-8 gap-y-1.5 text-group text-ink-soft @md:grid-cols-2'>
        {parts.map(({name, colour}, place) => (
          <div key={name} className='flex items-center gap-2'>
            <span className='size-2.25 shrink-0 rounded-xs' style={{backgroundColor: colour}} />
            <span className='min-w-0 flex-1'>{name}</span>
            <span className='text-ink tabular-nums'>{centsInEuros(shown.parts[place]!)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
