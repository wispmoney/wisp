import {Link} from '@tanstack/react-router';
import type {OperatorCounts, OperatorErrorCode, OperatorStats} from '@wisp/contracts';
import {format} from 'date-fns';
import {LockKeyhole} from 'lucide-react';
import {useId, useState} from 'react';
import {Bar, BarChart, ComposedChart, LabelList, Line, XAxis, YAxis} from 'recharts';

import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from '@/components/ui/card';
import {ChartContainer, ChartTooltip} from '@/components/ui/chart';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {useLogOut} from '@/hooks/use-logout';

import {operatorRefusal, useOperatorStats} from '../api/use-operator-stats';
import {OperatorControls} from './operator-controls';
import {AiSpendPanel, BanksPanel, PanelCard, SpeedPanel, Table} from './operator-panels';

const ALL_SOURCES = 'All sources';
const SOURCE_LABEL_LENGTH = 18;

type Row = OperatorCounts & {source: string};

const weekLabel = (week: string) => format(parseCalendarDate(week), 'd MMM');
const sourceLabel = (source: string) =>
  source.length > SOURCE_LABEL_LENGTH ? `${source.slice(0, SOURCE_LABEL_LENGTH - 1)}…` : source;

export function StatsPage() {
  const {data, error, isPending, refetch} = useOperatorStats();
  if (isPending) return null;
  if (error) {
    const refusal = operatorRefusal(error);
    if (refusal) return <Refusal code={refusal} message={error.message} />;
    return <LoadErrorState title="Couldn't load the stats" error={error} onRetry={refetch} />;
  }
  return <Stats stats={data} />;
}

function Refusal({code, message}: {code: OperatorErrorCode; message: string}) {
  const {logOut, isPending} = useLogOut();
  const titles: Record<OperatorErrorCode, string> = {
    not_operator: 'This page is for the operator',
    operator_two_factor_off: 'Turn on two-factor authentication',
    operator_two_factor_session: 'Log in again with your code',
  };
  return (
    <StateMessage icon={LockKeyhole} title={titles[code]} description={message} titleAs='h2'>
      {code === 'operator_two_factor_off' && (
        <Button asChild>
          <Link to='/settings/security'>Open Security</Link>
        </Button>
      )}
      {code === 'operator_two_factor_session' && (
        <Button onClick={() => void logOut()} disabled={isPending}>
          Log out
        </Button>
      )}
    </StateMessage>
  );
}

function Stats({stats}: {stats: OperatorStats}) {
  const rows: Row[] = [{source: ALL_SOURCES, ...stats.total}, ...stats.sources];
  return (
    <div className='grid grid-cols-1 gap-3'>
      <p className='text-body-small text-muted-foreground'>
        Counts on {format(parseCalendarDate(stats.asOf), 'd MMMM yyyy')}. Accounts marked not
        counted are left out. Deleted accounts still count through their anonymous tally.
      </p>
      <WeeklyCard rows={rows} />
      <ReturningCard rows={rows} />
      <CountsTable rows={rows} />
      <AiSpendPanel />
      <BanksPanel />
      <SpeedPanel />
      <OperatorControls />
    </div>
  );
}

/** The smallest axis top, so a chart of zeros still has a scale. */
const MINIMUM_AXIS = 4;

/** Axis ticks from 0 past `top` in steps of 1, 2 or 5 times a power of ten, about four of them. */
function axisTicks(top: number): number[] {
  const magnitude = 10 ** Math.floor(Math.log10(top / 4));
  const step = [1, 2, 5, 10].map((factor) => factor * magnitude).find((size) => size * 4 >= top)!;
  const count = Math.ceil(top / step);
  return Array.from({length: count + 1}, (_, index) => Number((index * step).toFixed(6)));
}

function withActivatedToDate(weeks: OperatorCounts['weeks']) {
  let activatedToDate = 0;
  return weeks.map((week) => {
    activatedToDate += week.activated;
    return {...week, activatedToDate};
  });
}

