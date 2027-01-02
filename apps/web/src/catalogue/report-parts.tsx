import type {ReportPeriodQuery} from '@wisp/contracts';
import {addDays, format, parseISO, subMonths, subWeeks} from 'date-fns';
import {type ComponentProps, useState} from 'react';

import {LoadingBars} from '@/components/charts/bars-frame';
import {ChartStage} from '@/components/charts/chart-stage';
import {type ComparedEnd, LineChart, type LinePoint} from '@/components/charts/line-chart';
import type {Known, PeriodBar} from '@/components/charts/period-bar';
import {PeriodBars} from '@/components/charts/period-bars';
import {Button} from '@/components/core/button';
import {DataTable, TableBones} from '@/components/core/data-table';
import {Meter, ShareBar} from '@/components/core/meter';
import {AccountChooser} from '@/features/banking/components/account-chooser';
import {AccountsChip} from '@/features/banking/components/accounts-in-force';
import {CoverNote} from '@/features/banking/components/cover-note';
import {PeriodChooser} from '@/features/banking/components/period-chooser';
import {ReportNotes} from '@/features/banking/components/report-notes';
import {DELTA} from '@/features/banking/components/spending-comparison';
import {accountsLabel} from '@/features/banking/utils/filter-label';
import type {ReportAccount} from '@/features/banking/utils/report-account';
import type {ScopeNotes} from '@/features/banking/utils/scope-notes';
import {HttpError} from '@/utils/api';
import {cn} from '@/utils/cn';
import {rangeLabel} from '@/utils/day-labels';
import {centsMoney} from '@/utils/money';

import {Chapter, LONG_NAME, Specimen, Specimens, UNBROKEN} from './parts';

const SPENT = [
  95000, 95000, 95000, 99120, 101120, 101120, 101120, 104010, 104010, 104010, 110410, 108910,
  110909, 110909,
];
const FIRST_DAY = new Date(2026, 9, 1);

const daysOf = (
  values: readonly (number | null)[],
  compared?: (index: number) => number | null,
  firstDay = FIRST_DAY,
) =>
  values.map((value, index): LinePoint => {
    const date = addDays(firstDay, index);
    return {
      key: format(date, 'yyyy-MM-dd'),
      label: format(date, 'd MMM'),
      value,
      compared: compared?.(index),
    };
  });

const inMonth = (values: readonly (number | null)[]) =>
  Array.from({length: 19}, (_, index) => values[index] ?? null);

const usualSpending = (index: number) => (index < SPENT.length ? 96000 + index * 1000 : null);

const wave = (count: number, middle: number, swing: number) =>
  Array.from({length: count}, (_, index) =>
    Math.round(middle + swing * Math.sin(index / 3) + (swing / 4) * Math.cos(index * 1.7)),
  );

const byTheEnd = (shown: string): ComparedEnd => ({
  shown,
  spoken: `Usual for the whole period: ${shown}`,
});

const withRoom = (values: readonly number[], compared: (index: number) => number | null) =>
  daysOf(
    Array.from({length: 31}, (_, index) => values[index] ?? null),
    compared,
  ).map((point, index) => ({...point, isAhead: index >= values.length}));

const LAST_COVERED = 20;

function carriedOn(points: LinePoint[]) {
  const lastCovered = points[LAST_COVERED];
  return points.map((point, index) =>
    lastCovered && index > LAST_COVERED
      ? {...point, value: lastCovered.value, isCarried: true}
      : point,
  );
}

