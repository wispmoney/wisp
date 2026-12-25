import {Link, useNavigate} from '@tanstack/react-router';
import type {ScopedSpendingPace} from '@wisp/contracts';
import {ArrowDownLeft, ArrowUpRight, CalendarDays, ChevronDown} from 'lucide-react';
import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {Figure, FigureRoom} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {Menu, MenuRadioGroup, MenuRadioItem} from '@/components/core/menu';
import {useWide} from '@/components/core/use-wide';
import type {NewAccounts} from '@/features/banking/components/spending-comparison';
import {SpendingNotes} from '@/features/banking/components/spending-notes';
import {SpendingReading} from '@/features/banking/components/spending-reading';
import {flowDrill} from '@/features/banking/utils/drill-links';
import {
  longestRange,
  monthName,
  ownerMonthStart,
  ownerMonthStarts,
} from '@/features/banking/utils/owner-months';
import type {ScopeNotes} from '@/features/banking/utils/scope-notes';
import {chosenAccounts, comparedCents, ninesOver} from '@/features/banking/utils/spending-days';
import {useCurrentAccount} from '@/hooks/use-current-account';
import type {Failure} from '@/hooks/use-held-failure';
import {type OpenerLink, useOpenerLinks} from '@/hooks/use-opener';
import {cn} from '@/utils/cn';
import {rangeLabel} from '@/utils/day-labels';
import {type FigureText, longestOf} from '@/utils/figure-text';
import {centsMoney, toCents} from '@/utils/money';

import type {HomeSearch} from '../utils/home-search';

type SpendingPanelProps = {
  today: string;
  search: HomeSearch;
  pace: ScopedSpendingPace | undefined;
  shown: ScopedSpendingPace | undefined;
  room: ScopedSpendingPace[];
  unscoped: ScopedSpendingPace | undefined;
  isRoomKnown: boolean;
  reachable: ScopeNotes[];
  startedAccounts: NewAccounts;
  fallbackCurrency: string;
  failure: Failure | undefined;
  names: (id: string) => string;
};

export function SpendingPanel({
  today,
  search,
  pace,
  shown,
  room,
  unscoped,
  isRoomKnown,
  reachable,
  startedAccounts,
  fallbackCurrency,
  failure,
  names,
}: SpendingPanelProps) {
  const failed = pace ? undefined : failure;
  return (
    <section
      aria-label='Spending'
      data-opener-part='spending'
      data-testid='spending'
      className='@container'
    >
      <TitleRow today={today} pace={pace} />
      <SpendingNotes
        part='spending'
        counted={failed ? undefined : shown}
        reachable={failed ? [] : reachable}
        chosen={search.accounts}
        names={names}
      />
      {failed ? (
        <FailedLoad
          title="Couldn't load this month's spending"
          failure={failed}
          className='min-h-reading'
        />
      ) : (
        <SpendingReading
          key={search.accounts?.join() ?? 'all'}
          part='spending'
          today={today}
          pace={pace}
          unscoped={unscoped}
          room={room}
          startedAccounts={startedAccounts}
          fallbackCurrency={fallbackCurrency}
          names={names}
          chosen={search.accounts}
          openDay={search.day}
          noData={pace ? `No data for ${monthName(pace.start, pace.end)} yet` : ''}
        >
          <Stats
            today={today}
            pace={pace}
            period={search.period}
            chosen={search.accounts}
            room={room}
            isRoomKnown={isRoomKnown}
            fallbackCurrency={fallbackCurrency}
          />
        </SpendingReading>
      )}
    </section>
  );
}

