import {Link, useNavigate, useRouter} from '@tanstack/react-router';
import type {BankTransactionCategoryFilterValue} from '@wisp/contracts';
import {FileQuestion} from 'lucide-react';
import type {ReactNode} from 'react';

import {BandMessage} from '@/components/shared/band-message';
import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {shownFailure} from '@/components/shared/load-failure';
import {LoadMore} from '@/components/shared/load-more';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Button} from '@/components/ui/button';
import {Card} from '@/components/ui/card';
import {TooltipProvider} from '@/components/ui/tooltip';
import {useHasMissingBaseAmounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {TransactionListRow} from '@/features/banking/components/transaction-list-row';
import {isBankTransactionCategoryFilterValue} from '@/features/banking/types/bank-transaction';
import {LoadingLabel, TextBone, TileRowsSkeleton} from '@/features/dashboard/components/loading';
import {categoryDrill} from '@/features/dashboard/utils/drill-links';
import {categoryLabel, wholeCents} from '@/features/dashboard/utils/format';
import {formatMoney, toCents} from '@/features/dashboard/utils/money';
import {monthDates} from '@/features/dashboard/utils/month';
import {useGetMerchants} from '@/features/merchants/api/use-get-merchants';
import {MerchantRow} from '@/features/merchants/components/merchant-row';
import {countLabel} from '@/features/merchants/utils/merchant-format';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useLocalDate} from '@/hooks/use-local-date';

import {useCategoryTransactions} from '../api/use-category-transactions';
import {useHistoryMonths} from '../api/use-history-months';
import {useInsightsHistory} from '../api/use-insights-history';
import {usePeriodSpending} from '../api/use-period-spending';
import type {InsightsSearch, InsightsSubPageSearch} from '../types/insights-search';
import {type CategoryBar, categoryBars} from '../utils/category-figures';
import {insightsSearch, periodSearch} from '../utils/insights-links';
import {
  calendarPeriod,
  formatPeriodSpan,
  periodMonths,
  periodOptions,
} from '../utils/insights-period';
import {noData} from '../utils/no-data';
import {insightsPeriod, spendingPeriod} from '../utils/spending-period';
import {CategoryBars, CategoryBarsLoading} from './category-bars';
import {InsightsBackLink} from './insights-back-link';
import {InsightsGate} from './insights-gate';
import {PeriodPicker} from './period-picker';

const TOP = 6;

export function CategoryPage({
  category,
  search,
}: {
  category: string;
  search: InsightsSubPageSearch;
}) {
  const title = <CategoryTitle category={category} search={search} />;
  return (
    // One provider for the page, so moving between figures shows the next tip without a new delay.
    <TooltipProvider delayDuration={300}>
      <AppBodyLayout>
        {isBankTransactionCategoryFilterValue(category) ? (
          <InsightsGate title={title}>
            <CategoryReport category={category} search={search} />
          </InsightsGate>
        ) : (
          <>
            <InsightsBackLink search={search} title='Category not found' />
            <h1 className='mb-3 text-page-title max-md:hidden'>Category not found</h1>
            <StateMessage
              icon={FileQuestion}
              title='No category at this address'
              description='Check the address, or choose a category in Insights.'
            >
              <Button variant='outline' asChild>
                <Link to='/insights' search={insightsSearch(search)}>
                  Open Insights
                </Link>
              </Button>
            </StateMessage>
          </>
        )}
      </AppBodyLayout>
    </TooltipProvider>
  );
}

function CategoryTitle({
  category,
  search,
  span,
}: {
  category: string;
  search: InsightsSubPageSearch;
  /** Null while it loads. */
  span?: string | null;
}) {
  return (
    <header className='grid justify-items-start gap-1'>
      <InsightsBackLink search={search} title={categoryLabel(category)} />
      <div>
        <h1 className='text-page-title max-md:hidden'>{categoryLabel(category)}</h1>
        {span !== undefined && (
          <p className='mt-0.5 text-body-small text-muted-foreground'>
            {span ?? <TextBone className='w-[13em]' />}
          </p>
        )}
      </div>
    </header>
  );
}

