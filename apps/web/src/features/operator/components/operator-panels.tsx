import type {UseQueryResult} from '@tanstack/react-query';
import {
  type AiCallKind,
  type OperatorWebVital,
  WEB_VITAL_METRICS,
  type WebVitalMetric,
} from '@wisp/contracts';
import {format} from 'date-fns';
import type {ReactNode} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from '@/components/ui/card';
import {ScrollArea, ScrollBar} from '@/components/ui/scroll-area';
import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import type {HttpError} from '@/utils/api';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {
  useOperatorAiSpend,
  useOperatorBanks,
  useOperatorWebVitals,
} from '../api/use-operator-panels';

const KIND_LABELS: Record<AiCallKind, string> = {
  CATEGORIZE: 'Categorizing',
  CATEGORIZE_AFTER_LOOKUP: 'Categorizing after a merchant lookup',
  MERCHANT_IDENTIFICATION: 'Identifying merchants',
  MERCHANT_SITE_CHECK: 'Checking merchant websites',
  COLUMN_MAPPER: "Reading a file's columns",
};

const TABLE =
  'w-full text-right text-body [&_td]:px-2 [&_td]:py-1.5 [&_td+td]:numeric [&_th]:px-2 [&_th]:py-2 [&_th]:font-medium [&_th]:whitespace-nowrap';
const NAME_CELL = 'max-w-48 text-left wrap-anywhere';

const usd = (amount: number) => formatCurrency(amount, 'USD');
const dayLabel = (day: string) => format(parseCalendarDate(day), 'd MMM yyyy');

export function PanelCard({
  title,
  description,
  contentClassName = 'grid gap-5',
  children,
}: {
  title: string;
  description: ReactNode;
  contentClassName?: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className={contentClassName}>{children}</CardContent>
    </Card>
  );
}