const LINES: {
  state: string;
  points: LinePoint[];
  at?: number;
  zero?: 'when-near';
  running?: boolean;
  comparedEnd?: ComparedEnd;
}[] = [
  {
    state: 'Missing days, not compared',
    points: daysOf(inMonth(SPENT).map((cents, i) => ([4, 5].includes(i) ? null : cents))),
    at: 3,
  },
  {state: 'No data yet', points: daysOf(inMonth([])), at: 18},
  {state: 'No days', points: []},
  {state: 'One day', points: daysOf([42050])},
  {state: 'One day, no data', points: daysOf([null])},
  {
    state: 'A day alone between gaps',
    points: daysOf([91000, 90000, null, null, 86000, null, null, 88000, 88500]),
    at: 4,
    zero: 'when-near',
  },
  {
    state: 'One known day, the rest missing',
    points: daysOf([null, null, null, 42050, null, null]),
    at: 3,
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
    state: 'Carried on after the last day with data',
    points: carriedOn(daysOf(wave(31, 420_000, 60_000))),
    zero: 'when-near',
    running: true,
  },
  {
    state: 'The first day of a month, compared to its end',
    points: withRoom([95_000], (index) => 96_000 + index * 5_000),
    comparedEnd: byTheEnd('€2,460 by 31 Oct'),
  },
  {
    state: 'Early in a month, compared to its end',
    points: withRoom(SPENT.slice(0, 6), (index) => 96_000 + index * 5_000),
    comparedEnd: byTheEnd('€2,460 by 31 Oct'),
  },
  {
    state: 'Early in a month, not compared',
    points: withRoom(SPENT.slice(0, 6), () => null),
  },
  {
    state: 'Late in a month, with the longest amount',
    points: withRoom(
      wave(24, 900_000_000, 90_000_000),
      (index) => 300_000_000 + index * 23_000_000,
    ),
    comparedEnd: byTheEnd('€9,900,000 by 31 Oct'),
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
  at: rest = points.filter(({isAhead}) => !isAhead).length - 1,
  ...props
}: {
  points: LinePoint[];
  at?: number;
  zero?: 'when-near';
  running?: boolean;
  comparedEnd?: ComparedEnd;
}) {
  const [read, setRead] = useState<number | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const at = read ?? rest;
  const point = points[at];
  const amount = typeof point?.value === 'number' ? centsMoney(point.value, 'EUR') : 'no data';
  const said = point?.isCarried ? `no data after ${points[LAST_COVERED]?.label}` : amount;
  return (
    <LineChart
      points={points}
      at={at}
      pointed={pointed}
      onPoint={setPointed}
      isPicked={read !== null}
      currency='EUR'
      pageStep={7}
      label='Amount on day'
      valueText={point ? `${point.label}, ${said}` : ''}
      onPick={setRead}
      {...props}
    />
  );
}

type BarsProps = ComponentProps<typeof PeriodBars>;

const OUT = {label: 'Spent', tone: 'out'} as const;
const IN = {label: 'Income', tone: 'in'} as const;
const link = {to: '/transactions'} as const;

const monthBars = (amounts: readonly (readonly number[] | null)[]) =>
  amounts.map((values, index): PeriodBar => {
    const back = amounts.length - 1 - index;
    const month = subMonths(FIRST_DAY, back);
    const named = {
      key: format(month, 'yyyy-MM'),
      tick: format(month, amounts.length > 12 ? 'MMM yy' : 'MMM'),
      name: format(month, 'MMMM yyyy'),
    };
    if (!values) return {...named, state: 'no-data'};
    return {...named, state: back === 0 ? 'so-far' : 'complete', values, link};
  });

const weekBars = (amounts: readonly number[]) =>
  amounts.map((cents, index): Known => {
    const monday = subWeeks(new Date(2026, 9, 5), amounts.length - 1 - index);
    const from = format(monday, 'yyyy-MM-dd');
    const to = format(addDays(monday, 6), 'yyyy-MM-dd');
    return {
      key: from,
      tick: format(monday, 'd MMM'),
      name: rangeLabel(from, to),
      state: 'complete',
      values: [cents],
      link,
    };
  });

const amounts = (count: number, middle: number, swing: number) =>
  wave(count, middle, swing).map((cents) => [cents]);

const SIGN_UPS = {label: 'Sign-ups', tone: 'count'} as const;

const countBars = (signUps: number[], activated: number[]) => ({
  bars: weekBars(signUps).map(({key, tick, values}, index): PeriodBar => ({
    key,
    tick,
    name: `Week of ${tick}`,
    state: index === signUps.length - 1 ? 'so-far' : 'complete',
    values,
  })),
  series: [SIGN_UPS] as const,
  beside: [
    {label: 'Activated', values: activated},
    {
      label: 'Activated so far',
      values: activated.map((_, i) => activated.slice(0, i + 1).reduce((sum, one) => sum + one)),
      drawnAs: 'steps' as const,
    },
  ],
  currency: null,
  by: 'week' as const,
});

const EVERY_STATE = monthBars([null, [98_000], [112_050], null, [84_020], [120_000], [61_010]]).map(
  (bar): PeriodBar =>
    bar.key === '2026-06' && bar.state !== 'no-data' ? {...bar, state: 'partly-covered'} : bar,
);

