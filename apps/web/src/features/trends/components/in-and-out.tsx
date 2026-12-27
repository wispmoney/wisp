import {Link} from '@tanstack/react-router';
import type {ScopedSpendingPace} from '@wisp/contracts';
import {ArrowDownLeft, ArrowUpRight} from 'lucide-react';

import {Figure, FigureRoom} from '@/components/core/figure';
import {Mark} from '@/components/core/mark';
import {LoadingRows} from '@/components/shared/list-section';
import {flowLinks} from '@/features/banking/utils/spending-days';
import {useOpenerLinks} from '@/hooks/use-opener';
import {cn} from '@/utils/cn';
import {type FigureText, longestOf} from '@/utils/figure-text';
import {formatMoney} from '@/utils/money';

import {BreakdownPlace, BreakdownSection, PART, type ReportFigures} from './report-frame';
import {BreakdownText, ReportRows} from './report-rows';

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

const LOOK = 'min-h-control flex-col justify-center font-text';

export function LeftOverRoom({
  period,
  pace,
  fallbackCurrency,
}: Pick<ReportFigures, 'period' | 'pace' | 'fallbackCurrency'>) {
  if (!period.isRunning) return null;
  const amounts = [pace?.income ?? '1000', pace?.spending ?? '1000'].map((amount) =>
    formatMoney(Number(amount), pace?.baseCurrency ?? fallbackCurrency),
  );
  const longest = longestOf(amounts.map((text) => ({text})));
  return (
    <FigureRoom as='pair' longest={longest} className='w-full pb-1'>
      {Object.values(SO_FAR).map((label, index) => (
        <div key={label}>
          <span className={cn('flex', LOOK)}>
            <FlowFigure label={label} amount={amounts[index]} longest={longest} />
          </span>
        </div>
      ))}
    </FigureRoom>
  );
}

function FlowFigure({
  label,
  amount,
  longest,
}: {
  label: string;
  amount: string;
  longest: FigureText;
}) {
  return (
    <>
      <span className='text-detail text-ink-quiet'>{label}</span>
      <Figure size='stat' longest={longest} className='text-ink'>
        {amount}
      </Figure>
    </>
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
  const figures = [
    {label: SO_FAR.in, ...flows.in},
    {label: SO_FAR.out, ...flows.out},
  ];
  const longest = longestOf(figures.map(({amount}) => ({text: amount})));
  return (
    <FigureRoom as='pair' longest={longest} className='w-full pb-1' data-testid='left-over-so-far'>
      {figures.map(({key, label, amount, search}) => (
        <div key={key}>
          <Link
            {...linkFrom(key, {to: '/transactions', search})}
            className={cn(
              'hit-area flex rounded-focus focus-inside hit-side hover:text-action',
              LOOK,
            )}
          >
            <FlowFigure {...{label, amount, longest}} />
          </Link>
        </div>
      ))}
    </FigureRoom>
  );
}

export function InAndOut({
  figures: {pace, choice, failure, isTogether},
  columns,
}: {
  figures: ReportFigures;
  columns: HTMLElement | null;
}) {
  const flows = pace && flowsOf(pace, choice.accounts);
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
      <BreakdownSection name={NAME} scrollsAs={NAME}>
        {rows()}
      </BreakdownSection>
    </BreakdownPlace>
  );
}