function WeeklyCard({rows}: {rows: Row[]}) {
  const selectId = useId();
  const [source, setSource] = useState(ALL_SOURCES);
  const row = rows.find((candidate) => candidate.source === source) ?? rows[0];
  const data = withActivatedToDate(row.weeks);
  const ticks = axisTicks(
    Math.max(MINIMUM_AXIS, ...data.map((week) => Math.max(week.signUps, week.activatedToDate))) *
      1.1,
  );

  return (
    <Card>
      <CardHeader className='gap-3 sm:flex-row sm:items-start sm:justify-between'>
        <div className='grid gap-1.5'>
          <CardTitle>
            <h2>Sign-ups and activated accounts</h2>
          </CardTitle>
          <CardDescription>
            Bars are sign-ups per week. The line is accounts activated so far.
          </CardDescription>
        </div>
        <div className='grid gap-1.5 sm:w-56'>
          <label htmlFor={selectId} className='sr-only'>
            Source
          </label>
          <Select value={row.source} onValueChange={setSource}>
            <SelectTrigger id={selectId} className='max-sm:h-11'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {rows.map((option) => (
                <SelectItem key={option.source} value={option.source}>
                  {option.source}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent>
        {data.length === 0 ? (
          <p className='text-body-small text-muted-foreground'>No sign-ups yet.</p>
        ) : (
          <ChartContainer
            className='aspect-auto h-60 w-full'
            config={{
              signUps: {color: 'var(--color-chart-secondary)'},
              activatedToDate: {color: 'var(--color-chart-primary)'},
            }}
            role='img'
            aria-label={`Sign-ups per week and accounts activated so far for ${row.source}. The table below lists the totals.`}
            data-testid='weekly-chart'
          >
            <ComposedChart data={data} margin={{left: 0, right: 12, top: 16, bottom: 0}}>
              <XAxis
                dataKey='week'
                tickLine={false}
                axisLine={false}
                interval='preserveStartEnd'
                minTickGap={16}
                tickFormatter={weekLabel}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={36}
                domain={[0, ticks[ticks.length - 1]]}
                ticks={ticks}
                interval={0}
                tick={{className: 'numeric'}}
              />
              <ChartTooltip
                cursor={{fill: 'var(--color-foreground)', fillOpacity: 0.04}}
                content={({active, label}) => {
                  const week = data.find((item) => item.week === label);
                  if (!active || !week) return null;
                  return (
                    <div className='grid min-w-44 gap-1 rounded-md border bg-card p-2.5 text-body-small shadow-sm'>
                      <p className='font-semibold'>Week of {weekLabel(week.week)}</p>
                      <TooltipLine label='Sign-ups' value={week.signUps} />
                      <TooltipLine label='Activated' value={week.activated} />
                      <TooltipLine label='Activated so far' value={week.activatedToDate} />
                    </div>
                  );
                }}
              />
              <Bar
                dataKey='signUps'
                fill='var(--color-signUps)'
                stroke='var(--color-chart-secondary-edge)'
                maxBarSize={32}
                isAnimationActive={false}
              />
              <Line
                dataKey='activatedToDate'
                stroke='var(--color-activatedToDate)'
                strokeWidth={2}
                dot={false}
                type='stepAfter'
                isAnimationActive={false}
              />
            </ComposedChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}

function ReturningCard({rows}: {rows: Row[]}) {
  const ticks = axisTicks(Math.max(MINIMUM_AXIS, ...rows.map((row) => row.returning)));
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Returning</h2>
        </CardTitle>
        <CardDescription>
          Activated accounts that came back at least 21 days after their first import: they kept
          another import, or opened Wisp in the last 30 days.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer
          className='aspect-auto w-full'
          style={{height: rows.length * 36 + 40}}
          config={{returning: {color: 'var(--color-chart-primary)'}}}
          role='img'
          aria-label='Returning per source. The table below lists every number.'
          data-testid='returning-chart'
        >
          <BarChart data={rows} layout='vertical' margin={{left: 0, right: 96, top: 16, bottom: 0}}>
            <XAxis
              type='number'
              domain={[0, ticks[ticks.length - 1]]}
              ticks={ticks}
              interval={0}
              tickLine={false}
              axisLine={false}
              tick={{className: 'numeric'}}
            />
            <YAxis
              type='category'
              dataKey='source'
              tickLine={false}
              axisLine={false}
              width={128}
              tickFormatter={sourceLabel}
            />
            <Bar
              dataKey='returning'
              fill='var(--color-returning)'
              maxBarSize={20}
              isAnimationActive={false}
            >
              <LabelList
                dataKey='returning'
                position='right'
                className='fill-foreground numeric text-label'
              />
            </Bar>
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

function TooltipLine({label, value}: {label: string; value: number}) {
  return (
    <p className='flex justify-between gap-4'>
      <span className='text-muted-foreground'>{label}</span>
      <span className='numeric'>{value}</span>
    </p>
  );
}

function CountsTable({rows}: {rows: Row[]}) {
  return (
    <PanelCard
      title='By source'
      description={
        <>
          An account&apos;s source is its sign-up link&apos;s ref, else the site that sent it, else
          direct.
        </>
      }
      contentClassName='overflow-x-auto'
    >
      <Table
        label='Counts by source'
        head={['Source', 'Sign-ups', 'Activated', 'Returning']}
        wide
        ownScroll={false}
        firstCellClassName='max-w-48 truncate text-left'
        rows={rows.map((row) => ({
          key: row.source,
          title: row.source,
          cells: [row.source, row.signUps, row.activated, row.returning],
        }))}
      />
    </PanelCard>
  );
}
