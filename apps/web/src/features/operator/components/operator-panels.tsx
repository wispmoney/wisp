import {
  type AiCallKind,
  type OperatorAiSpend,
  type OperatorBanks,
  type OperatorWebVital,
  type OperatorWebVitals,
  WEB_VITAL_METRICS,
  type WebVitalMetric,
} from '@wisp/contracts';
import {format} from 'date-fns';
import type {ReactNode} from 'react';

import {DataTable} from '@/components/core/data-table';
import {Meter} from '@/components/core/meter';
import {formatCurrency} from '@/utils/format-currency';
import {parseCalendarDate} from '@/utils/month';

import {Empty, Part, ReadSection, type SectionPlace, type SectionRead} from './stats-section';

const KIND_LABELS: Record<AiCallKind, string> = {
  CATEGORIZE: 'Categorizing',
  CATEGORIZE_AFTER_LOOKUP: 'Categorizing after a merchant lookup',
  MERCHANT_IDENTIFICATION: 'Identifying merchants',
  MERCHANT_SITE_CHECK: 'Checking merchant websites',
  COLUMN_MAPPER: "Reading a file's columns",
};

const PROBLEM_SHARE = 0.8;

const usd = (amount: number) => formatCurrency(amount, 'USD');
const count = (value: number) => value.toLocaleString();
const dayLabel = (day: string) => format(parseCalendarDate(day), 'd MMM yyyy');
const Whole = ({children}: {children: ReactNode}) => (
  <span className='whitespace-nowrap'>{children}</span>
);

export function AiSpendSection({
  read,
  place,
}: {
  read: SectionRead<OperatorAiSpend>;
  place: SectionPlace;
}) {
  return (
    <ReadSection
      title='AI spend'
      description='Model calls at list price, from every account.'
      failedTitle="Couldn't load the AI spend"
      read={read}
      place={place}
    >
      {(spend) => <AiSpend spend={spend} />}
    </ReadSection>
  );
}

function AiSpend({spend}: {spend: OperatorAiSpend}) {
  const {spentUsd, creditUsd, unpricedCalls} = spend;
  const [from, to] = [spend.periodStart, spend.periodEnd].map((day) =>
    format(parseCalendarDate(day), 'd MMM'),
  );
  return (
    <>
      <div className='flex flex-col gap-2'>
        <p className='text-meta text-pretty text-ink-quiet tabular-nums'>
          <span className='text-stat whitespace-nowrap text-ink'>{usd(spentUsd)}</span>{' '}
          <span>
            of the {usd(creditUsd)} credit from {from} to {to}
          </span>
        </p>
        <Meter
          label='AI spend against the credit'
          value={spentUsd}
          max={creditUsd}
          valueText={`${usd(spentUsd)} of ${usd(creditUsd)}`}
          tone={spentUsd >= PROBLEM_SHARE * creditUsd ? 'problem' : 'usual'}
        />
        {unpricedCalls > 0 && (
          <p className='text-detail text-pretty text-ink-quiet'>
            {count(unpricedCalls)} {unpricedCalls === 1 ? 'call' : 'calls'} used a model without a
            list price and {unpricedCalls === 1 ? "isn't" : "aren't"} in the total.
          </p>
        )}
      </div>
      {spend.kinds.length === 0 ? (
        <Empty>No model calls since {from}.</Empty>
      ) : (
        <DataTable
          label='AI spend by use'
          head={['Use', 'Calls', 'Cost']}
          rows={spend.kinds.map(({kind, calls, costUsd}) => ({
            key: kind,
            cells: [KIND_LABELS[kind], count(calls), usd(costUsd)],
          }))}
        />
      )}
    </>
  );
}

