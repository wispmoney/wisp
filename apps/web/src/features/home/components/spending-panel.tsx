import {Link, useLocation, useNavigate} from '@tanstack/react-router';
import type {ScopedSpendingPace} from '@wisp/contracts';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {type MouseEvent, type ReactNode, type RefObject, useEffect, useRef, useState} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {Figure, FigureRoom, MoneyWords} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {Menu, MenuRadioGroup, MenuRadioItem} from '@/components/core/menu';
import {Total} from '@/components/core/total';
import {useWide} from '@/components/core/use-wide';
import {flowDrill} from '@/features/dashboard/utils/drill-links';
import {toCents} from '@/features/dashboard/utils/money';
import {useCurrentAccount} from '@/hooks/use-current-account';
import {cn} from '@/utils/cn';
import {type FigureText, longestOf, smallCents} from '@/utils/figure-text';
import {opensNewTab} from '@/utils/opens-new-tab';

import type {HomeSearch} from '../utils/home-search';
import {monthName, ownerMonthStarts} from '../utils/owner-months';
import {type ScopeNotes, shownNotes} from '../utils/scope-notes';
import {
  type SpendingDay,
  type SpendingDays,
  type TransactionsSearch,
  spendingDays,
  spendingLinks,
} from '../utils/spending-days';
import {
  centsMoney,
  dayLabel,
  longDayLabel,
  longestRange,
  rangeLabel,
} from '../utils/spending-words';
import {DailyFigures} from './daily-figures';
import {type Failure, LoadFailed} from './load-failed';
import {SpendingChart} from './spending-chart';
import {SpendingNotes, TEXT_ROW} from './spending-notes';

type Names = (id: string) => string;

type Opener = 'figure' | 'only' | 'chart' | 'daily' | 'leave-out' | 'show-all';

declare module '@tanstack/react-router' {
  interface HistoryState {
    homeOpener?: Opener;
  }
}

type SpendingPanelProps = {
  today: string;
  search: HomeSearch;
  pace: ScopedSpendingPace | undefined;
  shown: ScopedSpendingPace | undefined;
  unscoped: ScopedSpendingPace | undefined;
  reachable: ScopeNotes[];
  failure: Failure | undefined;
  names: Names;
};

export function SpendingPanel({
  today,
  search,
  pace,
  shown,
  unscoped,
  reachable,
  failure,
  names,
}: SpendingPanelProps) {
  const reading = pace && spendingDays(pace);
  const section = useRef<HTMLElement>(null);
  useFocusOpener(section, search);
  const scopeTo = useScopeTo();
  return (
    <section ref={section} aria-label='Spending' data-testid='spending' className='@container'>
      <TitleRow today={today} pace={pace} />
      <SpendingNotes
        shown={shown && shownNotes(shown.scope, shown.lastCoveredDay, search.accounts)}
        reachable={reachable}
        names={names}
        onLeaveOut={(rest) => scopeTo(rest, 'leave-out', 'show-all')}
        onShowAll={() => scopeTo(undefined, 'show-all', 'leave-out')}
      />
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
          unscoped={unscoped}
          reading={reading}
          search={search}
          names={names}
        />
      )}
    </section>
  );
}

type ScopeTo = (accounts: string[] | undefined, from: Opener, to: Opener) => void;

function useScopeTo(): ScopeTo {
  const navigate = useNavigate({from: '/'});
  return (accounts, from, to) =>
    void navigate({
      search: (previous) => previous,
      state: (previous) => ({...previous, homeOpener: from}),
      replace: true,
      resetScroll: false,
    }).then(() =>
      navigate({
        search: (previous) => ({period: previous.period, accounts}),
        state: {homeOpener: to},
        resetScroll: false,
      }),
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
      <div className='ml-auto grid justify-items-end *:col-start-1 *:row-start-1'>
        <Button {...button} disabled aria-hidden className='invisible'>
          {longestRange(starts)}
        </Button>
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
      </div>
    </div>
  );
}