const PAYMENTS = (
  [
    ['2026-08-03', 1_240],
    ['2026-08-31', 1_310],
    ['2026-10-02', 2_999],
  ] as const
).map(([day, cents]): PeriodBar => ({
  key: day,
  tick: format(parseISO(day), 'MMM'),
  name: format(parseISO(day), 'd MMM yyyy'),
  state: 'complete',
  values: [cents],
}));

const named = (
  names: string[],
  by: 'month' | 'year',
  figures = 1,
  last: 'so-far' | 'partly-covered' = 'so-far',
) =>
  names.map((name, index): PeriodBar => ({
    key: name,
    tick: by === 'year' ? name : name.slice(3, 6),
    name,
    state: index === names.length - 1 ? last : 'complete',
    values: Array.from({length: figures}, (_, i) => 98_000 + index * 11_000 + i * 60_000),
    link,
  }));

const BARS: {
  state: string;
  bars: PeriodBar[] | undefined;
  series?: BarsProps['series'];
  usual?: BarsProps['usual'];
  by?: BarsProps['by'];
  tableInHeading?: BarsProps['tableInHeading'];
  beside?: BarsProps['beside'];
  currency?: null;
}[] = [
  {
    state: 'Every state',
    bars: EVERY_STATE,
    usual: {label: 'Average month', cents: 103_500},
  },
  {
    state: 'Loading',
    bars: undefined,
    usual: {label: 'Average month', cents: null},
  },
  {
    state: 'Long names of months',
    bars: named(['25 Dec 2025 – 24 Jan 2026', '25 Jan – 24 Feb', '25 Feb – 24 Mar'], 'month'),
  },
  {
    state: 'Long names with money out and in',
    bars: named(['25 Dec 2025 – 24 Jan 2026', '25 Jan – 24 Feb', '25 Feb – 24 Mar'], 'month', 2),
    series: [OUT, IN],
  },
  {
    state: 'A year with missing days',
    bars: named(['2024', '2025', '2026'], 'year', 1, 'partly-covered'),
    by: 'year',
  },
  {state: 'No periods', bars: [], usual: {label: 'Average month', cents: null}},
  {state: 'One payment', bars: monthBars([[1_299]])},
  {
    state: 'Usual above every bar',
    bars: monthBars(amounts(6, 60_000, 12_000)),
    usual: {label: 'Average month', cents: 148_000},
  },
  {
    state: 'Refunds larger than the spending',
    bars: monthBars([[42_000], [-18_000], [0], [36_000], [-2_500], [51_000]]),
  },
  {
    state: 'Twelve months, money out and in',
    bars: monthBars(
      wave(12, 210_000, 60_000).map((cents, i) => [cents, 260_000 + (i % 4) * 9_000]),
    ),
    series: [OUT, IN],
  },
  {
    state: 'Twenty-four months',
    bars: monthBars(
      wave(24, 210_000, 60_000).map((cents, i) => [cents, 260_000 + (i % 4) * 9_000]),
    ),
    series: [OUT, IN],
    usual: {label: 'Average month', cents: 214_000},
  },
  {
    state: 'Sixty months in a category, the last one nearly zero',
    bars: monthBars([...amounts(59, 31_000, 24_000), [400]]),
    series: [{...OUT, colour: 'var(--color-category-groceries)'}],
    usual: {label: 'Average month', cents: 31_000},
  },
  {
    state: 'Payments, two in one month',
    bars: PAYMENTS,
    series: [{label: 'Paid', tone: 'out'}],
    usual: {label: 'Usually', cents: 1_310},
    by: 'payment',
    tableInHeading: true,
  },
  {
    state: 'Ten years, with how many transactions',
    bars: Array.from({length: 10}, (_, index): PeriodBar => {
      const name = String(2017 + index);
      if (index < 3) return {key: name, tick: name, name, state: 'no-data'};
      return {
        key: name,
        tick: name,
        name,
        state: index === 9 ? 'so-far' : 'complete',
        values: [index * 31_000],
        transactions: index * 140,
        link,
      };
    }),
    by: 'year',
  },
  {
    state: 'A long first year with missing days',
    bars: ['1 – 31 Dec 2019', '2020', '2021', '2022'].map((name, index) => ({
      key: name,
      tick: name.slice(-4),
      name,
      state: index === 0 ? 'partly-covered' : 'complete',
      values: [31_000 + index * 42_000],
      link,
    })),
    by: 'year',
  },
  {
    state: 'A nearly empty month with missing days',
    bars: monthBars([[400], [98_000], [84_000]]).map((bar, index): PeriodBar =>
      index === 0 && bar.state !== 'no-data' ? {...bar, state: 'partly-covered'} : bar,
    ),
  },
  {state: 'Twenty-six weeks', bars: weekBars(wave(26, 41_000, 22_000)), by: 'week'},
  {
    state: 'Counts with a line of steps',
    ...countBars([18, 11, 0, 7, 1_284, 940], [9, 6, 0, 5, 840, 700]),
  },
  {state: 'Counts, all zero', ...countBars([0, 0, 0], [0, 0, 0])},
  {state: 'Counts, loading', ...countBars([], []), bars: undefined},
];