function TitleRow({today, pace}: {today: string; pace: ScopedSpendingPace | undefined}) {
  const wide = useWide();
  const navigate = useNavigate({from: '/'});
  const startDay = useCurrentAccount({skipFetch: true}).currentAccount?.monthStartDay ?? 1;
  const starts = ownerMonthStarts(today, startDay);
  const label = pace ? rangeLabel(pace.start, pace.scope.through ?? pace.end) : 'This month';
  const button = {
    variant: 'soft',
    icon: wide ? <CalendarDays aria-hidden /> : undefined,
    trailingIcon: <ChevronDown aria-hidden />,
  } as const;
  return (
    <div className='flex min-h-context flex-wrap items-center justify-between gap-x-3'>
      <h2 className='font-text text-context text-ink wide:text-ink-soft'>Spending</h2>
      <HoldRoom
        align='end'
        room={[
          <Button key='longest' {...button} disabled>
            {longestRange(starts)}
          </Button>,
        ]}
      >
        <Menu
          title='Month'
          trigger={
            <Button {...button} aria-label={`Month, ${label}`} data-testid='month-button'>
              {label}
            </Button>
          }
        >
          <MenuRadioGroup
            value={pace?.start ?? ''}
            onValueChange={(period) =>
              void navigate({search: (previous) => ({accounts: previous.accounts, period})})
            }
          >
            {starts.map((start) => (
              <MenuRadioItem key={start} value={start}>
                {monthName(start, today)}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </Menu>
      </HoldRoom>
    </div>
  );
}

type StatProps = {
  label: string;
  widestLabel?: string;
  icon: ReactNode;
  value: string | null;
  longest: FigureText;
  widest: FigureText;
  link: OpenerLink | undefined;
};

const STAT =
  'flex h-full min-h-stat flex-col justify-end rounded-focus font-text wide:flex-row wide:flex-wrap wide:content-end wide:items-center wide:justify-start wide:gap-x-3.5 wide:pb-stat-slack';

function Stat({label, widestLabel = label, icon, value, longest, widest, link}: StatProps) {
  const content = (label: string, value: string | null, longest: FigureText) => (
    <>
      <span className='inline-flex items-center gap-1.5 text-control text-ink-quiet'>
        {icon}
        {label}
      </span>
      <Figure size='stat' longest={longest} className='mt-1.5 text-ink wide:mt-0'>
        {value ?? <span className='invisible'>0</span>}
      </Figure>
    </>
  );
  return (
    <div>
      <HoldRoom
        room={[widest, {text: '0'}].map((figure) => (
          <span key={figure.text} className={STAT}>
            {content(widestLabel, figure.text, figure)}
          </span>
        ))}
      >
        {link && value !== null ? (
          <Link {...link} className={cn(STAT, 'hit-area focus-inside hit-side hover:text-action')}>
            {content(label, value, longest)}
          </Link>
        ) : (
          <span className={STAT}>{content(label, value, longest)}</span>
        )}
      </HoldRoom>
    </div>
  );
}

const LEFT_SO_FAR = 'Left over so far';

function flowsOf({income, spending}: ScopedSpendingPace) {
  if (income === null || spending === null) return [];
  const received = toCents(income);
  return [received, received - toCents(spending)];
}

function Stats({
  today,
  pace,
  period,
  chosen,
  room,
  isRoomKnown,
  fallbackCurrency,
}: {
  today: string;
  pace: ScopedSpendingPace | undefined;
  period: string | undefined;
  chosen: string[] | undefined;
  room: ScopedSpendingPace[];
  isRoomKnown: boolean;
  fallbackCurrency: string;
}) {
  const linkFrom = useOpenerLinks('spending');
  const currency = pace?.baseCurrency;
  const through = pace?.scope.through;
  const known = pace && currency && through;
  const startDay = useCurrentAccount({skipFetch: true}).currentAccount?.monthStartDay ?? 1;
  const isRunning = pace
    ? today <= pace.end
    : !period || period >= ownerMonthStart(today, startDay);
  const [income = null, left = null] = known ? flowsOf(pace) : [];
  const flow = income !== null &&
    pace &&
    through && {...flowDrill('INCOME', pace.start, through), ...chosenAccounts(pace, chosen)};
  const money = (cents: number | null) => (cents === null ? null : centsMoney(cents, currency!));
  const longest = longestOf([income, left].map((cents) => ({text: money(cents) ?? ''})));
  const nines = ninesOver([...comparedCents(room), ...room.flatMap(flowsOf)]);
  const widest = longestOf([longest, {text: centsMoney(-nines, currency ?? fallbackCurrency)}]);
  return (
    <FigureRoom
      as='pair'
      longest={widest}
      className={cn('mt-1.5 border-b border-rule pt-1.75 pb-4.5', !isRoomKnown && 'invisible')}
      data-testid='spending-stats'
    >
      <Stat
        label='Income'
        widestLabel={LEFT_SO_FAR}
        icon={<ArrowDownLeft aria-hidden className='size-4 shrink-0 icon-stroke text-positive' />}
        value={money(income)}
        longest={longest}
        widest={widest}
        link={flow ? linkFrom('income', {to: '/transactions', search: flow}) : undefined}
      />
      <Stat
        label={isRunning ? LEFT_SO_FAR : 'Left over'}
        widestLabel={LEFT_SO_FAR}
        icon={<ArrowUpRight aria-hidden className='size-4 shrink-0 icon-stroke' />}
        value={money(left)}
        longest={longest}
        widest={widest}
        link={
          flow
            ? linkFrom('left-over', {
                to: '/transactions',
                search: {...flow, cashFlows: ['INCOME', 'SPENDING']},
              })
            : undefined
        }
      />
    </FigureRoom>
  );
}
