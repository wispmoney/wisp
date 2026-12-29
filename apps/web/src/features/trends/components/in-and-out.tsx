import {Link} from '@tanstack/react-router';
import type {ScopedSpendingPace} from '@wisp/contracts';
import {ArrowDownLeft, ArrowUpRight} from 'lucide-react';
import {type ReactNode, useRef} from 'react';

import {Figure, FigureRoom} from '@/components/core/figure';
import {Mark} from '@/components/core/mark';
import {LoadingRows} from '@/components/shared/list-section';
import {flowLinks, ninesOver} from '@/features/banking/utils/spending-days';
import {type KeptRoom, useSettledRoom} from '@/hooks/use-kept-room';
import {useOpenerLinks} from '@/hooks/use-opener';
import {cn} from '@/utils/cn';
import {longestOf} from '@/utils/figure-text';
import {formatMoney} from '@/utils/money';

import {BreakdownPlace, BreakdownSection, PART, type ReportFigures} from './report-frame';
import {PART as BREAKDOWN, BreakdownText, ReportRows} from './report-rows';
import {UncountedNote} from './uncounted-note';

const NAME = 'In and out';

const flowsOf = (pace: ScopedSpendingPace, chosen: string[] | undefined) => {
  const day = pace.scope.through ?? pace.end;
  const flow = (key: 'INCOME' | 'SPENDING', amount: string | null) => ({
    key,
    amount: formatMoney(Number(amount ?? 0), pace.baseCurrency),
    search: flowLinks([key], pace, day, chosen).through,
  });
  return {in: flow('INCOME', pace.income), out: flow('SPENDING', pace.spending)};
};

const SO_FAR = {in: 'In so far', out: 'Out so far'} as const;
type Side = keyof typeof SO_FAR;

function FlowPair({
  amounts,
  currency,
  wrap,
  ...data
}: {
  amounts?: Record<Side, string>;
  currency: string | null;
  wrap: (side: Side, look: string, figure: ReactNode) => ReactNode;
  'data-testid'?: string;
}) {
  const sample = formatMoney(ninesOver([]) / 100, currency);
  const {in: came = sample, out: went = sample} = amounts ?? {};
  const longest = longestOf([{text: came}, {text: went}]);
  const figure = (side: Side, amount: string) => (
    <div>
      {wrap(
        side,
        'flex min-h-control flex-col justify-center font-text',
        <>
          <span className='text-detail text-ink-quiet'>{SO_FAR[side]}</span>
          <Figure size='stat' longest={longest} className='text-ink'>
            {amount}
          </Figure>
        </>,
      )}
    </div>
  );
  return (
    <FigureRoom as='pair' longest={{text: sample}} className='w-full pb-3.5' {...data}>
      {figure('in', came)}
      {figure('out', went)}
    </FigureRoom>
  );
}

export function LeftOverRoom({
  pace,
  fallbackCurrency,
}: Pick<ReportFigures, 'pace' | 'fallbackCurrency'>) {
  return (
    <FlowPair
      currency={pace?.baseCurrency ?? fallbackCurrency}
      wrap={(_side, look, figure) => <span className={look}>{figure}</span>}
    />
  );
}

export function LeftOverSoFar({
  pace,
  chosen,
}: {
  pace: ScopedSpendingPace;
  chosen: string[] | undefined;
}) {
  const linkFrom = useOpenerLinks(PART);
  const flows = flowsOf(pace, chosen);
  return (
    <FlowPair
      data-testid='left-over-so-far'
      amounts={{in: flows.in.amount, out: flows.out.amount}}
      currency={pace.baseCurrency}
      wrap={(side, look, figure) => (
        <Link
          {...linkFrom(flows[side].key, {to: '/transactions', search: flows[side].search})}
          className={cn('hit-area rounded-focus focus-inside hit-side hover:text-action', look)}
        >
          {figure}
        </Link>
      )}
    />
  );
}

export function InAndOut({
  figures,
  columns,
  room,
}: {
  figures: ReportFigures;
  columns: HTMLElement | null;
  room: KeptRoom;
}) {
  const {pace, choice, failure, isTogether, round} = figures;
  const flows = pace && flowsOf(pace, choice.accounts);
  const section = useRef<HTMLElement>(null);
  useSettledRoom(room, columns, {
    isSettled: !isTogether && Boolean(flows ?? failure),
    answer: round,
    start: section,
  });

  const rows = () => {
    if (flows)
      return (
        <ReportRows
          items={[
            {...flows.in, label: 'In', icon: <ArrowDownLeft />},
            {...flows.out, label: 'Out', icon: <ArrowUpRight />},
          ]}
          rowOf={({key, label, icon, amount, search}) => ({
            key,
            label,
            amount,
            mark: <Mark icon={icon} size='row' />,
            link: {to: '/transactions', search},
          })}
        />
      );
    if (failure)
      return <BreakdownText>In and out appear once what is left over loads.</BreakdownText>;
    return <LoadingRows label='Loading what came in and went out' count={2} />;
  };
  return (
    <BreakdownPlace columns={columns} label={NAME} isTogether={isTogether} count={2}>
      <BreakdownSection
        ref={section}
        name={NAME}
        scrollsAs={NAME}
        note={<UncountedNote endsList figures={figures} part={BREAKDOWN} />}
      >
        {rows()}
      </BreakdownSection>
    </BreakdownPlace>
  );
}