const CHART_STAGES = [
  {state: "A chart's place while it loads", sample: 'chart-stage-loading', instead: undefined},
  {
    state: "A message in the chart's place",
    sample: 'chart-stage-message',
    instead: <p className='text-detail text-ink-quiet'>Nothing in the last 12 months.</p>,
  },
];

function BarsSpecimen({
  bars,
  series = [OUT],
  usual,
  by = 'month',
  tableInHeading,
  beside,
  currency = 'EUR',
}: Pick<BarsProps, 'bars' | 'usual' | 'tableInHeading' | 'beside'> &
  Partial<Pick<BarsProps, 'series' | 'by' | 'currency'>>) {
  const [read, setRead] = useState<number | null>(null);
  return (
    <PeriodBars
      bars={bars}
      series={series}
      usual={usual}
      at={read ?? (bars?.length ?? 1) - 1}
      isPicked={read !== null}
      onPick={setRead}
      beside={beside}
      currency={currency}
      label={currency ? 'Spending by period' : 'Sign-ups by week'}
      linkLabel={currency && by !== 'payment' ? 'Show transactions' : undefined}
      by={by}
      tableInHeading={tableInHeading}
    />
  );
}

const YEARS = {
  2025: wave(12, 210_000, 60_000),
  2026: wave(12, 260_000, 40_000),
} as const;

function AnotherYear() {
  const [year, setYear] = useState<keyof typeof YEARS>(2025);
  const yearBars = YEARS[year].map((cents, index): PeriodBar => {
    const month = new Date(year, index, 1);
    return {
      key: format(month, 'yyyy-MM'),
      tick: format(month, 'MMMM'),
      name: format(month, 'MMMM yyyy'),
      state: 'complete',
      values: [cents],
      link,
    };
  });
  return (
    <>
      <div className='@container' data-bars='Another year'>
        <BarsSpecimen bars={yearBars} />
      </div>
      <div data-line='Another year'>
        <LineSpecimen points={daysOf(wave(31, 90_000, 9_000), undefined, new Date(year, 9, 1))} />
      </div>
      <Button variant='text' onClick={() => setYear(year === 2025 ? 2026 : 2025)}>
        Show another year
      </Button>
    </>
  );
}

const ACCOUNTS: ReportAccount[] = [
  {
    id: 'daily',
    name: 'Daily account',
    bankName: 'Example Bank',
    currency: 'EUR',
    freshness: 'Synced 5 min ago',
  },
  {
    id: 'savings',
    name: 'Savings account',
    bankName: 'Sample Savings',
    currency: 'EUR',
    freshness: 'Imported · up to 2 Oct',
  },
  {id: 'card', name: 'Shared card', bankName: null, currency: 'EUR', freshness: 'Imported'},
  {id: 'long', name: LONG_NAME, bankName: null, currency: 'EUR', freshness: 'Imported'},
];
const ACCOUNT_NAMES = new Map(ACCOUNTS.map(({id, name}) => [id, name]));
const nameOf = (id: string) => ACCOUNTS.find((account) => account.id === id)!.name;
const nothing = () => undefined;
const TODAY = '2026-10-12';
const NO_NOTES: ScopeNotes = {
  chosen: undefined,
  behind: [],
  others: [],
  outOfDate: [],
};
const NOTES: {state: string; notes: ScopeNotes}[] = [
  {state: 'One account chosen', notes: {...NO_NOTES, chosen: ['long']}},
  {state: 'Accounts chosen', notes: {...NO_NOTES, chosen: ['daily', 'savings', 'card', 'long']}},
  {
    state: 'One account behind, one out of date',
    notes: {
      ...NO_NOTES,
      behind: [{bankAccountId: 'savings', coveredThrough: '2026-10-02'}],
      others: ['daily'],
      outOfDate: [{bankAccountId: 'long', coveredThrough: '2026-08-28'}],
    },
  },
  {
    state: 'Several accounts of each kind',
    notes: {
      ...NO_NOTES,
      behind: [
        {bankAccountId: 'savings', coveredThrough: '2026-10-02'},
        {bankAccountId: 'daily', coveredThrough: '2026-10-02'},
      ],
      others: ['current'],
      outOfDate: [
        {bankAccountId: 'long', coveredThrough: '2025-08-28'},
        {bankAccountId: 'card', coveredThrough: null},
      ],
    },
  },
  {
    state: 'Accounts chosen, one of them behind',
    notes: {
      ...NO_NOTES,
      chosen: ['daily', 'savings'],
      behind: [{bankAccountId: 'daily', coveredThrough: '2026-10-02'}],
      others: ['savings'],
    },
  },
];

