import {Link, useLocation, useNavigate} from '@tanstack/react-router';
import type {ReportScope, ScopedSpendingPace} from '@wisp/contracts';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {type MouseEvent, type ReactNode, type RefObject, useEffect, useRef, useState} from 'react';

import {LineChart} from '@/components/charts/line-chart';
import {ChartRoom} from '@/components/charts/plot-frame';
import {Button, LinkEnd, TextLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {Figure, FigureRoom, MoneyWords} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {Menu, MenuRadioGroup, MenuRadioItem} from '@/components/core/menu';
import {Total} from '@/components/core/total';
import {useWide} from '@/components/core/use-wide';
import {DayByDay} from '@/features/banking/components/day-by-day';
import {ReportNotes} from '@/features/banking/components/report-notes';
import {flowDrill} from '@/features/banking/utils/drill-links';
import {longestRange, monthName, ownerMonthStarts} from '@/features/banking/utils/owner-months';
import {
  type ScopeNotes,
  missingDaysNote,
  newAccountNote,
  shownNotes,
} from '@/features/banking/utils/scope-notes';
import {
  type SpendingDay,
  type SpendingDays,
  type TransactionsSearch,
  spendingDays,
  spendingLinks,
} from '@/features/banking/utils/spending-days';
import {useCurrentAccount} from '@/hooks/use-current-account';
import type {Failure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';
import {dayLabel, longDayLabel, rangeLabel} from '@/utils/day-labels';
import {type FigureText, longestOf, smallCents} from '@/utils/figure-text';
import {centsMoney, toCents} from '@/utils/money';
import {opensNewTab} from '@/utils/opens-new-tab';

import type {HomeSearch} from '../utils/home-search';

type Names = (id: string) => string;

type Opener = 'figure' | 'only' | 'chart' | 'daily' | 'leave-out' | 'show-all';

declare module '@tanstack/react-router' {
  interface HistoryState {
    homeOpener?: Opener;
  }
}

type NewAccounts = ReportScope['newAccounts'];

type SpendingPanelProps = {
  today: string;
  search: HomeSearch;
  pace: ScopedSpendingPace | undefined;
  shown: ScopedSpendingPace | undefined;
  unscoped: ScopedSpendingPace | undefined;
  reachable: ScopeNotes[];
  startedAccounts: NewAccounts;
  fallbackCurrency: string;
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
  startedAccounts,
  fallbackCurrency,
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
      <ReportNotes
        shown={shown && shownNotes(shown.scope, shown.lastCoveredDay, search.accounts)}
        reachable={reachable}
        names={names}
        onLeaveOut={(rest) => scopeTo(rest, 'leave-out', 'show-all')}
        showAll={{to: '/', search: {period: search.period}}}
        onShowAll={() => scopeTo(undefined, 'show-all', 'leave-out')}
      />
      {!pace && failure ? (
        <FailedLoad
          title="Couldn't load this month's spending"
          failure={failure}
          className='min-h-reading'
        />
      ) : (
        <Reading
          key={search.accounts?.join() ?? 'all'}
          today={today}
          pace={pace}
          shown={shown}
          unscoped={unscoped}
          startedAccounts={startedAccounts}
          fallbackCurrency={fallbackCurrency}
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

function Reading({
  today,
  pace,
  shown,
  unscoped,
  startedAccounts,
  fallbackCurrency,
  reading,
  search,
  names,
}: {
  today: string;
  pace: ScopedSpendingPace | undefined;
  shown: ScopedSpendingPace | undefined;
  unscoped: ScopedSpendingPace | undefined;
  startedAccounts: NewAccounts;
  fallbackCurrency: string;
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
  const chart = useRef<HTMLDivElement>(null);
  const [tableOpen, setTableOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const restIndex = reading?.counted ? reading.counted.day - 1 : days.length - 1;
  const at = picked ?? restIndex;
  const day: SpendingDay | undefined = days[at];
  const currency = pace?.baseCurrency ?? null;
  const links = pace && day && spendingLinks(pace, day.date);
  const room = [pace ?? shown, unscoped].filter((of) => of !== undefined);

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
        onReset={() => {
          setPicked(null);
          chart.current?.focus({preventScroll: true});
        }}
      />
      <Delta
        pace={pace}
        room={room}
        startedAccounts={startedAccounts}
        reading={reading}
        day={day}
        currency={currency ?? fallbackCurrency}
        names={names}
      />
      {pace && currency && days.length > 0 ? (
        <LineChart
          ref={chart}
          data-report-opener='chart'
          data-testid='spending-chart'
          points={days.map(linePoint)}
          roomFor={unscoped && spendingDays(unscoped).days.map(linePoint)}
          pageStep={7}
          at={at}
          currency={currency}
          label='Spending up to and including the day'
          valueText={valueText(day, currency)}
          onPick={(index) => setPicked(index === restIndex ? null : index)}
          onOpen={() => day?.known && links && open('chart', day.date, links.through)}
        />
      ) : (
        <ChartRoom />
      )}
      <div className='flex justify-between gap-x-4 gap-y-1 font-text @max-day-line:flex-col @max-day-line:items-start'>
        <div className='@container flex min-h-day-line w-full min-w-0 flex-1 items-center [--figure-beside:--spacing(5)]'>
          {links && currency && day?.known && day.only !== null && (
            <TextLink
              to='/transactions'
              search={links.only}
              onClick={(event) => open('only', day.date, links.only, event)}
              data-report-opener='only'
              data-testid='only-day-link'
            >
              <span>
                Only {dayLabel(day.date)},{' '}
                <LinkEnd icon={<ChevronRight aria-hidden />}>
                  <MoneyWords size='link'>{centsMoney(day.only, currency)}</MoneyWords>
                </LinkEnd>
              </span>
            </TextLink>
          )}
        </div>
        <div className='flex min-h-link shrink-0 items-center'>
          {day && currency && (
            <Button
              variant='text'
              data-report-opener='daily'
              onClick={(event) => {
                setOpener(event.currentTarget);
                setTableOpen(true);
              }}
            >
              Day by day
            </Button>
          )}
        </div>
      </div>
      <Stats today={today} pace={pace} room={room} fallbackCurrency={fallbackCurrency} />
      {pace && currency && (
        <DayByDay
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

const linePoint = ({date, through, usual}: SpendingDay) => ({
  key: date,
  label: dayLabel(date),
  value: through,
  usual,
});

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
      section.current?.querySelector<HTMLElement>(`[data-report-opener='${opener}']`) ??
      section.current?.querySelector<HTMLElement>('[data-retry]');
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
              data-report-opener='figure'
              to='/transactions'
              search={href}
              onClick={(event) => onOpen(href, event)}
              aria-label={`Spending up to and including ${longDayLabel(day.date)}, ${centsMoney(day.through!, currency)}. Show these transactions`}
              data-testid='spending-figure'
              className='group hit-area inline-flex min-h-control max-w-full items-center gap-2.5 rounded-focus align-top focus-inside hit-side'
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
  room,
  startedAccounts,
  reading,
  day,
  currency,
  names,
}: {
  pace: ScopedSpendingPace | undefined;
  room: ScopedSpendingPace[];
  startedAccounts: NewAccounts;
  reading: SpendingDays | undefined;
  day: SpendingDay | undefined;
  currency: string;
  names: Names;
}) {
  const newAccounts = distinct([...startedAccounts, ...room.flatMap(newAccountsOf)]);
  const nines = ninesOver(comparedCents(room));
  const counted = room.flatMap((of) => {
    const {counted, comparison} = spendingDays(of);
    return counted ? [{comparison, ...counted, missingDays: of.scope.missingDays}] : [];
  });
  const widest: Compared[] = [
    {comparison: 'usual', usual: nines, through: 2 * nines, missingDays: []},
    {comparison: 'too-little-history', usual: null, through: null, missingDays: []},
    ...counted,
  ];
  const words = () => {
    if (!pace || !reading) return <span className='h-[1lh] w-48 rounded-focus bg-bone' />;
    if (!day) return `No data for ${monthName(pace.start, pace.end)} yet`;
    if (!day.known) return `No data for ${longDayLabel(day.date)}`;
    return (
      <Comparison
        comparison={reading.comparison}
        usual={day.usual}
        through={day.through}
        missingDays={pace.scope.missingDays}
        newAccounts={newAccountsOf(pace)}
        currency={pace.baseCurrency}
        names={names}
      />
    );
  };
  return (
    <HoldRoom
      room={widest.map(({comparison, usual, through, missingDays}, i) => (
        <div key={i} className={DELTA}>
          <Comparison
            {...{comparison, usual, through, missingDays, newAccounts, currency, names}}
          />
        </div>
      ))}
    >
      <p data-testid='spending-delta' className={DELTA}>
        {words()}
      </p>
    </HoldRoom>
  );
}

function newAccountsOf({start, usual, scope}: ScopedSpendingPace) {
  const compareFrom = [start, ...(usual?.periods ?? [])].sort()[0];
  return scope.newAccounts.filter(({coveredFrom}) => coveredFrom >= compareFrom);
}

const distinct = (accounts: NewAccounts) => [
  ...new Map(accounts.map((account) => [account.bankAccountId, account])).values(),
];

const SMALLEST_ROOM_CENTS = 999_999_999;

const comparedCents = (paces: ScopedSpendingPace[]) =>
  paces.flatMap((pace) => [
    ...pace.daily.map(({cumulative}) => toCents(cumulative)),
    ...(pace.usual?.daily ?? []).map(({average}) => toCents(average)),
  ]);

const ninesOver = (cents: number[]) =>
  10 ** String(Math.max(SMALLEST_ROOM_CENTS, ...cents.map(Math.abs))).length - 1;

type Compared = Pick<SpendingDays, 'comparison'> &
  Pick<SpendingDay, 'usual' | 'through'> &
  Pick<ReportScope, 'missingDays'>;

function Comparison({
  comparison,
  usual,
  through,
  missingDays,
  newAccounts,
  currency,
  names,
}: Compared & {
  newAccounts: NewAccounts;
  currency: string | null;
  names: Names;
}) {
  const joined = newAccounts.length > 0 && (
    <span className='basis-full'>
      {newAccounts.map((account) => newAccountNote(account, names)).join('. ')}
    </span>
  );
  if (comparison === 'missing-days') {
    const missing = missingDays.map((run) => missingDaysNote(run, names)).join('. ');
    return (
      <>
        <span>Not compared with usual. {missing}</span> {joined}
      </>
    );
  }
  if (comparison !== 'usual' || usual === null || through === null || !currency)
    return (
      <>
        <span>Not enough history to compare with usual</span> {joined}
      </>
    );
  const difference = through - usual;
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
          <MoneyWords size='delta'>{`Usual ${centsMoney(usual, currency)}`}</MoneyWords>
        </span>
      </span>{' '}
      {joined}
    </>
  );
}

type StatProps = {
  label: string;
  widestLabel?: string;
  icon: ReactNode;
  value: string | null;
  longest: FigureText;
  widest: FigureText;
  search: TransactionsSearch | undefined;
};

const STAT =
  'flex min-h-stat flex-col justify-center rounded-focus font-text wide:flex-row wide:flex-wrap wide:items-center wide:justify-start wide:gap-x-3.5';

function Stat({label, widestLabel = label, icon, value, longest, widest, search}: StatProps) {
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
        {search && value !== null ? (
          <Link
            to='/transactions'
            search={search}
            className={cn(STAT, 'hit-area focus-inside hit-side hover:text-action')}
          >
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
  room,
  fallbackCurrency,
}: {
  today: string;
  pace: ScopedSpendingPace | undefined;
  room: ScopedSpendingPace[];
  fallbackCurrency: string;
}) {
  const currency = pace?.baseCurrency;
  const through = pace?.scope.through;
  const known = pace && currency && through;
  const isRunning = !pace || today <= pace.end;
  const [income = null, left = null] = known ? flowsOf(pace) : [];
  const rule = pace && {bankAccountIds: pace.scope.bankAccountIds};
  const flow = income !== null && pace && through && flowDrill('INCOME', pace.start, through, true);
  const money = (cents: number | null) => (cents === null ? null : centsMoney(cents, currency!));
  const longest = longestOf([income, left].map((cents) => ({text: money(cents) ?? ''})));
  const nines = ninesOver([...comparedCents(room), ...room.flatMap(flowsOf)]);
  const widest = longestOf([longest, {text: centsMoney(-nines, currency ?? fallbackCurrency)}]);
  return (
    <FigureRoom
      as='pair'
      longest={widest}
      className='mt-1.5 border-b border-rule pt-1.75 pb-4.5'
      data-testid='spending-stats'
    >
      <Stat
        label='Income'
        icon={<ArrowDownLeft aria-hidden className='size-4 icon-stroke text-positive' />}
        value={money(income)}
        longest={longest}
        widest={widest}
        search={flow ? {...flow, ...rule} : undefined}
      />
      <Stat
        label={isRunning ? LEFT_SO_FAR : 'Left over'}
        widestLabel={LEFT_SO_FAR}
        icon={<ArrowUpRight aria-hidden className='size-4 icon-stroke' />}
        value={money(left)}
        longest={longest}
        widest={widest}
        search={flow ? {...flow, cashFlows: ['INCOME', 'SPENDING'], ...rule} : undefined}
      />
    </FigureRoom>
  );
}
