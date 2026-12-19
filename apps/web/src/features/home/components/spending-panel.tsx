import {Link, useLocation, useNavigate} from '@tanstack/react-router';
import type {ScopedSpendingPace} from '@wisp/contracts';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock3,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  type MouseEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {Menu, MenuRadioGroup, MenuRadioItem} from '@/components/core/menu';
import {Total} from '@/components/core/total';
import {useWide} from '@/components/core/use-wide';
import {flowDrill} from '@/features/dashboard/utils/drill-links';
import {toCents} from '@/features/dashboard/utils/money';
import {useCurrentAccount} from '@/hooks/use-current-account';
import {cn} from '@/utils/cn';

import type {HomeSearch} from '../utils/home-search';
import {monthName, ownerMonthStarts} from '../utils/owner-months';
import {
  type SpendingDay,
  type SpendingDays,
  type TransactionsSearch,
  spendingDays,
  spendingLinks,
} from '../utils/spending-days';
import {centsMoney, dayLabel, longDayLabel, rangeLabel} from '../utils/spending-words';
import {DailyFigures} from './daily-figures';
import {type Failure, LoadFailed} from './load-failed';
import {SpendingChart} from './spending-chart';

type Names = (id: string) => string;

type Opener = 'figure' | 'only' | 'chart' | 'daily';

declare module '@tanstack/react-router' {
  interface HistoryState {
    homeOpener?: Opener;
  }
}

const newTab = (event: MouseEvent) =>
  event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

type SpendingPanelProps = {
  today: string;
  search: HomeSearch;
  pace: ScopedSpendingPace | undefined;
  shown: ScopedSpendingPace | undefined;
  failure: Failure | undefined;
  names: Names;
};

const TEXT_ROW = 'flex flex-wrap items-center gap-x-4 font-text';

export function SpendingPanel({today, search, pace, shown, failure, names}: SpendingPanelProps) {
  const reading = pace && spendingDays(pace);
  return (
    <section aria-label='Spending' data-testid='spending'>
      {search.accounts && <ScopeBand accounts={search.accounts} names={names} />}
      <TitleRow today={today} pace={pace} />
      {shown && <Notes pace={shown} accounts={search.accounts} names={names} />}
      {!pace && failure ? (
        <LoadFailed
          title="Couldn't load this month's spending"
          failure={failure}
          className='min-h-reading'
        />
      ) : (
        <Reading
          key={search.accounts?.join() ?? 'all'}
          pace={pace}
          reading={reading}
          search={search}
          names={names}
        />
      )}
    </section>
  );
}

function ScopeBand({accounts, names}: {accounts: string[]; names: Names}) {
  return (
    <p
      data-testid='scope-band'
      className={cn(TEXT_ROW, 'min-h-control text-control text-ink-soft')}
    >
      <span className='min-w-0'>{accounts.map(names).join(', ')}</span>{' '}
      <TextLink to='/' search={(previous) => ({period: previous.period})}>
        Show all accounts
      </TextLink>
    </p>
  );
}