function CategoryReport({
  category,
  search,
}: {
  category: BankTransactionCategoryFilterValue;
  search: InsightsSubPageSearch;
}) {
  const today = useLocalDate();
  const thisMonth = today.slice(0, 7);
  const {history} = useHistoryMonths(today);
  const navigate = useNavigate();
  const router = useRouter();
  const firstMonth = history?.months[0] ?? thisMonth;
  const {period, from, to} = periodMonths(search.period?.toString(), firstMonth, thisMonth);
  const options = periodOptions(firstMonth, thisMonth, period);
  const end = monthDates(to).to;
  const lastDay = end < today ? end : today;
  const calendar = calendarPeriod(period, thisMonth);
  const counted = usePeriodSpending(
    calendar?.interval ?? 'month',
    calendar?.start ?? `${thisMonth}-01`,
    today,
    !!history && !!calendar,
  );
  // Insights counts a month or year through its last covered day, so this page of it stops there too.
  const through = (calendar && counted.spending?.through) ?? lastDay;
  const waiting = !history || (!!calendar && !counted.spending);
  const read = useInsightsHistory(today, through < lastDay ? through : undefined);
  const categories = waiting ? null : read.categories;
  const kept = {...periodSearch(period), compare: search.compare, tab: search.tab};
  const monthSearch = (month: string): InsightsSearch => ({
    period: insightsPeriod(month),
    compare: search.compare,
  });
  const oneMonth = calendar?.interval === 'month';
  const range = waiting ? null : {from: `${from}-01`, to: through};
  const figures = categories
    ? categoryBars(categories, category, from, to, {
        monthHref: (month) =>
          router.buildLocation({to: '/insights', search: monthSearch(month)}).href,
        yearHref: (year) =>
          router.buildLocation({
            to: '/insights/categories/$category',
            params: {category},
            search: {...kept, ...periodSearch(year)},
          }).href,
      })
    : null;
  const open = (bar: CategoryBar) =>
    void navigate(
      bar.unit === 'month'
        ? {to: '/insights', search: monthSearch(bar.key)}
        : {
            to: '/insights/categories/$category',
            params: {category},
            search: {...kept, ...periodSearch(bar.key)},
          },
    );
  const setPeriod = (next: string) =>
    void navigate({
      to: '/insights/categories/$category',
      params: {category},
      search: {...periodSearch(next), compare: search.compare, tab: search.tab},
    });
  const span = waiting ? null : formatPeriodSpan(from, through.slice(0, 7));
  const currency = history?.currency ?? null;

  if (read.isError || counted.isError || (!categories && read.categoriesError))
    return (
      <>
        <CategoryTitle category={category} search={search} span={span} />
        <LoadErrorState
          title="Couldn't load this category"
          error={shownFailure([
            ...(read.isError ? [read.error] : []),
            ...(counted.isError ? [counted.error] : []),
            ...(categories ? [] : [read.categoriesError]),
          ])}
          onRetry={() =>
            Promise.all([
              read.refetch(),
              read.refetchCategories(),
              ...(calendar ? [counted.refetch()] : []),
            ])
          }
        />
      </>
    );

  const missing =
    calendar &&
    counted.spending &&
    noData(
      counted.spending,
      spendingPeriod(insightsPeriod(calendar.interval === 'year' ? period : from), today),
    );
  const header = (
    <div className='grid gap-3'>
      <CategoryTitle category={category} search={search} span={span} />
      <PeriodPicker options={options} value={period} onChange={setPeriod} />
    </div>
  );
  if (missing)
    return (
      <div className='grid gap-4'>
        {header}
        <BandMessage title={missing.title}>{missing.detail}</BandMessage>
      </div>
    );

  return (
    <div className='grid gap-4'>
      {header}
      <div className='grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_20rem]'>
        <div className='grid min-w-0 gap-3'>
          <Card
            role='region'
            aria-label='Spending'
            aria-busy={!figures || undefined}
            className='grid min-w-0 gap-4 p-4'
          >
            <h2 className='text-card-title'>Spending</h2>
            <dl className='grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-x-4 gap-y-3'>
              <Figure label='Spent'>{figures && wholeCents(figures.total, currency)}</Figure>
              {(figures ? figures.average !== null : !oneMonth) && (
                <Figure label='Average month'>
                  {figures?.average != null && wholeCents(figures.average, currency)}
                </Figure>
              )}
            </dl>
            {figures
              ? figures.bars.length > 1 && (
                  <CategoryBars
                    bars={figures.bars}
                    average={figures.unit === 'month' ? figures.average : null}
                    currency={currency}
                    onOpen={open}
                  />
                )
              : !oneMonth && <CategoryBarsLoading />}
          </Card>
          <CategoryTransactions category={category} range={range} />
        </div>
        <aside aria-label='Category details' className='grid min-w-0 gap-3'>
          <CategoryMerchants
            category={category}
            range={range}
            onSelect={(merchant) =>
              void navigate({
                to: '/insights',
                search: {...insightsSearch({...kept, tab: undefined}), merchant},
              })
            }
          />
        </aside>
      </div>
    </div>
  );
}

function Figure({label, children}: {label: string; children: ReactNode}) {
  return (
    <div data-testid='category-figure' className='min-w-0'>
      <dt className='text-label text-muted-foreground'>{label}</dt>
      <dd className='numeric text-xl font-semibold tracking-tight whitespace-nowrap max-sm:text-lg'>
        {children || <TextBone className='w-[4em]' />}
      </dd>
    </div>
  );
}

