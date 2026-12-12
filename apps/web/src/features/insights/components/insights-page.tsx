import {Link, useNavigate, useRouter} from '@tanstack/react-router';
import {FileUp, History, Landmark} from 'lucide-react';
import {type ReactNode, useState, useSyncExternalStore} from 'react';

import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {PageHeader} from '@/components/shared/layout/page-header';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Card} from '@/components/ui/card';
import {Drawer, DrawerContent, DrawerTitle} from '@/components/ui/drawer';
import {ScrollArea} from '@/components/ui/scroll-area';
import {Sheet, SheetContent, SheetTitle} from '@/components/ui/sheet';
import {TooltipProvider} from '@/components/ui/tooltip';
import {useAddData} from '@/features/add-data/use-add-data';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {isConnectedBank} from '@/features/banking/utils/bank-sync-status';
import {HeatTable, HeatTableSkeleton} from '@/features/dashboard/components/heat-table';
import {YearTable, YearTableSkeleton} from '@/features/dashboard/components/year-table';
import {formatMonth, monthDates} from '@/features/dashboard/utils/month';
import {yearColumnWidth} from '@/features/dashboard/utils/overview';
import {MerchantPanel} from '@/features/merchants/components/merchant-panel';
import {
  reportingCurrencyKnown,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {
  RecalculatingTotals,
  ReportingCurrencySetup,
} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {useLocalDate} from '@/hooks/use-local-date';

import {useBalanceLine} from '../api/use-balance-line';
import {useInsightsHistory} from '../api/use-insights-history';
import type {InsightsPeriodSearch, InsightsSearch} from '../types/insights-search';
import {periodSearch} from '../utils/insights-links';
import {formatPeriodSpan, periodMonths, periodOptions} from '../utils/insights-period';
import {buildMoneyFlow} from '../utils/money-flow';
import {
  categoryRows,
  flowTotals,
  sliceOverview,
  sumParts,
  yearPeriods,
} from '../utils/period-figures';
import {BalanceHistoryCard} from './balance-history-card';
import {CashFlowCard, type FlowBar} from './cash-flow-card';
import {CategoryList} from './category-list';
import {AllMerchantsPanel, BalanceCard, BillsCard, TopMerchants} from './insights-rail';
import {MoneyFlowView} from './money-flow';
import {PeriodPicker} from './period-picker';
import {TagTotalsCard} from './tag-totals-card';

/** Monthly bars up to this many months; a longer period is drawn by year. */
const MONTH_BARS = 24;

/** The rail stands beside the page from here; narrower, it follows the page and details open in a sheet. */
const RAIL_QUERY = '(min-width: 80rem)';
let railQuery: MediaQueryList | undefined;
const subscribeRail = (onChange: () => void) => {
  railQuery ??= matchMedia(RAIL_QUERY);
  railQuery.addEventListener('change', onChange);
  return () => railQuery?.removeEventListener('change', onChange);
};
const useRailBeside = () =>
  useSyncExternalStore(subscribeRail, () => (railQuery ??= matchMedia(RAIL_QUERY)).matches);

export type InsightsNavigation = {
  /** Pushes a new period, so Back returns to the one before. */
  setPeriod: (period: string) => void;
  /** The rest replace the entry: the view and the rail are part of looking at one period. */
  setSearch: (search: Partial<InsightsSearch>) => void;
};

export function InsightsPage({
  search,
  navigation,
}: {
  search: InsightsSearch;
  navigation: InsightsNavigation;
}) {
  return (
    // One provider for the page, so moving between figures shows the next tip without a new delay.
    <TooltipProvider delayDuration={300}>
      <AppBodyLayout>
        <InsightsGate title={<PageTitle />}>
          <InsightsReport search={search} navigation={navigation} />
        </InsightsGate>
      </AppBodyLayout>
    </TooltipProvider>
  );
}

export function InsightsGate({title, children}: {title: ReactNode; children: ReactNode}) {
  const reporting = useReportingCurrency();
  const {bankConnections, isError, error, refetch} = useGetAllBankConnections();
  const {bankSync, importOn, openImport} = useAddData();
  if (!reportingCurrencyKnown(reporting)) return title;
  if (isError)
    return (
      <>
        {title}
        <LoadErrorState title="Couldn't load your banks" error={error} onRetry={refetch} />
      </>
    );
  const connections = bankConnections?.filter(isConnectedBank);
  if (connections?.length === 0)
    return (
      <>
        {title}
        {bankSync ? (
          <StateMessage
            icon={Landmark}
            title='Connect a bank to see your cash flow'
            description='See what came in, what went out and where it went once one account has synced.'
          >
            <Button asChild>
              <Link to='/accounts'>Connect a bank</Link>
            </Button>
          </StateMessage>
        ) : (
          <StateMessage
            icon={FileUp}
            title='Import a statement file to see your cash flow'
            description='See what came in, what went out and where it went once you import a file.'
          >
            {importOn && (
              <Button onClick={openImport}>
                <FileUp />
                Import a file
              </Button>
            )}
          </StateMessage>
        )}
      </>
    );
  if (reporting.data?.setupRequired && reporting.data.currency === null)
    return (
      <>
        {title}
        <ReportingCurrencySetup />
      </>
    );
  if (reporting.data?.recalculating)
    return (
      <>
        {title}
        <RecalculatingTotals currency={reporting.data.currency} />
      </>
    );
  return children;
}

function InsightsReport({
  search,
  navigation,
}: {
  search: InsightsSearch;
  navigation: InsightsNavigation;
}) {
  const today = useLocalDate();
  const thisMonth = today.slice(0, 7);
  const history = useInsightsHistory(today);
  const {overview, breakdowns} = history;
  const firstMonth = overview?.months[0]?.month ?? thisMonth;
  const {period, from, to} = periodMonths(search.period?.toString(), firstMonth, thisMonth);
  const options = periodOptions(firstMonth, thisMonth);
  const periodLabel = options.find((option) => option.value === period)!.label;
  const end = monthDates(to).to;
  const range = {from: `${from}-01`, to: end < today ? end : today};
  const sliced = overview ? sliceOverview(overview, from, to) : null;
  const figures = sliced ? flowTotals(sliced.months) : null;
  const currency = overview?.currency ?? null;
  const byYear = (sliced?.months.length ?? 0) > MONTH_BARS;
  const kept = periodSearch(period);
  const router = useRouter();
  const navigate = useNavigate();
  const monthLink = (month: string) =>
    ({to: '/insights/months/$month', params: {month}, search: kept}) as const;
  const flowBars = (): FlowBar[] | null => {
    if (!sliced) return null;
    if (byYear) {
      return sliced.years.map((year) => ({
        key: year.year,
        tick: year.year,
        name: year.year,
        income: year.income,
        spending: year.spending,
        complete: year.months.every((point) => point.complete),
        href: `?period=${year.year}`,
        onOpen: () => navigation.setPeriod(year.year),
      }));
    }
    return sliced.months.map((point) => ({
      key: point.month,
      tick: formatMonth(point.month, 'MMM'),
      name: formatMonth(point.month),
      income: point.income,
      spending: point.spending,
      complete: point.complete,
      href: router.buildLocation(monthLink(point.month)).href,
      onOpen: () => void navigate(monthLink(point.month)),
    }));
  };
  const bars = flowBars();
  const flow =
    figures && breakdowns
      ? buildMoneyFlow({
          income: figures.income,
          spending: figures.spending,
          sources: sumParts(breakdowns.sources, from, to),
          categories: sumParts(breakdowns.categories, from, to),
        })
      : undefined;
  const categories = breakdowns ? categoryRows(breakdowns.categories, from, to) : null;
  const lastMonth = sliced?.months[sliced.months.length - 1];
  const balanceLine = useBalanceLine({
    months: sliced?.months ?? null,
    historyPlaceholder: history.isPlaceholderData,
    range,
    byDay: period === 'month',
    today,
    currency,
  });

  const railBeside = useRailBeside();
  const phone = useIsMobile();
  // Kept here, so a merchant opened from the list and closed again finds the list as it was.
  const [merchantSearch, setMerchantSearch] = useState('');
  const closeRail = () => {
    setMerchantSearch('');
    navigation.setSearch({merchant: undefined, merchants: undefined});
  };
  const selectMerchant = (merchant: string) => navigation.setSearch({merchant});
  const railDetail = () => {
    if (search.merchant) {
      return (
        <MerchantPanel
          id={search.merchant}
          onBack={search.merchants ? () => navigation.setSearch({merchant: undefined}) : undefined}
          onClose={closeRail}
        />
      );
    }
    if (search.merchants) {
      return (
        <AllMerchantsPanel
          range={range}
          periodLabel={periodLabel}
          onSelect={selectMerchant}
          onClose={closeRail}
          searchInput={merchantSearch}
          onSearchInputChange={setMerchantSearch}
        />
      );
    }
    return null;
  };
  const detail = railDetail();
  const railLabel = () => {
    if (detail && search.merchant) return 'Merchant';
    if (detail) return 'Merchants';
    return 'Insights rail';
  };
  const idleRail = (
    <>
      <TopMerchants
        range={overview ? range : null}
        onSelect={selectMerchant}
        onAll={() => navigation.setSearch({merchants: 'all'})}
      />
      <BillsCard today={today} />
      <BalanceCard
        balance={sliced ? (lastMonth?.balance ?? null) : undefined}
        end={lastMonth?.end}
        running={lastMonth?.end === today}
        currency={currency}
      />
    </>
  );

  if (history.isError)
    return (
      <>
        <PageTitle />
        <LoadErrorState
          title="Couldn't load your history"
          error={history.error}
          onRetry={history.refetch}
        />
      </>
    );
  if (overview?.months.length === 0)
    return (
      <>
        <PageTitle />
        <StateMessage
          icon={History}
          title='No history yet'
          description='Your cash flow appears here once the first transactions have synced.'
        />
      </>
    );

  const moneyFlow = () => {
    if (flow === undefined && history.breakdownsError) {
      return (
        <LoadErrorState
          size='section'
          title="Couldn't load where the money went"
          error={history.breakdownsError}
          onRetry={history.refetchBreakdowns}
        />
      );
    }
    if (flow === undefined) {
      return <div aria-hidden='true' className='h-60 animate-pulse rounded-md bg-muted' />;
    }
    if (flow === null) {
      return (
        <p className='text-body-small text-muted-foreground'>
          Nothing came in or went out in this period.
        </p>
      );
    }
    return <MoneyFlowView flow={flow} currency={currency} />;
  };
  const categorySection = () => {
    if (categories) {
      return (
        <CategoryList
          rows={categories}
          currency={currency}
          search={kept}
          periodLabel={periodLabel}
        />
      );
    }
    if (history.breakdownsError) {
      return (
        <LoadErrorState
          title="Couldn't load spending by category"
          error={history.breakdownsError}
          onRetry={history.refetchBreakdowns}
        />
      );
    }
    return (
      <Section title='Categories' loaded={false}>
        <div aria-hidden='true' className='h-72 animate-pulse rounded-md bg-muted' />
      </Section>
    );
  };
  return (
    <div>
      <PageHeader wrap className='mb-4'>
        <h1 className='text-page-title'>Insights</h1>
        {/* The periods scroll out to the page's edge, so beside the title this padding keeps them off it. */}
        <div className='ml-auto min-w-0 max-md:basis-full md:pl-(--page-inset)'>
          <PeriodPicker options={options} value={period} onChange={navigation.setPeriod} />
        </div>
      </PageHeader>
      <p className='mb-3 text-body-small text-muted-foreground'>
        {overview ? formatPeriodSpan(from, to) : ' '}
      </p>
      <div className='grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_20rem]'>
        <div className='grid min-w-0 gap-3'>
          <CashFlowCard
            figures={figures}
            currency={currency}
            bars={bars}
            unit={byYear ? 'year' : 'month'}
            view={search.view === 'table' ? 'table' : 'chart'}
            onViewChange={(view) =>
              navigation.setSearch({view: view === 'table' ? 'table' : undefined})
            }
          />
          {search.view === 'table' && (
            <PeriodTables
              search={kept}
              sliced={sliced}
              breakdowns={breakdowns}
              from={from}
              to={to}
              error={history.breakdownsError}
              onRetry={history.refetchBreakdowns}
            />
          )}
          <BalanceHistoryCard
            points={balanceLine.points}
            unit={balanceLine.unit}
            currency={currency}
            error={balanceLine.isError ? balanceLine.error : undefined}
            onRetry={balanceLine.refetch}
            onPick={(month) => void navigate(monthLink(month))}
          />
          <Section title='Where the money went' loaded={flow !== undefined}>
            {moneyFlow()}
          </Section>
          {categorySection()}
          <TagTotalsCard
            today={today}
            from={from}
            to={to}
            byYear={byYear}
            months={sliced?.months ?? null}
          />
        </div>
        {railBeside ? (
          <aside aria-label={railLabel()} className='grid min-w-0 gap-3'>
            {detail ? <Card className='p-4'>{detail}</Card> : idleRail}
          </aside>
        ) : (
          <aside aria-label='Insights rail' className='grid min-w-0 gap-3'>
            {idleRail}
          </aside>
        )}
      </div>
      {!railBeside &&
        (phone ? (
          // A phone's drawer drags down to close, like every other one.
          <Drawer
            open={!!detail}
            onOpenChange={(open) => {
              if (!open) closeRail();
            }}
          >
            <DrawerContent aria-describedby={undefined} className='max-h-[90dvh] overflow-hidden'>
              <DrawerTitle className='sr-only'>
                {search.merchant ? 'Merchant' : 'Merchants'}
              </DrawerTitle>
              {/* The drawer itself takes no touch scrolling, so its content scrolls in here. */}
              <div className='min-h-0 overflow-y-auto overscroll-contain px-6 pt-4 pb-[calc(--spacing(6)+env(safe-area-inset-bottom))]'>
                {detail}
              </div>
            </DrawerContent>
          </Drawer>
        ) : (
          <Sheet
            open={!!detail}
            onOpenChange={(open) => {
              if (!open) closeRail();
            }}
          >
            <SheetContent
              aria-describedby={undefined}
              closeButton={false}
              className='w-full p-0 sm:max-w-md'
            >
              <SheetTitle className='sr-only'>
                {search.merchant ? 'Merchant' : 'Merchants'}
              </SheetTitle>
              <ScrollArea className='min-h-0 flex-1'>
                <div className='p-6'>{detail}</div>
              </ScrollArea>
            </SheetContent>
          </Sheet>
        ))}
    </div>
  );
}

function PageTitle() {
  return (
    <PageHeader className='mb-4'>
      <h1 className='text-page-title'>Insights</h1>
    </PageHeader>
  );
}

function Section({title, loaded, children}: {title: string; loaded: boolean; children: ReactNode}) {
  return (
    <Card
      role='region'
      aria-label={title}
      aria-busy={!loaded || undefined}
      className='grid min-w-0 gap-4 p-4'
    >
      <h2 className='text-card-title'>{title}</h2>
      {children}
    </Card>
  );
}

function PeriodTables({
  search,
  sliced,
  breakdowns,
  from,
  to,
  error,
  onRetry,
}: {
  search: InsightsPeriodSearch;
  sliced: ReturnType<typeof sliceOverview> | null;
  breakdowns: ReturnType<typeof useInsightsHistory>['breakdowns'];
  from: string;
  to: string;
  error: unknown;
  onRetry: () => void;
}) {
  const years = breakdowns
    ? {
        categories: yearPeriods(breakdowns.categories, from, to),
        sources: yearPeriods(breakdowns.sources, from, to),
      }
    : null;
  if (!sliced) return <YearTableSkeleton />;
  const columnWidth = years
    ? yearColumnWidth([...years.categories, ...years.sources], sliced.months, sliced.currency)
    : '';
  const heatTables = () => {
    if (years) {
      return (
        <>
          <HeatTable
            title='Spending by category'
            periods={years.categories}
            months={sliced.months}
            currency={sliced.currency}
            kind='category'
            columnWidth={columnWidth}
            categorySearch={search}
          />
          <HeatTable
            title='Income by source'
            periods={years.sources}
            months={sliced.months}
            currency={sliced.currency}
            kind='source'
            columnWidth={columnWidth}
          />
        </>
      );
    }
    if (error) {
      return (
        <LoadErrorState
          title="Couldn't load spending and income by year"
          error={error}
          onRetry={onRetry}
        />
      );
    }
    return (
      <>
        <HeatTableSkeleton title='Spending by category' kind='category' />
        <HeatTableSkeleton title='Income by source' kind='source' />
      </>
    );
  };
  return (
    <>
      <YearTable key={`${from}-${to}`} overview={sliced} search={search} />
      {heatTables()}
    </>
  );
}