const started = (bankAccountId: string) => ({bankAccountId, coveredFrom: '2026-10-03'});
const withoutDays = (bankAccountId: string) => ({
  bankAccountId,
  from: '2026-10-05',
  to: '2026-10-06',
});
const COVERS = [
  {
    state: 'Accounts that started later and accounts without some days, one of them both',
    newAccounts: [started('savings'), started('long')],
    missingDays: [withoutDays('daily'), withoutDays('long')],
  },
  {
    state: 'One account that started later and lacks some days',
    newAccounts: [started('long')],
    missingDays: [withoutDays('long')],
  },
  {state: 'Accounts that started later', newAccounts: [started('savings'), started('long')]},
  {state: 'Accounts without some days', missingDays: [withoutDays('daily'), withoutDays('long')]},
];

function PeriodSpecimen() {
  const [value, setValue] = useState<ReportPeriodQuery>({interval: 'month', period: '2026-10-01'});
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant='soft'
        data-sample='choose-period'
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen(true);
        }}
      >
        Choose period
      </Button>
      <output aria-label='Chosen period' className='block pt-2 font-text text-detail text-ink'>
        {[value.interval, value.period, value.to].filter(Boolean).join(' ')}
      </output>
      <PeriodChooser
        open={open}
        opener={opener}
        onClose={() => setOpen(false)}
        today={TODAY}
        startDay={1}
        value={value}
        onChoose={setValue}
      />
    </>
  );
}

function AccountSpecimen({
  name,
  ...props
}: {name: string} & Pick<ComponentProps<typeof AccountChooser>, 'accounts' | 'failure'>) {
  const [value, setValue] = useState<string[] | undefined>();
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant='soft'
        data-sample={name}
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen(true);
        }}
      >
        {name}
      </Button>
      <output className='block pt-2 font-text text-detail text-ink'>
        {value?.join(' ') ?? 'every account'}
      </output>
      <AccountChooser
        open={open}
        opener={opener}
        onClose={() => setOpen(false)}
        value={value}
        onChoose={setValue}
        {...props}
      />
    </>
  );
}

const TABLE_ROWS = [
  {key: 'long', cells: [LONG_NAME, '1,284', '$18.90']},
  {key: 'unbroken', cells: [UNBROKEN, '14', '$4.50']},
  {key: 'short', cells: ['Checks', '0', '$0.00']},
] as const;