function CategoryMerchants({
  category,
  range,
  onSelect,
}: {
  category: BankTransactionCategoryFilterValue;
  range: {from: string; to: string} | null;
  onSelect: (merchantId: string) => void;
}) {
  const {data, isPending, isPlaceholderData, error, refetch} = useGetMerchants(
    '',
    range,
    TOP,
    category,
  );
  const accepted = useSettledCurrencyAccepted();
  const page = data?.pages[0];
  // Another period's merchants, or ones in another currency, never stand under this period.
  const waiting =
    !range ||
    isPlaceholderData ||
    (!!page && page.merchants.length > 0 && !accepted(page.baseCurrency));
  const merchants = page?.merchants.filter((merchant) => toCents(merchant.spent) > 0) ?? [];
  const merchantList = () => {
    if (isPending || waiting) {
      return (
        <div aria-busy='true'>
          <LoadingLabel>Loading merchants</LoadingLabel>
          <ul aria-hidden='true' className='-mx-4 -mb-2 divide-y divide-border/60'>
            <TileRowsSkeleton count={TOP} />
          </ul>
        </div>
      );
    }
    if (!page) {
      return (
        <LoadErrorState
          size='section'
          title="Couldn't load merchants"
          error={error}
          onRetry={refetch}
        />
      );
    }
    if (merchants.length === 0) {
      return <p className='text-body-small text-muted-foreground'>No merchants in this period.</p>;
    }
    return (
      <ul className='-mx-4 -mb-2 divide-y divide-border/60'>
        {merchants.map((merchant) => (
          <li key={merchant.id}>
            <MerchantRow
              merchant={merchant}
              onSelect={onSelect}
              detail={countLabel(merchant.count, 'transaction')}
              amount={formatMoney(merchant.spent, page.baseCurrency)}
            />
          </li>
        ))}
      </ul>
    );
  };
  return (
    <Card role='region' aria-label='Top merchants' className='grid min-w-0 content-start gap-3 p-4'>
      <h2 className='text-card-title'>Top merchants</h2>
      {merchantList()}
    </Card>
  );
}

function CategoryTransactions({
  category,
  range,
}: {
  category: BankTransactionCategoryFilterValue;
  range: {from: string; to: string} | null;
}) {
  const missingBaseAmounts = useHasMissingBaseAmounts();
  return (
    <Card role='region' aria-label='Transactions' className='min-w-0'>
      {range ? (
        <TransactionPages
          drill={categoryDrill(category, range.from, range.to, missingBaseAmounts)}
          empty={`No ${categoryLabel(category)} transactions in this period.`}
        />
      ) : (
        <>
          <TransactionsHeader />
          <TransactionsSkeleton />
        </>
      )}
    </Card>
  );
}

function TransactionsSkeleton() {
  return (
    <div aria-busy='true'>
      <LoadingLabel>Loading transactions</LoadingLabel>
      <ul aria-hidden='true' className='divide-y divide-border/60 px-2 pb-2'>
        <TileRowsSkeleton count={8} />
      </ul>
    </div>
  );
}

function TransactionsHeader({drill}: {drill?: ReturnType<typeof categoryDrill>}) {
  return (
    <header className='flex min-h-11 items-center justify-between gap-3 px-4 pt-2'>
      <h2 className='text-card-title'>Transactions</h2>
      {drill && (
        <TextAction asChild className='-mr-2'>
          <Link to='/transactions' search={drill}>
            Open in Transactions
          </Link>
        </TextAction>
      )}
    </header>
  );
}

function TransactionPages({
  drill,
  empty,
}: {
  drill: ReturnType<typeof categoryDrill>;
  empty: string;
}) {
  const query = useCategoryTransactions(drill);
  const {data, isPending, error, refetch} = query;
  const transactions = data?.pages.flatMap((page) => page.transactions) ?? [];
  const transactionList = () => {
    if (isPending) return <TransactionsSkeleton />;
    if (!data) {
      return (
        <div className='px-4 pb-4'>
          <LoadErrorState
            size='section'
            title="Couldn't load transactions"
            error={error}
            onRetry={refetch}
          />
        </div>
      );
    }
    if (transactions.length === 0) {
      return <p className='px-4 pb-4 text-body-small text-muted-foreground'>{empty}</p>;
    }
    return (
      <>
        <ul className='divide-y divide-border/60 px-2 pb-2'>
          {transactions.map((transaction) => (
            <li key={transaction.id}>
              <TransactionListRow
                transaction={transaction}
                link={{to: '/transactions', search: {...drill, transactionId: transaction.id}}}
              />
            </li>
          ))}
        </ul>
        <LoadMore query={query} />
      </>
    );
  };
  return (
    <>
      <TransactionsHeader drill={drill} />
      {transactionList()}
    </>
  );
}
