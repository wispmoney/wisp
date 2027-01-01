import {useRef, useState} from 'react';

import {BarNames} from '@/components/charts/bar-names';
import {ReadingArea} from '@/components/charts/reading-area';
import {useBarNames} from '@/components/charts/use-bar-names';
import {Figure, FigureRoom} from '@/components/core/figure';
import {cn} from '@/utils/cn';

import {centsInEuros, monthDates, monthInWords, shortMonth} from '../../words';
import {startsAt} from './starts-at';

export type YearChartProps = {
  from: string;
  to: string;
  total: number;
  parts: {name: string; colour: string; cents: number}[];
  months: {month: string; total: number; parts: number[]}[];
};

const LABEL = 'Spending by month';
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
          label={LABEL}
          valueText={`${shown.dates}, spent ${shown.total}`}
          at={at}
          isPicked={chosen !== null}
          count={months.length}
          indexAt={(share) => Math.min(months.length - 1, Math.floor(share * months.length))}
          onPick={setChosen}
          onPoint={ignore}
          onOpen={() => chooseAgain(at)}
        >
          <YearBars months={months} parts={parts} chosen={chosen} />
        </ReadingArea>
      </div>
      <div className='mt-12 grid gap-x-8 gap-y-1.5 text-group text-ink-soft @md:grid-cols-2'>
        {parts.map(({name, colour}, place) => (
          <div key={name} className='flex items-center gap-2'>
            <span className='size-2.25 shrink-0 rounded-xs' style={{backgroundColor: colour}} />
            <span className='min-w-0 flex-1'>{name}</span>
            <span className='text-ink tabular-nums'>{centsInEuros(shown.parts[place]!)}</span>
          </div>
        ))}
      </div>
      <MonthsTable months={months} parts={parts} />
    </div>
  );
}

function YearBars({
  months,
  parts,
  chosen,
}: Pick<YearChartProps, 'months' | 'parts'> & {chosen: number | null}) {
  const {names} = useBarNames(months.map(({month}) => ({key: month, tick: shortMonth(month)})));
  const highest = Math.max(...months.map(({total}) => total));
  return (
    <div aria-hidden className='relative'>
      <div className='flex h-site-columns'>
        {months.map(({month, total, parts: cents}, index) => (
          <div key={month} className='flex flex-1 items-end border-b border-rule px-[0.6%]'>
            <div
              data-grows
              className={cn(
                'flex w-full flex-col-reverse gap-px overflow-hidden rounded-t-site-column transition-opacity duration-change ease-settle motion-reduce:transition-none',
                chosen !== null && chosen !== index && 'opacity-40',
              )}
              style={{height: `${(total / highest) * 100}%`, ...startsAt(0.12 + index * 0.066)}}
            >
              {cents.map((part, place) => (
                <span
                  key={parts[place]!.name}
                  style={{flex: part, backgroundColor: parts[place]!.colour}}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <BarNames {...names} shown={chosen} untilMeasured='month-name' />
    </div>
  );
}

const MonthsTable = ({months, parts}: Pick<YearChartProps, 'months' | 'parts'>) => (
  <div className='sr-only'>
    <table>
      <caption>{LABEL}</caption>
      <thead>
        <tr>
          {['Month', ...parts.map(({name}) => name), 'Total'].map((heading) => (
            <th key={heading} scope='col'>
              {heading}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {months.map(({month, total, parts: cents}) => (
          <tr key={month}>
            <th scope='row'>{monthInWords(month)}</th>
            {[...cents, total].map((amount, place) => (
              <td key={place}>{centsInEuros(amount)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