function Loaded<T>({
  query,
  failure,
  children,
}: {
  query: UseQueryResult<T, HttpError>;
  failure: string;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return null;
  if (query.error)
    return (
      <LoadErrorState size='section' title={failure} error={query.error} onRetry={query.refetch} />
    );
  return children(query.data);
}

function Empty({children}: {children: ReactNode}) {
  return <p className='text-body-small text-muted-foreground'>{children}</p>;
}

export function Table({
  label,
  head,
  rows,
  wide = false,
  firstCellClassName = NAME_CELL,
}: {
  label: string;
  head: string[];
  rows: {key: string; title?: string; cells: ReactNode[]}[];
  wide?: boolean;
  firstCellClassName?: string;
}) {
  const table = (
    <table className={cn(TABLE, wide && 'min-w-120')} aria-label={label}>
      <thead className='text-body-small text-muted-foreground'>
        <tr>
          {head.map((name, index) => (
            <th key={name} className={index === 0 ? 'text-left' : undefined}>
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className='divide-y'>
        {rows.map((row) => (
          <tr key={row.key}>
            {row.cells.map((cell, index) => (
              <td
                key={index}
                className={index === 0 ? firstCellClassName : undefined}
                title={index === 0 ? row.title : undefined}
              >
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <ScrollArea type='auto'>
      {table}
      <ScrollBar orientation='horizontal' />
    </ScrollArea>
  );
}

export function AiSpendPanel() {
  const query = useOperatorAiSpend();
  return (
    <PanelCard title='AI spend' description='Model calls at list price, from every account.'>
      <Loaded query={query} failure="Couldn't load the AI spend">
        {(spend) => {
          const share = Math.min(1, spend.spentUsd / spend.creditUsd);
          const [from, to] = [spend.periodStart, spend.periodEnd].map((day) =>
            format(parseCalendarDate(day), 'd MMM'),
          );
          return (
            <>
              <div className='grid gap-2'>
                <p className='text-body'>
                  <span className='numeric text-section-title font-semibold'>
                    {usd(spend.spentUsd)}
                  </span>{' '}
                  <span className='text-muted-foreground'>
                    of the {usd(spend.creditUsd)} credit from {from} to {to}
                  </span>
                </p>
                <div
                  role='meter'
                  aria-label='AI spend against the credit'
                  aria-valuemin={0}
                  aria-valuemax={spend.creditUsd}
                  aria-valuenow={Math.min(spend.spentUsd, spend.creditUsd)}
                  aria-valuetext={`${usd(spend.spentUsd)} of ${usd(spend.creditUsd)}`}
                  className='h-2 overflow-hidden rounded-full bg-sunk'
                >
                  <div
                    className={
                      share >= 0.8 ? 'h-full bg-destructive' : 'h-full bg-(--color-chart-primary)'
                    }
                    style={{width: `${share * 100}%`}}
                  />
                </div>
                {spend.unpricedCalls > 0 && (
                  <p className='text-body-small text-muted-foreground'>
                    {spend.unpricedCalls} {spend.unpricedCalls === 1 ? 'call' : 'calls'} used a
                    model without a list price and {spend.unpricedCalls === 1 ? "isn't" : "aren't"}{' '}
                    in the total.
                  </p>
                )}
              </div>
              {spend.kinds.length === 0 ? (
                <Empty>No model calls since {from}.</Empty>
              ) : (
                <Table
                  label='AI spend by use'
                  head={['Use', 'Calls', 'Cost']}
                  rows={spend.kinds.map((kind) => ({
                    key: kind.kind,
                    cells: [KIND_LABELS[kind.kind], kind.calls, usd(kind.costUsd)],
                  }))}
                />
              )}
            </>
          );
        }}
      </Loaded>
    </PanelCard>
  );
}

export function BanksPanel() {
  const query = useOperatorBanks();
  return (
    <PanelCard
      title='Banks to add or fix'
      description='From counted accounts. Each list has the most first.'
    >
      <Loaded query={query} failure="Couldn't load the banks">
        {(banks) => (
          <>
            <section className='grid gap-2'>
              <h3 className='text-body font-medium'>Tell us your bank requests</h3>
              {banks.requests.length === 0 ? (
                <Empty>No requests yet.</Empty>
              ) : (
                <Table
                  label='Tell us your bank requests'
                  wide
                  head={['Bank', 'Countries', 'Requests', 'Accounts', 'PDF only']}
                  rows={banks.requests.map((bank) => ({
                    key: bank.bank,
                    cells: [
                      bank.bank,
                      bank.countries.join(', '),
                      bank.requests,
                      bank.accounts,
                      bank.pdfOnlyAccounts,
                    ],
                  }))}
                />
              )}
            </section>
            <section className='grid gap-2'>
              <h3 className='text-body font-medium'>Saved layouts</h3>
              <p className='text-body-small text-muted-foreground'>
                Column layouts that account owners confirmed, grouped by the bank they chose.
              </p>
              {banks.layouts.length === 0 ? (
                <Empty>No saved layouts yet.</Empty>
              ) : (
                <Table
                  label='Saved layouts'
                  head={['Bank', 'Layouts', 'Accounts']}
                  rows={banks.layouts.map((bank) => ({
                    key: bank.bank,
                    cells: [bank.bank, bank.layouts, bank.accounts],
                  }))}
                />
              )}
            </section>
            <section className='grid gap-2'>
              <h3 className='text-body font-medium'>Missed built-in layouts</h3>
              <p className='text-body-small text-muted-foreground'>
                Files from a verified bank that none of that bank&apos;s layouts could read.
              </p>
              {banks.misses.length === 0 ? (
                <Empty>No missed files.</Empty>
              ) : (
                <Table
                  label='Missed built-in layouts'
                  head={['Bank', 'Files', 'Accounts', 'Latest']}
                  rows={banks.misses.map((bank) => ({
                    key: bank.bankId,
                    cells: [bank.bank, bank.misses, bank.accounts, dayLabel(bank.lastOn)],
                  }))}
                />
              )}
            </section>
          </>
        )}
      </Loaded>
    </PanelCard>
  );
}

const formatVital = (metric: WebVitalMetric, value: number) =>
  metric === 'CLS' ? value.toFixed(2) : `${Math.round(value).toLocaleString('en')} ms`;

export function SpeedPanel() {
  const query = useOperatorWebVitals();
  return (
    <PanelCard
      title='Speed on real devices'
      description='The 75th percentile of each measure per page over the last 28 days, with its number of samples.'
    >
      <Loaded query={query} failure="Couldn't load the speed">
        {(speed) => {
          const routes = new Map<string, Partial<Record<WebVitalMetric, OperatorWebVital>>>();
          for (const vital of speed.vitals) {
            routes.set(vital.route, {...routes.get(vital.route), [vital.metric]: vital});
          }
          if (routes.size === 0) return <Empty>No samples yet.</Empty>;
          return (
            <>
              <p className='text-body-small text-muted-foreground'>
                {dayLabel(speed.from)} to {dayLabel(speed.to)}
              </p>
              <Table
                label='Speed per page'
                wide
                head={['Page', ...WEB_VITAL_METRICS]}
                rows={[...routes].map(([route, vitals]) => ({
                  key: route,
                  cells: [
                    route,
                    ...WEB_VITAL_METRICS.map((metric) => {
                      const vital = vitals[metric];
                      if (!vital)
                        return (
                          <span key={metric} className='text-muted-foreground'>
                            No samples
                          </span>
                        );
                      return (
                        <span key={metric} className='grid whitespace-nowrap'>
                          <span>{formatVital(metric, vital.p75)}</span>
                          <span className='text-body-small text-muted-foreground'>
                            {vital.samples} {vital.samples === 1 ? 'sample' : 'samples'}
                          </span>
                        </span>
                      );
                    }),
                  ],
                }))}
              />
            </>
          );
        }}
      </Loaded>
    </PanelCard>
  );
}