export function BanksSection({
  read,
  place,
}: {
  read: SectionRead<OperatorBanks>;
  place: SectionPlace;
}) {
  return (
    <ReadSection
      title='Banks to add or fix'
      description='From counted accounts. Each list has the most first.'
      failedTitle="Couldn't load the banks"
      read={read}
      place={place}
    >
      {({requests, layouts, misses}) => (
        <>
          <Part title='Tell us your bank requests'>
            {requests.length === 0 ? (
              <Empty>No requests yet.</Empty>
            ) : (
              <DataTable
                label='Tell us your bank requests'
                isWide
                head={['Bank', 'Countries', 'Requests', 'Accounts', 'PDF only']}
                rows={requests.map((bank) => ({
                  key: bank.bank,
                  cells: [
                    bank.bank,
                    bank.countries.join(', '),
                    count(bank.requests),
                    count(bank.accounts),
                    count(bank.pdfOnlyAccounts),
                  ],
                }))}
              />
            )}
          </Part>
          <Part
            title='Saved layouts'
            description='Column layouts that account owners confirmed, grouped by the bank they chose.'
          >
            {layouts.length === 0 ? (
              <Empty>No saved layouts yet.</Empty>
            ) : (
              <DataTable
                label='Saved layouts'
                head={['Bank', 'Layouts', 'Accounts']}
                rows={layouts.map((bank) => ({
                  key: bank.bank,
                  cells: [bank.bank, count(bank.layouts), count(bank.accounts)],
                }))}
              />
            )}
          </Part>
          <Part
            title='Missed built-in layouts'
            description="Files from a verified bank that none of that bank's layouts could read."
          >
            {misses.length === 0 ? (
              <Empty>No missed files.</Empty>
            ) : (
              <DataTable
                label='Missed built-in layouts'
                head={['Bank', 'Files', 'Accounts', 'Latest']}
                rows={misses.map((bank) => ({
                  key: bank.bankId,
                  cells: [
                    bank.bank,
                    count(bank.misses),
                    count(bank.accounts),
                    <Whole key='latest'>{dayLabel(bank.lastOn)}</Whole>,
                  ],
                }))}
              />
            )}
          </Part>
        </>
      )}
    </ReadSection>
  );
}

const formatVital = (metric: WebVitalMetric, value: number) =>
  metric === 'CLS' ? value.toFixed(2) : `${Math.round(value).toLocaleString('en')} ms`;

export function SpeedSection({
  read,
  place,
}: {
  read: SectionRead<OperatorWebVitals>;
  place: SectionPlace;
}) {
  return (
    <ReadSection
      title='Speed on real devices'
      description='The 75th percentile of each measure per page over the last 28 days, with its number of samples.'
      failedTitle="Couldn't load the speed"
      read={read}
      place={place}
    >
      {(speed) => <Speed speed={speed} />}
    </ReadSection>
  );
}

function Speed({speed}: {speed: OperatorWebVitals}) {
  const routes = new Map<string, Partial<Record<WebVitalMetric, OperatorWebVital>>>();
  for (const vital of speed.vitals)
    routes.set(vital.route, {...routes.get(vital.route), [vital.metric]: vital});
  if (routes.size === 0) return <Empty>No samples yet.</Empty>;
  return (
    <>
      <p className='text-meta text-ink'>
        {dayLabel(speed.from)} to {dayLabel(speed.to)}
      </p>
      <DataTable
        label='Speed per page'
        isWide
        head={['Page', ...WEB_VITAL_METRICS]}
        rows={[...routes].map(([route, vitals]) => ({
          key: route,
          cells: [
            route,
            ...WEB_VITAL_METRICS.map((metric) => {
              const vital = vitals[metric];
              if (!vital)
                return (
                  <span key={metric} className='whitespace-nowrap text-ink-quiet'>
                    No samples
                  </span>
                );
              return (
                <span key={metric} className='flex flex-col whitespace-nowrap'>
                  <span>{formatVital(metric, vital.p75)}</span>
                  <span className='text-detail text-ink-quiet'>
                    {count(vital.samples)} {vital.samples === 1 ? 'sample' : 'samples'}
                  </span>
                </span>
              );
            }),
          ],
        }))}
      />
    </>
  );
}
