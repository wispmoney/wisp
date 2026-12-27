import type {ReportPeriodQuery} from '@wisp/contracts';
import {Wallet} from 'lucide-react';
import {type Ref, useState} from 'react';

import {IconButton} from '@/components/core/icon-button';
import {PageSwitch} from '@/components/core/page-switch';
import {PageTitle} from '@/components/core/page-title';
import {OutlineControls} from '@/components/shared/outline';
import {useReportAccounts} from '@/features/banking/api/use-report-accounts';
import {AccountChooser} from '@/features/banking/components/account-chooser';
import {PeriodStepper} from '@/features/banking/components/period-stepper';
import type {ShownPeriod} from '@/features/banking/utils/shown-period';

import type {TrendsSearch, TrendsView} from '../types/trends-search';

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
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const choices = useReportAccounts();
  return (
    <div
      ref={ref}
      data-opener-part='header'
      className='pinned-paper top-0 z-20 pb-2 short:top-auto'
    >
      <header className='flex flex-wrap items-center justify-between gap-x-2 max-md:pb-px wide:pb-2'>
        <TrendsTitle />
        <OutlineControls isOff={!hasFigures} className='-mr-1.5 ml-auto flex items-center'>
          <PeriodStepper {...{period, today, startDay, firstDate, onPeriod, onAboutToOpen}} />
          <IconButton
            label={accounts ? `Accounts, ${accounts.length} chosen` : 'Accounts, all'}
            icon={<Wallet />}
            aria-haspopup='dialog'
            onClick={(event) => {
              setOpener(event.currentTarget);
              setIsOpen(true);
            }}
          />
        </OutlineControls>
      </header>
      <PageSwitch
        label='Show'
        value={view}
        onValueChange={(next) =>
          onView(next === 'spending' ? undefined : (next as TrendsSearch['view']))
        }
        items={TABS}
      />
      <AccountChooser
        open={isOpen}
        opener={opener}
        onClose={() => setIsOpen(false)}
        accounts={choices.accounts}
        failure={choices.failure}
        value={accounts}
        onChoose={onAccounts}
      />
    </div>
  );
}
