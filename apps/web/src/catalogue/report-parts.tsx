import {addDays, format} from 'date-fns';
import {useState} from 'react';

import {LineChart, type LinePoint} from '@/components/charts/line-chart';
import {centsMoney} from '@/utils/money';

import {Chapter, Specimen, Specimens} from './parts';

const SPENT = [
  95000, 95000, 95000, 99120, 101120, 101120, 101120, 104010, 104010, 104010, 110410, 108910,
  110909, 110909,
];
const FIRST_DAY = new Date(2026, 9, 1);

const daysOf = (values: readonly (number | null)[], usual?: (index: number) => number | null) =>
  values.map((value, index): LinePoint => {
    const date = addDays(FIRST_DAY, index);
    return {
      key: format(date, 'yyyy-MM-dd'),
      label: format(date, 'd MMM'),
      value,
      usual: usual?.(index),
    };
  });

const inMonth = (values: readonly (number | null)[]) =>
  Array.from({length: 19}, (_, index) => values[index] ?? null);

const usualSpending = (index: number) => (index < SPENT.length ? 96000 + index * 1000 : null);

const wave = (count: number, middle: number, swing: number) =>
  Array.from({length: count}, (_, index) =>
    Math.round(middle + swing * Math.sin(index / 3) + (swing / 4) * Math.cos(index * 1.7)),
  );

const LINES: {
  state: string;
  points: LinePoint[];
  at?: number;
  zero?: 'when-near';
  running?: boolean;
}[] = [
  {
    state: 'Missing days, not compared',
    points: daysOf(inMonth(SPENT).map((cents, i) => ([4, 5].includes(i) ? null : cents))),
    at: 3,
  },
  {state: 'No data yet', points: daysOf(inMonth([])), at: 18},
  {state: 'No days', points: []},
  {state: 'One day', points: daysOf([42050])},
  {
    state: 'A day alone between gaps',
    points: daysOf([91000, 90000, null, null, 86000, null, null, 88000, 88500]),
    at: 4,
    zero: 'when-near',
  },
  {state: 'Balance far from zero', points: daysOf(wave(31, 9_420_000, 31_000)), zero: 'when-near'},
  {state: 'Balance crossing zero', points: daysOf(wave(31, 20_000, 90_000)), zero: 'when-near'},
  {state: 'Balance below zero', points: daysOf(wave(31, -240_000, 30_000)), zero: 'when-near'},
  {
    state: 'The same every day, still running',
    points: daysOf(Array.from({length: 12}, () => 150_000)),
    zero: 'when-near',
    running: true,
  },
  {
    state: 'A year of days',
    points: daysOf(wave(366, 620_000, 210_000)),
    zero: 'when-near',
    running: true,
  },
];

function LineSpecimen({
  points,
  at: rest = points.length - 1,
  ...props
}: {
  points: LinePoint[];
  at?: number;
  zero?: 'when-near';
  running?: boolean;
}) {
  const [read, setRead] = useState<number | null>(null);
  const at = read ?? rest;
  const point = points[at];
  const said = typeof point?.value === 'number' ? centsMoney(point.value, 'EUR') : 'no data';
  return (
    <LineChart
      points={points}
      at={at}
      currency='EUR'
      label='Amount on day'
      valueText={point ? `${point.label}, ${said}` : ''}
      onPick={setRead}
      {...props}
    />
  );
}

export function ReportParts() {
  return (
    <Chapter id='line-chart' title='Line chart'>
      <Specimens>
        <Specimen state='Against usual, days after the data hatched'>
          <div data-sample='spending-chart'>
            <LineSpecimen points={daysOf(inMonth(SPENT), usualSpending)} at={13} />
          </div>
        </Specimen>
        {LINES.map(({state, ...props}) => (
          <Specimen key={state} state={state}>
            <div data-line={state}>
              <LineSpecimen {...props} />
            </div>
          </Specimen>
        ))}
      </Specimens>
    </Chapter>
  );
}