function TitleRow({today, pace}: {today: string; pace: ScopedSpendingPace | undefined}) {
  const wide = useWide();
  const navigate = useNavigate({from: '/'});
  const startDay = useCurrentAccount({skipFetch: true}).currentAccount?.monthStartDay ?? 1;
  const starts = ownerMonthStarts(today, startDay);
  const label = pace ? rangeLabel(pace.start, pace.scope.through ?? pace.end) : 'This month';
  return (
    <div className='flex min-h-context items-center justify-between gap-3'>
      <h2 className='min-w-0 truncate font-text text-context text-ink wide:text-ink-soft'>
        Spending
      </h2>
      <Menu
        title='Month'
        trigger={
          <Button
            variant='soft'
            icon={wide ? <CalendarDays aria-hidden /> : undefined}
            trailingIcon={<ChevronDown aria-hidden />}
            aria-label={`Month, ${label}`}
            data-testid='month-button'
          >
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
    </div>
  );
}

function Reading({
  pace,
  reading,
  search,
  names,
}: {
  pace: ScopedSpendingPace | undefined;
  reading: SpendingDays | undefined;
  search: HomeSearch;
  names: Names;
}) {
  const navigate = useNavigate({from: '/'});
  const days = reading?.days ?? [];
  const [pickedDate, setPickedDate] = useState(search.day ?? null);
  const found = days.findIndex(({date}) => date === pickedDate);
  const picked = found >= 0 ? found : null;
  const setPicked = (index: number | null) =>
    setPickedDate(index === null ? null : days[index].date);
  const [tableOpen, setTableOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const restIndex = reading?.counted ? reading.counted.day - 1 : days.length - 1;
  const at = picked ?? restIndex;
  const day: SpendingDay | undefined = days[at];
  const currency = pace?.baseCurrency ?? null;
  const links = pace && day && spendingLinks(pace, day.date);
  const figureRef = useRef<HTMLAnchorElement>(null);
  const onlyRef = useRef<HTMLAnchorElement>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const dailyRef = useRef<HTMLButtonElement>(null);
  useFocusOpener(pace !== undefined, {
    figure: figureRef,
    only: onlyRef,
    chart: chartRef,
    daily: dailyRef,
  });

  const open = (opener: Opener, date: string, to: TransactionsSearch, event?: MouseEvent) => {
    if (event && newTab(event)) return;
    event?.preventDefault();
    void navigate({
      search: (previous) => ({...previous, day: date}),
      state: (previous) => ({...previous, homeOpener: opener}),
      replace: true,
      resetScroll: false,
    }).then(() => navigate({to: '/transactions', search: to}));
  };

  return (
    <>
      <Figure
        ref={figureRef}
        day={day}
        currency={currency}
        picked={picked !== null}
        href={day?.known && links ? links.through : undefined}
        onOpen={(to, event) => day && open('figure', day.date, to, event)}
        onReset={() => setPicked(null)}
      />
      <Delta pace={pace} reading={reading} day={day} currency={currency} names={names} />
      {pace && currency && days.length > 0 ? (
        <SpendingChart
          ref={chartRef}
          days={days}
          at={at}
          currency={currency}
          label='Spending through day'
          valueText={valueText(day, currency)}
          onPick={(index) => setPicked(index === restIndex ? null : index)}
          onOpen={() => day?.known && links && open('chart', day.date, links.through)}
        />
      ) : (
        <div aria-hidden className='mb-chart-after h-chart' />
      )}
      <div className={cn(TEXT_ROW, 'min-h-link justify-between gap-y-1')}>
        {pace && day && links && currency && (
          <>
            {day.known && day.only !== null ? (
              <TextLink
                to='/transactions'
                search={links.only}
                onClick={(event) => open('only', day.date, links.only, event)}
                ref={onlyRef}
                data-testid='only-day-link'
              >
                Only {dayLabel(day.date)}, {centsMoney(day.only, currency)}
                <ChevronRight aria-hidden />
              </TextLink>
            ) : (
              <span className='min-h-link' />
            )}
            <Button
              variant='text'
              ref={dailyRef}
              onClick={(event) => {
                setOpener(event.currentTarget);
                setTableOpen(true);
              }}
            >
              Daily figures
            </Button>
          </>
        )}
      </div>
      <div className='flex justify-center'>
        <TextLink to='/trends'>
          What changed?
          <ArrowRight aria-hidden />
        </TextLink>
      </div>
      <Stats pace={pace} />
      {pace && currency && (
        <DailyFigures
          open={tableOpen}
          opener={opener}
          onClose={() => setTableOpen(false)}
          pace={pace}
          days={days}
          currency={currency}
          onOpen={(date, to, event) => {
            if (newTab(event)) return;
            setTableOpen(false);
            open('daily', date, to, event);
          }}
        />
      )}
    </>
  );
}

function valueText(day: SpendingDay | undefined, currency: string) {
  if (!day) return '';
  if (day.through === null) return `${longDayLabel(day.date)}, no data`;
  const usual = day.usual === null ? '' : `, usual ${centsMoney(day.usual, currency)}`;
  return `${longDayLabel(day.date)}, ${centsMoney(day.through, currency)} spent${usual}`;
}

function useFocusOpener(loaded: boolean, refs: Record<Opener, RefObject<HTMLElement | null>>) {
  const opener = useLocation({select: (location) => location.state.homeOpener});
  const restored = useRef(false);
  useEffect(() => {
    if (!loaded || !opener || restored.current) return;
    restored.current = true;
    refs[opener].current?.focus({preventScroll: true});
  });
}

function Figure({
  ref,
  day,
  currency,
  picked,
  href,
  onOpen,
  onReset,
}: {
  ref: Ref<HTMLAnchorElement>;
  day: SpendingDay | undefined;
  currency: string | null;
  picked: boolean;
  href: TransactionsSearch | undefined;
  onOpen: (to: TransactionsSearch, event?: MouseEvent) => void;
  onReset: () => void;
}) {
  const amount = day?.through ?? null;
  const total = (
    <Total amount={amount === null ? null : amount / 100} currency={currency ?? 'EUR'} />
  );
  return (
    <div
      className='@container flex min-h-reading items-center gap-reading-gap'
      data-testid='spending-reading'
    >
      {href && day && currency ? (
        <Link
          ref={ref}
          to='/transactions'
          search={href}
          onClick={(event) => onOpen(href, event)}
          aria-label={`Spending through ${longDayLabel(day.date)}, ${centsMoney(day.through!, currency)}. Show these transactions`}
          data-testid='spending-figure'
          className='group hit-area inline-flex min-w-0 items-center gap-2.5 rounded-focus'
        >
          {total}
          <ChevronRight
            aria-hidden
            className='size-4.5 shrink-0 icon-stroke text-ink-quiet group-hover:text-action'
          />
        </Link>
      ) : (
        <span data-testid='spending-figure' className='inline-flex min-w-0 items-center'>
          {total}
        </span>
      )}
      {picked && (
        <Button variant='text' className='ml-auto' onClick={onReset}>
          Reset
        </Button>
      )}
    </div>
  );
}

function Delta({
  pace,
  reading,
  day,
  currency,
  names,
}: {
  pace: ScopedSpendingPace | undefined;
  reading: SpendingDays | undefined;
  day: SpendingDay | undefined;
  currency: string | null;
  names: Names;
}) {
  const line = (children: ReactNode) => (
    <p
      data-testid='spending-delta'
      className='-mt-1 flex min-h-control flex-wrap items-center justify-between gap-x-4 font-text text-delta text-ink-quiet tabular-nums wide:-mt-2 wide:justify-start'
    >
      {children}
    </p>
  );
  if (!pace || !reading) return line(<span className='h-[1lh] w-48 rounded-focus bg-bone' />);
  if (!day) return line(`No data for ${monthName(pace.start, pace.end)} yet`);
  if (!day.known) return line(`No data for ${longDayLabel(day.date)}`);
  const compareFrom = [pace.start, ...(pace.usual?.periods ?? [])].sort()[0];
  const newAccounts = pace.scope.newAccounts
    .filter(({coveredFrom}) => coveredFrom >= compareFrom)
    .map(
      ({bankAccountId, coveredFrom}) =>
        `${names(bankAccountId)} counts from ${dayLabel(coveredFrom)}`,
    );
  const joined = newAccounts.length > 0 && (
    <span className='basis-full'>{newAccounts.join('. ')}</span>
  );
  if (reading.comparison === 'missing-days') {
    const missing = pace.scope.missingDays
      .map((run) => `${names(run.bankAccountId)} has no data for ${rangeLabel(run.from, run.to)}`)
      .join('. ');
    return line(
      <>
        <span>Not compared with usual. {missing}</span> {joined}
      </>,
    );
  }
  if (reading.comparison !== 'usual' || day.usual === null || day.through === null || !currency)
    return line(
      <>
        <span>Not enough history to compare with usual</span> {joined}
      </>,
    );
  const difference = day.through - day.usual;
  const more = difference > 0;
  const Trend = more ? TrendingUp : TrendingDown;
  return line(
    <>
      <span
        className={cn(
          'inline-flex items-center gap-1',
          difference !== 0 && (more ? 'text-negative' : 'text-positive'),
        )}
      >
        {difference !== 0 && <Trend aria-hidden className='size-3.75 icon-stroke' />}
        <b className='font-semibold'>
          {difference === 0
            ? 'Same'
            : `${centsMoney(Math.abs(difference), currency)} ${more ? 'more' : 'less'}`}
        </b>{' '}
        <span className='text-ink-quiet'>{difference === 0 ? 'as usual' : 'than usual'}</span>
      </span>{' '}
      <span className='inline-flex items-center gap-1.5'>
        <i aria-hidden className='w-4.25 border-t-2 border-dashed border-usual' />
        Usual {centsMoney(day.usual, currency)}
      </span>{' '}
      {joined}
    </>,
  );
}

function Notes({
  pace,
  accounts,
  names,
}: {
  pace: ScopedSpendingPace;
  accounts: string[] | undefined;
  names: Names;
}) {
  const navigate = useNavigate({from: '/'});
  const {heldBackBy, bankAccountIds} = pace.scope;
  const outOfDate = pace.scope.outOfDate.filter(
    ({bankAccountId}) => !accounts || accounts.includes(bankAccountId),
  );
  const behind = new Set(heldBackBy.map(({bankAccountId}) => bankAccountId));
  const rest = bankAccountIds.filter((id) => !behind.has(id));
  const scoped = !accounts || bankAccountIds.every((id) => accounts.includes(id));
  const ahead = rest.filter((id) => !outOfDate.some(({bankAccountId}) => bankAccountId === id));
  const behindNames = heldBackBy.map(({bankAccountId}) => names(bankAccountId)).join(' and ');
  const through = pace.scope.through ?? pace.lastCoveredDay;
  return (
    <>
      {scoped && ahead.length > 0 && heldBackBy.length > 0 && (
        <p
          data-testid='held-back'
          className={cn(TEXT_ROW, 'min-h-control text-control text-negative')}
        >
          <span className='inline-flex items-center gap-1.5'>
            <Clock3 aria-hidden className='size-3.75 shrink-0 icon-stroke' />
            {behindNames} {heldBackBy.length > 1 ? 'have' : 'has'} no data after{' '}
            {through ? dayLabel(through) : 'this month started'}
          </span>{' '}
          <Button
            variant='text'
            onClick={() =>
              void navigate({
                search: (previous) => ({period: previous.period, accounts: rest}),
                resetScroll: false,
              })
            }
          >
            Leave out {behindNames}
          </Button>
        </p>
      )}
      {outOfDate.map(({bankAccountId, coveredThrough}) => (
        <p
          key={bankAccountId}
          data-testid='out-of-date'
          className='min-h-control content-center font-text text-control text-ink-quiet'
        >
          {coveredThrough
            ? `${names(bankAccountId)} has no data after ${dayLabel(coveredThrough)}. Its transactions still count.`
            : `${names(bankAccountId)} has no data yet.`}
        </p>
      ))}
    </>
  );
}

type StatProps = {
  label: string;
  icon: ReactNode;
  value: string | null;
  search: TransactionsSearch | undefined;
  className?: string;
};

const STAT =
  'flex min-h-stat min-w-0 flex-1 flex-col justify-center rounded-focus font-text wide:flex-row wide:items-center wide:justify-start wide:gap-3.5';

function Stat({label, icon, value, search, className}: StatProps) {
  const content = (
    <>
      <span className='inline-flex items-center gap-1.5 text-control text-ink-quiet'>
        {icon}
        {label}
      </span>
      <b className='mt-1.5 text-stat wrap-anywhere text-ink tabular-nums wide:mt-0'>
        {value ?? <span className='invisible'>0</span>}
      </b>
    </>
  );
  return search && value !== null ? (
    <Link
      to='/transactions'
      search={search}
      className={cn(STAT, 'hit-area hover:text-action', className)}
    >
      {content}
    </Link>
  ) : (
    <span className={cn(STAT, className)}>{content}</span>
  );
}

function Stats({pace}: {pace: ScopedSpendingPace | undefined}) {
  const currency = pace?.baseCurrency;
  const through = pace?.scope.through;
  const known = pace && currency && pace.income !== null && pace.spending !== null && through;
  const income = known ? toCents(pace.income!) : null;
  const net = known ? income! - toCents(pace.spending!) : null;
  const rule = pace && {bankAccountIds: pace.scope.bankAccountIds};
  const flow = known && flowDrill('INCOME', pace.start, through, true);
  return (
    <div className='mt-1.5 flex border-b border-rule pt-1.75 pb-4.5' data-testid='spending-stats'>
      <Stat
        label='Income'
        icon={<ArrowDownLeft aria-hidden className='size-4 icon-stroke text-positive' />}
        value={income === null ? null : centsMoney(income, currency!)}
        search={flow ? {...flow, ...rule} : undefined}
      />
      <Stat
        label='Net flow'
        icon={<ArrowUpRight aria-hidden className='size-4 icon-stroke' />}
        value={net === null ? null : centsMoney(net, currency!)}
        search={flow ? {...flow, cashFlows: ['INCOME', 'SPENDING'], ...rule} : undefined}
        className='border-l border-rule pl-[7%]'
      />
    </div>
  );
}
