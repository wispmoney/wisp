import type {ReportPeriodQuery} from '@wisp/contracts';
import {ChevronDown, ChevronLeft, ChevronRight, Wallet} from 'lucide-react';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {IconButton} from '@/components/core/icon-button';
import {Tabs} from '@/components/core/tabs';
import {useWide} from '@/components/core/use-wide';
import {WidestLabel} from '@/components/core/widest-label';
import {useReportAccounts} from '@/features/banking/api/use-report-accounts';
import {AccountChooser} from '@/features/banking/components/account-chooser';
import {PeriodChooser} from '@/features/banking/components/period-chooser';

import type {TrendsSearch} from '../types/trends-search';
import {type ShownPeriod, besidePeriod, longestNames, shortName} from '../utils/shown-period';

const TABS = [
  {value: 'spending', label: 'Spending'},
  {value: 'cash', label: 'Cash flow'},
];

export function TrendsTitle() {
  return (
    <h1 className='pt-display-top font-display text-title text-[length:var(--text-title-fit)] text-ink outline-none'>
      Trends
    </h1>
  );
}

type TrendsHeaderProps = {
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
  const wide = useWide();
  const [opened, setOpened] = useState<{layer: 'period' | 'accounts'; from: HTMLElement}>();
  const [isOpen, setIsOpen] = useState(false);
  const open = (layer: 'period' | 'accounts', from: HTMLElement) => {
    setOpened({layer, from});
    setIsOpen(true);
  };
  const close = () => setIsOpen(false);
  const choices = useReportAccounts();

  const calendar = {today, startDay};
  const exists = ({start, end}: ShownPeriod) =>
    start <= today && (firstDate === undefined || end >= firstDate);
  const step = (direction: -1 | 1) => {
    const next = besidePeriod(period, direction, calendar);
    const prepare = (one: ShownPeriod) => exists(one) && onAboutToOpen(one);
    return {
      locked: !exists(next),
      onPointerEnter: () => prepare(next),
      onFocus: () => prepare(next),
      onClick: () => {
        onPeriod(next.query);
        prepare(besidePeriod(next, direction, calendar));
      },
    };
  };
  const noun = period.interval === 'custom' ? 'period' : period.interval;
  const nameOf = wide ? ({name}: ShownPeriod) => name : shortName;

  return (
    <div data-opener-part='header' className='pinned-paper top-0 z-20 pb-2 short:top-auto'>
      <header className='flex flex-wrap items-center justify-between gap-x-2 pb-2'>
        <TrendsTitle />
        <div className='-mr-1.5 ml-auto flex items-center'>
          <IconButton label={`Previous ${noun}`} icon={<ChevronLeft />} {...step(-1)} />
          <Button
            variant='soft'
            trailingIcon={<ChevronDown aria-hidden />}
            aria-haspopup='dialog'
            aria-label={`Period, ${nameOf(period)}`}
            data-testid='period-button'
            onClick={(event) => open('period', event.currentTarget)}
          >
            <WidestLabel labels={longestNames(period, nameOf, today)} className='text-center'>
              {nameOf(period)}
            </WidestLabel>
          </Button>
          <IconButton label={`Next ${noun}`} icon={<ChevronRight />} {...step(1)} />
          <IconButton
            label={accounts ? `Accounts, ${accounts.length} chosen` : 'Accounts, all'}
            icon={<Wallet />}
            aria-haspopup='dialog'
            onClick={(event) => open('accounts', event.currentTarget)}
          />
        </div>
      </header>
      <p aria-live='polite' className='sr-only'>
        {period.name}
      </p>
      <div className='wide:max-w-side'>
        <Tabs
          label='Show'
          value={tab ?? 'spending'}
          onValueChange={(next) => onTab(next === 'cash' ? 'cash' : undefined)}
          items={TABS}
        />
      </div>
      <PeriodChooser
        open={isOpen && opened?.layer === 'period'}
        opener={opened?.from ?? null}
        onClose={close}
        today={today}
        startDay={startDay}
        value={period.query}
        onChoose={onPeriod}
      />
      <AccountChooser
        open={isOpen && opened?.layer === 'accounts'}
        opener={opened?.from ?? null}
        onClose={close}
        accounts={choices.accounts}
        failure={choices.failure}
        value={accounts}
        onChoose={onAccounts}
      />
    </div>
  );
}