export function ReportParts() {
  return (
    <>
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
      <Chapter id='period-bars' title='Period bars'>
        <Specimens>
          {BARS.map(({state, ...props}) => (
            <Specimen key={state} state={state}>
              <div className='@container' data-bars={state}>
                <BarsSpecimen {...props} />
              </div>
            </Specimen>
          ))}
          <Specimen state='While payments load'>
            <div className='@container' data-bars='While payments load'>
              <LoadingBars
                tableInHeading
                count={6}
                series={[{label: 'Paid', tone: 'out'}]}
                usual={{label: 'Usually', cents: 1_310}}
                currency='EUR'
                by='payment'
              />
            </div>
          </Specimen>
          <Specimen state='While the place of the bars is unknown'>
            <div className='@container' data-bars='While the place of the bars is unknown'>
              <LoadingBars
                count={6}
                series={[{label: 'Spent', tone: 'out'}]}
                usual={{label: 'Average month', cents: 41_310}}
                currency='EUR'
                by='month'
                linkLabel='Show transactions'
                isGrey
              />
            </div>
          </Specimen>
          {CHART_STAGES.map(({state, sample, instead}) => (
            <Specimen key={sample} state={state}>
              <div data-sample={sample}>
                <ChartStage
                  loading={<LoadingBars count={12} series={[OUT]} currency='EUR' by='month' />}
                  loadingLabel='Loading spending over time'
                  instead={instead}
                />
              </div>
            </Specimen>
          ))}
          <Specimen state='While the whole view loads'>
            <div className='@container' data-sample='bars-grey'>
              <LoadingBars isGrey count={12} series={[OUT]} currency='EUR' by='month' />
            </div>
          </Specimen>
          <Specimen state='The same names in another year'>
            <AnotherYear />
          </Specimen>
        </Specimens>
      </Chapter>
      <Chapter id='data-tables' title='Tables and meters'>
        <Specimens>
          <Specimen state='Long names wrap'>
            <div data-sample='data-table'>
              <DataTable label='Use and cost' head={['Use', 'Calls', 'Cost']} rows={TABLE_ROWS} />
            </div>
          </Specimen>
          <Specimen state='Wide, scrolls sideways where it has no room'>
            <div data-sample='data-table-wide'>
              <DataTable
                isWide
                label='Use and cost, wide'
                head={['Use', 'Calls', 'Cost']}
                rows={TABLE_ROWS}
              />
            </div>
          </Specimen>
          <Specimen state='Short names stay on one line'>
            <div data-sample='data-table-short'>
              <DataTable
                names='short'
                label='Sign-ups by week'
                head={['Week', 'Sign-ups']}
                rows={[{key: 'week', cells: ['Week of 5 Oct', '18']}]}
              />
            </div>
          </Specimen>
          <Specimen state='Loading'>
            <div data-sample='table-bones'>
              <TableBones count={3} />
            </div>
          </Specimen>
          <Specimen state='Meter'>
            <div data-sample='meter'>
              <Meter label='Used' value={23} max={100} valueText='23 of 100' tone='usual' />
            </div>
          </Specimen>
          <Specimen state='Meter, a problem'>
            <div data-sample='meter-problem'>
              <Meter
                label='Nearly full'
                value={130}
                max={100}
                valueText='130 of 100'
                tone='problem'
              />
            </div>
          </Specimen>
          <Specimen state='Share beside its own number, a tiny one of an account, and none'>
            <div data-sample='share-bar'>
              <ShareBar share={0.4} />
            </div>
            <div data-sample='share-bar-ink' className='pt-3'>
              <ShareBar share={0.001} tone='ink' />
            </div>
            <div data-sample='share-bar-none' className='pt-3'>
              <ShareBar share={0} />
            </div>
          </Specimen>
        </Specimens>
      </Chapter>
      <Chapter id='report-scope' title='Period, accounts and notes of a report'>
        <Specimens>
          <Specimen state='Period chooser'>
            <PeriodSpecimen />
          </Specimen>
          <Specimen state='Account chooser'>
            <AccountSpecimen name='Choose accounts' accounts={ACCOUNTS} />
          </Specimen>
          <Specimen state='Account chooser, loading'>
            <AccountSpecimen name='Accounts still loading' accounts={undefined} />
          </Specimen>
          <Specimen state='Account chooser, every account hidden'>
            <AccountSpecimen name='Every account hidden' accounts={[]} />
          </Specimen>
          <Specimen state='Account chooser, not loaded'>
            <AccountSpecimen
              name='Accounts not loaded'
              accounts={undefined}
              failure={{error: new HttpError(500, 'Unavailable'), retry: nothing}}
            />
          </Specimen>
          {COVERS.map(({state, ...covered}) => (
            <Specimen key={state} state={state}>
              <p data-cover={state} className={cn(DELTA, 'text-pretty')}>
                <CoverNote names={nameOf} {...covered} />
              </p>
            </Specimen>
          ))}
          {NOTES.map(({state, notes}) => (
            <Specimen key={state} state={state}>
              <div data-notes={state}>
                {notes.chosen && <AccountsChip {...accountsLabel(notes.chosen, ACCOUNT_NAMES)} />}
                <ReportNotes names={nameOf} shown={notes} reachable={[]} onLeaveOut={nothing} />
              </div>
            </Specimen>
          ))}
        </Specimens>
      </Chapter>
    </>
  );
}
