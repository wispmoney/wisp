import type {OperatorCounts, OperatorStats} from '@wisp/contracts';
import {useState} from 'react';

import type {PeriodBar} from '@/components/charts/period-bar';
import {PeriodBars} from '@/components/charts/period-bars';
import {axisLabels, valueScale} from '@/components/charts/value-scale';
import {DataTable, TableBones} from '@/components/core/data-table';
import {HoldRoom} from '@/components/core/hold-room';
import {WordBone} from '@/components/core/line-bone';
import {ShareBar} from '@/components/core/meter';
import {SelectField} from '@/components/core/select-field';
import {formatCount} from '@/utils/count';
import {dayLabel, daysAfter} from '@/utils/day-labels';

import {
  Empty,
  ReadSection,
  SectionContent,
  type SectionPlace,
  type SectionRead,
  StaleLine,
  StatsSection,
} from './stats-section';

const ALL_SOURCES = 'All sources';
const WITH_CHART = {waits: 'Loads with the chart above.'};
const SIGN_UPS = [{label: 'Sign-ups', tone: 'count'}] as const;

type SourceRow = OperatorCounts & {source: string};
type StatsRead = SectionRead<OperatorStats>;

const rowsOf = (stats: OperatorStats): SourceRow[] => [
  {source: ALL_SOURCES, ...stats.total},
  ...stats.sources,
];

function weekBar({week, signUps}: OperatorCounts['weeks'][number], asOf: string): PeriodBar {
  const tick = dayLabel(week);
  return {
    key: week,
    tick,
    name: `Week of ${tick}`,
    state: daysAfter(week, 7) > asOf ? 'so-far' : 'complete',
    values: [signUps],
  };
}

function runningTotal(values: number[]) {
  let total = 0;
  return values.map((value) => (total += value));
}

function WeeklyChart({source, stats}: {source: SourceRow | undefined; stats?: OperatorStats}) {
  const [read, setRead] = useState<number | null>(null);
  const weeks = source?.weeks ?? [];
  const activated = weeks.map((week) => week.activated);
  return (
    <div className='@container'>
      <PeriodBars
        bars={stats && weeks.map((week) => weekBar(week, stats.asOf))}
        series={SIGN_UPS}
        beside={[
          {label: 'Activated', values: activated},
          {label: 'Activated so far', values: runningTotal(activated), drawnAs: 'steps'},
        ]}
        currency={null}
        by='week'
        at={Math.min(read ?? Infinity, Math.max(0, weeks.length - 1))}
        isPicked={read !== null}
        onPick={setRead}
        label={`Sign-ups per week and accounts activated so far for ${source?.source ?? ALL_SOURCES}`}
      />
    </div>
  );
}

function WeeklyContent({stats}: {stats?: OperatorStats}) {
  const [chosen, setChosen] = useState(ALL_SOURCES);
  const rows = stats && rowsOf(stats);
  const source = rows?.find((row) => row.source === chosen) ?? rows?.[0];
  return (
    <div className='flex flex-col gap-4'>
      <div className='wide:max-w-side'>
        <SelectField
          label='Source'
          value={source?.source ?? ALL_SOURCES}
          onValueChange={setChosen}
          disabled={!rows}
          options={(rows ?? [{source: ALL_SOURCES}]).map((row) => ({
            value: row.source,
            label: row.source,
          }))}
        />
      </div>
      {source?.weeks.length === 0 ? (
        <HoldRoom room={[<WeeklyChart key='room' source={undefined} />]}>
          <Empty>No sign-ups yet.</Empty>
        </HoldRoom>
      ) : (
        <WeeklyChart key={source?.source} source={source} stats={stats} />
      )}
    </div>
  );
}

export function WeeklySection({read, place}: {read: StatsRead; place: SectionPlace}) {
  const isOpen = place === 'open';
  const stats = isOpen ? read.data : undefined;
  return (
    <StatsSection
      title='Sign-ups and activated accounts'
      description={
        <StaleLine title="Couldn't update the counts" failure={stats && read.failure}>
          Bars are sign-ups per week. The line is accounts activated so far.
        </StaleLine>
      }
      isRead={isOpen}
    >
      <SectionContent
        title="Couldn't load the stats"
        missing={isOpen && !stats ? read.failure : undefined}
        room={<WeeklyContent />}
      >
        <WeeklyContent stats={stats} />
      </SectionContent>
    </StatsSection>
  );
}

export function ReturningSection({read, place}: {read: StatsRead; place: SectionPlace}) {
  return (
    <ReadSection
      part='returning'
      title='Returning'
      description='Activated accounts that came back at least 21 days after their first import: they kept another import, or opened Wisp in the last 30 days.'
      what='the stats'
      read={read}
      place={place}
      bones={<ReturningBones />}
      waits={WITH_CHART}
    >
      {(stats) => <ReturningBars rows={rowsOf(stats)} />}
    </ReadSection>
  );
}

function ReturningBones() {
  return (
    <div>
      <div className='flex flex-col gap-3'>
        {Array.from({length: 4}, (_, index) => (
          <div key={index} className='flex flex-col gap-1.5'>
            <WordBone className='w-36 text-meta' />
            <ShareBar share={0} />
          </div>
        ))}
      </div>
      <WordBone className='mt-2 w-16 text-axis' />
    </div>
  );
}

function ReturningBars({rows}: {rows: SourceRow[]}) {
  const {ticks} = valueScale(
    rows.map((row) => row.returning),
    {smallest: 1},
  );
  const top = Math.max(...ticks);
  const labels = axisLabels(ticks, null, false);
  return (
    <div>
      <ul aria-label='Returning per source' className='flex flex-col gap-3'>
        {rows.map(({source, returning}) => (
          <li key={source} className='flex flex-col gap-1.5 text-meta text-ink'>
            <span className='flex items-baseline justify-between gap-4'>
              <span className='min-w-0 wrap-anywhere'>{source}</span>{' '}
              <span className='tabular-nums'>{formatCount(returning)}</span>
            </span>
            <ShareBar share={returning / top} />
          </li>
        ))}
      </ul>
      <div aria-hidden className='relative mt-2 h-[1lh] text-axis text-ink-quiet tabular-nums'>
        {ticks.map((tick, index) => (
          <span
            key={tick}
            className='absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full'
            style={{left: `${(tick / top) * 100}%`}}
          >
            {labels[index]}
          </span>
        ))}
      </div>
    </div>
  );
}

export function SourcesSection({read, place}: {read: StatsRead; place: SectionPlace}) {
  return (
    <ReadSection
      part='sources'
      title='By source'
      description="An account's source is the name in its sign-up link. Without one, it is the site that sent it, or else direct."
      what='the stats'
      read={read}
      place={place}
      bones={<TableBones count={5} />}
      waits={WITH_CHART}
    >
      {(stats) => (
        <DataTable
          label='Counts by source'
          head={['Source', 'Sign-ups', 'Activated', 'Returning']}
          isWide
          rows={rowsOf(stats).map((row) => ({
            key: row.source,
            cells: [row.source, ...[row.signUps, row.activated, row.returning].map(formatCount)],
          }))}
        />
      )}
    </ReadSection>
  );
}
