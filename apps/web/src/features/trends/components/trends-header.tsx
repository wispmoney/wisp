import type {ReportPeriodQuery} from '@wisp/contracts';
import type {Ref} from 'react';

import {PageSwitch} from '@/components/core/page-switch';
import {PageTitle} from '@/components/core/page-title';
import {TitleLine} from '@/components/core/title-line';
import {OutlineControls} from '@/components/shared/outline';
import {PeriodStepper} from '@/features/banking/components/period-stepper';
import type {ShownPeriod} from '@/features/banking/utils/shown-period';

import type {TrendsSearch, TrendsView} from '../types/trends-search';
import {AccountsButton} from './accounts-button';

const TABS = [
  {value: 'spending', label: 'Spending'},
  {value: 'income', label: 'Income'},
  {value: 'left-over', label: 'Left over'},
  {value: 'balance', label: 'Balance'},
] satisfies {value: TrendsView; label: string}[];

export const TrendsTitle = () => <PageTitle>Trends</PageTitle>;

type TrendsHeaderProps = {
  hasFigures: boolean;
  ref: Ref<HTMLDivElement>;
  period: ShownPeriod;
  today: string;
  startDay: number;
  firstDate: string | undefined;
  accounts: string[] | undefined;
  view: TrendsView;
  onPeriod: (period: ReportPeriodQuery) => void;
  onAccounts: (accounts: string[] | undefined) => void;
  onView: (view: TrendsSearch['view']) => void;
  onAboutToOpen: (period: ShownPeriod) => void;
};

export function TrendsHeader({
  ref,
  hasFigures,
  period,
  today,
  startDay,
  firstDate,
  accounts,
  view,
  onPeriod,
  onAccounts,
  onView,
  onAboutToOpen,
}: TrendsHeaderProps) {
  return (
    <div
      ref={ref}
      data-opener-part='header'
      className='pinned-paper top-0 z-20 pb-2 short:top-auto'
    >
      <header className='flex max-md:pb-px wide:pb-2'>
        <TitleLine
          serifTitle='Trends'
          tools={
            <OutlineControls
              isOff={!hasFigures}
              className='-mr-1.5 flex grow items-center justify-between'
            >
              <PeriodStepper {...{period, today, startDay, firstDate, onPeriod, onAboutToOpen}} />
              <AccountsButton chosen={accounts} onChoose={onAccounts} />
            </OutlineControls>
          }
        >
          <TrendsTitle />
        </TitleLine>
      </header>
      <PageSwitch
        label='Show'
        value={view}
        onValueChange={(next) =>
          onView(next === 'spending' ? undefined : (next as TrendsSearch['view']))
        }
        items={TABS}
      />
    </div>
  );
}