function Reading({
  pace,
  unscoped,
  reading,
  search,
  names,
}: {
  pace: ScopedSpendingPace | undefined;
  unscoped: ScopedSpendingPace | undefined;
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

  const open = (opener: Opener, date: string, to: TransactionsSearch, event?: MouseEvent) => {
    if (event && opensNewTab(event)) return;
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
      <SpendingFigure
        day={day}
        currency={currency}
        longest={longestFigure(currency, [
          ...days,
          ...(unscoped ? spendingDays(unscoped).days : []),
        ])}
        picked={picked !== null}
        href={day?.known && links ? links.through : undefined}
        onOpen={(to, event) => day && open('figure', day.date, to, event)}
        onReset={() => setPicked(null)}
      />
      <Delta
        pace={pace}
        unscoped={unscoped}
        reading={reading}
        day={day}
        currency={currency}
        names={names}
      />
      {pace && currency && days.length > 0 ? (
        <SpendingChart
          days={days}
          roomFor={unscoped && spendingDays(unscoped).days}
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
                data-home-focus='only'
                data-testid='only-day-link'
              >
                <span>
                  <MoneyWords size='link'>
                    {`Only ${dayLabel(day.date)}, ${centsMoney(day.only, currency)}`}
                  </MoneyWords>
                </span>
                <ChevronRight aria-hidden />
              </TextLink>
            ) : (
              <span className='min-h-link' />
            )}
            <Button
              variant='text'
              data-home-focus='daily'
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
            if (opensNewTab(event)) return;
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

const scopeOf = ({period, accounts}: HomeSearch) => JSON.stringify([period, accounts]);

function useFocusOpener(section: RefObject<HTMLElement | null>, search: HomeSearch) {
  const {key, opener, entry} = useLocation({
    select: (location) => ({
      key: location.state.__TSR_key,
      opener: location.state.homeOpener,
      entry: scopeOf(location.search as HomeSearch),
    }),
  });
  const shows = scopeOf(search);
  const restored = useRef<string | undefined>(undefined);
  useEffect(() => {
    const movedOn = () => (restored.current = key);
    document.addEventListener('focusin', movedOn);
    return () => document.removeEventListener('focusin', movedOn);
  }, [key]);
  useEffect(() => {
    if (!opener || restored.current === key || entry !== shows) return;
    const target =
      section.current?.querySelector<HTMLElement>(`[data-home-focus='${opener}']`) ??
      section.current?.querySelector<HTMLElement>("[data-home-focus='retry']");
    if (!target) return;
    restored.current = key;
    target.focus({preventScroll: true});
  });
}

function longestFigure(currency: string | null, days: SpendingDay[]): FigureText {
  return longestOf(
    days.flatMap(({through}) =>
      through === null || !currency ? [] : [smallCents(through / 100, currency)],
    ),
  );
}

function SpendingFigure({
  day,
  currency,
  longest,
  picked,
  href,
  onOpen,
  onReset,
}: {
  day: SpendingDay | undefined;
  currency: string | null;
  longest: FigureText;
  picked: boolean;
  href: TransactionsSearch | undefined;
  onOpen: (to: TransactionsSearch, event?: MouseEvent) => void;
  onReset: () => void;
}) {
  const amount = day?.through ?? null;
  const total = (
    <Total
      amount={amount === null ? null : amount / 100}
      currency={currency ?? 'EUR'}
      longest={longest}
    />
  );
  return (
    <div className='@container/reading'>
      <div
        className='flex min-h-reading items-center gap-x-reading-gap @max-reading/reading:flex-wrap'
        data-testid='spending-reading'
      >
        <div className='@container min-h-total min-w-0 flex-1 content-center [--figure-beside:--spacing(7)] @max-reading/reading:basis-full'>
          {href && day && currency ? (
            <Link
              data-home-focus='figure'
              to='/transactions'
              search={href}
              onClick={(event) => onOpen(href, event)}
              aria-label={`Spending through ${longDayLabel(day.date)}, ${centsMoney(day.through!, currency)}. Show these transactions`}
              data-testid='spending-figure'
              className='group hit-area inline-flex min-h-control max-w-full items-center gap-2.5 rounded-focus align-top'
            >
              {total}
              <ChevronRight
                aria-hidden
                className='size-4.5 shrink-0 icon-stroke text-ink-quiet group-hover:text-action'
              />
            </Link>
          ) : (
            <span
              data-testid='spending-figure'
              className='inline-flex max-w-full items-center align-top'
            >
              {total}
            </span>
          )}
        </div>
        <Button
          variant='text'
          className={cn('ml-auto shrink-0', !picked && 'invisible')}
          onClick={onReset}
        >
          Reset
        </Button>
      </div>
    </div>
  );
}

const DELTA =
  '-mt-1 flex min-h-control flex-wrap items-center justify-between gap-x-4 font-text text-delta text-ink-quiet tabular-nums wide:-mt-2 wide:justify-start';

function Delta({
  pace,
  unscoped,
  reading,
  day,
  currency,
  names,
}: {
  pace: ScopedSpendingPace | undefined;
  unscoped: ScopedSpendingPace | undefined;
  reading: SpendingDays | undefined;
  day: SpendingDay | undefined;
  currency: string | null;
  names: Names;
}) {
  const line = (children: ReactNode) => (
    <p data-testid='spending-delta' className={DELTA}>
      {children}
    </p>
  );
  if (!pace || !reading) return line(<span className='h-[1lh] w-48 rounded-focus bg-bone' />);
  if (!day) return line(`No data for ${monthName(pace.start, pace.end)} yet`);
  const comparison = (of: ScopedSpendingPace, {comparison}: SpendingDays, day: SpendingDay) => (
    <Comparison pace={of} comparison={comparison} day={day} currency={currency} names={names} />
  );
  const roomOf = (of: ScopedSpendingPace, days: SpendingDays) => [
    comparison(of, {...days, comparison: 'usual'}, widestDay(of, days.days, day)),
    comparison(of, {...days, comparison: 'too-little-history'}, day),
    days.counted && comparison(of, days, days.counted),
  ];
  const room = [
    ...roomOf(pace, reading),
    ...(unscoped ? roomOf(unscoped, spendingDays(unscoped)) : []),
  ];
  return (
    <HoldRoom
      room={room.map((children, i) => (
        <div key={i} className={DELTA}>
          {children}
        </div>
      ))}
    >
      {line(day.known ? comparison(pace, reading, day) : `No data for ${longDayLabel(day.date)}`)}
    </HoldRoom>
  );
}

const SMALLEST_ROOM_CENTS = 999_999_999;

function widestDay(pace: ScopedSpendingPace, days: SpendingDay[], day: SpendingDay): SpendingDay {
  const largest = Math.max(
    SMALLEST_ROOM_CENTS,
    ...days.map(({through}) => Math.abs(through ?? 0)),
    ...(pace.usual?.daily ?? []).map(({average}) => Math.abs(toCents(average))),
  );
  const nines = 10 ** String(largest).length - 1;
  return {...day, usual: nines, through: 2 * nines};
}

function Comparison({
  pace,
  comparison,
  day,
  currency,
  names,
}: {
  pace: ScopedSpendingPace;
  comparison: SpendingDays['comparison'];
  day: SpendingDay;
  currency: string | null;
  names: Names;
}) {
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
  if (comparison === 'missing-days') {
    const missing = pace.scope.missingDays
      .map((run) => `${names(run.bankAccountId)} has no data for ${rangeLabel(run.from, run.to)}`)
      .join('. ');
    return (
      <>
        <span>Not compared with usual. {missing}</span> {joined}
      </>
    );
  }
  if (comparison !== 'usual' || day.usual === null || day.through === null || !currency)
    return (
      <>
        <span>Not enough history to compare with usual</span> {joined}
      </>
    );
  const difference = day.through - day.usual;
  const more = difference > 0;
  const Trend = more ? TrendingUp : TrendingDown;
  return (
    <>
      <span
        className={cn(
          'inline-flex max-w-full flex-wrap items-center gap-x-1',
          difference !== 0 && (more ? 'text-negative' : 'text-positive'),
        )}
      >
        <span className='inline-flex min-w-0 items-center gap-1 [--figure-beside:--spacing(5)]'>
          {difference !== 0 && <Trend aria-hidden className='size-3.75 shrink-0 icon-stroke' />}
          <b className='min-w-0 font-semibold'>
            <MoneyWords size='delta'>
              {difference === 0
                ? 'Same'
                : `${centsMoney(Math.abs(difference), currency)} ${more ? 'more' : 'less'}`}
            </MoneyWords>
          </b>
        </span>{' '}
        <span className='text-ink-quiet'>{difference === 0 ? 'as usual' : 'than usual'}</span>
      </span>{' '}
      <span className='inline-flex items-center gap-1.5'>
        <i aria-hidden className='w-4.25 border-t-2 border-dashed border-usual' />
        <span>
          <MoneyWords size='delta'>{`Usual ${centsMoney(day.usual, currency)}`}</MoneyWords>
        </span>
      </span>{' '}
      {joined}
    </>
  );
}

type StatProps = {
  label: string;
  icon: ReactNode;
  value: string | null;
  longest: FigureText;
  search: TransactionsSearch | undefined;
};

const STAT =
  'flex min-h-stat flex-col justify-center rounded-focus font-text wide:flex-row wide:flex-wrap wide:items-center wide:justify-start wide:gap-x-3.5';

function Stat({label, icon, value, longest, search}: StatProps) {
  const content = (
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
      {search && value !== null ? (
        <Link to='/transactions' search={search} className={cn(STAT, 'hit-area hover:text-action')}>
          {content}
        </Link>
      ) : (
        <span className={STAT}>{content}</span>
      )}
    </div>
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
  const money = (cents: number | null) => (cents === null ? null : centsMoney(cents, currency!));
  const longest = longestOf([income, net].map((cents) => ({text: money(cents) ?? ''})));
  return (
    <FigureRoom
      as='pair'
      longest={longest}
      className='mt-1.5 border-b border-rule pt-1.75 pb-4.5'
      data-testid='spending-stats'
    >
      <Stat
        label='Income'
        icon={<ArrowDownLeft aria-hidden className='size-4 icon-stroke text-positive' />}
        value={money(income)}
        longest={longest}
        search={flow ? {...flow, ...rule} : undefined}
      />
      <Stat
        label='Net flow'
        icon={<ArrowUpRight aria-hidden className='size-4 icon-stroke' />}
        value={money(net)}
        longest={longest}
        search={flow ? {...flow, cashFlows: ['INCOME', 'SPENDING'], ...rule} : undefined}
      />
    </FigureRoom>
  );
}
