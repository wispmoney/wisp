import type {ReportPeriodQuery} from '@wisp/contracts';
import {Wallet} from 'lucide-react';
import {type Ref, useState} from 'react';

import {IconButton} from '@/components/core/icon-button';
import {PageTitle} from '@/components/core/page-title';
import {Tabs} from '@/components/core/tabs';
import {useReportAccounts} from '@/features/banking/api/use-report-accounts';
import {AccountChooser} from '@/features/banking/components/account-chooser';
import {PeriodStepper} from '@/features/banking/components/period-stepper';
import type {ShownPeriod} from '@/features/banking/utils/shown-period';

import type {TrendsSearch} from '../types/trends-search';

const TABS = [
  {value: 'spending', label: 'Spending'},
  {value: 'cash', label: 'Cash flow'},
];

export const TrendsTitle = () => <PageTitle>Trends</PageTitle>;

type TrendsHeaderProps = {
  ref: Ref<HTMLDivElement>;
  period: ShownPeriod;
  today: string;
  startDay: number;
  firstDate: string | undefined;
  accounts: string[] | undefined;
  tab: TrendsSearch['tab'];
  onPeriod: (period: ReportPeriodQuery) => void;
  onAccounts: (accounts: string[] | undefined) => void;
  onTab: (tab: TrendsSearch['tab']) => void;
  onAboutToOpen: (period: ShownPeriod) => void;
};

export function TrendsHeader({
  ref,
  period,
  today,
  startDay,
  firstDate,
  accounts,
  tab,
  onPeriod,
  onAccounts,
  onTab,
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
      <header className='flex flex-wrap items-center justify-between gap-x-2 pb-2'>
        <TrendsTitle />
        <div className='-mr-1.5 ml-auto flex items-center'>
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
        </div>
      </header>
      <div className='wide:max-w-side'>
        <Tabs
          label='Show'
          value={tab ?? 'spending'}
          onValueChange={(next) => onTab(next === 'cash' ? 'cash' : undefined)}
          items={TABS}
        />
      </div>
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
