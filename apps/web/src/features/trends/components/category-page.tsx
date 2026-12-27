import {Link, type LinkProps, useNavigate, useRouter} from '@tanstack/react-router';
import type {BankTransactionCategoryFilterValue} from '@wisp/contracts';
import {FileQuestion} from 'lucide-react';
import {type ReactNode, useEffect, useRef, useState} from 'react';

import {Figure as CoreFigure} from '@/components/core/figure';
import {PageColumns} from '@/components/core/page-columns';
import {RowLink} from '@/components/core/row';
import {SidePlace} from '@/components/core/side-place';
import {useWide} from '@/components/core/use-wide';
import {BandMessage} from '@/components/shared/band-message';
import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {shownFailure} from '@/components/shared/load-failure';
import {LoadMore} from '@/components/shared/load-more';
import {LoadingLabel, TextBone, TileRowsSkeleton} from '@/components/shared/loading';
import {usePageContent} from '@/components/shared/page-status';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Button} from '@/components/ui/button';
import {Card} from '@/components/ui/card';
import {TooltipProvider} from '@/components/ui/tooltip';
import {useHasMissingBaseAmounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {MerchantMark} from '@/features/banking/components/merchant-mark';
import {TransactionListRow} from '@/features/banking/components/transaction-list-row';
import {isBankTransactionCategoryFilterValue} from '@/features/banking/types/bank-transaction';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';
import {categoryDrill} from '@/features/banking/utils/drill-links';
import {noData} from '@/features/banking/utils/no-data';
import {useGetMerchants} from '@/features/merchants/api/use-get-merchants';
import {MerchantLayer} from '@/features/merchants/components/merchant-layer';
import {countLabel} from '@/features/merchants/utils/merchant-format';
import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';
import {wholeCents} from '@/utils/format';
import {formatMoney, toCents} from '@/utils/money';
import {monthDates} from '@/utils/month';
import {holdPageScroll} from '@/utils/page-scroller';

import {useCategoryTransactions} from '../api/use-category-transactions';
import {useFiguresAccepted} from '../api/use-figures-accepted';
import {useHistoryMonths} from '../api/use-history-months';
import {usePeriodSpending} from '../api/use-period-spending';
import {useTrendsHistory} from '../api/use-trends-history';
import type {TrendsSearch, TrendsSubPageSearch} from '../types/trends-search';
import {type CategoryBar, categoryBars} from '../utils/category-figures';
import {spendingPeriod} from '../utils/spending-period';
import {spendingSearch, subPagePeriod, trendsSearch} from '../utils/trends-links';
import {
  calendarPeriod,
  formatPeriodSpan,
  periodMonths,
  periodOptions,
} from '../utils/trends-period';
import {CategoryBars, CategoryBarsLoading} from './category-bars';
import {PeriodPicker} from './period-picker';
import {TrendsBackLink} from './trends-back-link';
import {TrendsGate} from './trends-gate';

const TOP = 6;

const merchantRow = (id: string | undefined) =>
  document.querySelector<HTMLElement>(`main [data-merchant-row='${id}']`);

export function CategoryPage({category, search}: {category: string; search: TrendsSubPageSearch}) {
  const startDay = useMonthStartDay();
  const title = <CategoryTitle category={category} search={search} />;
  return (
    // Radix: tooltips under one TooltipProvider skip the delay when moving from one to the next.
    <TooltipProvider delayDuration={300}>
      <AppBodyLayout>
        {isBankTransactionCategoryFilterValue(category) ? (
          <TrendsGate title={title}>
            <CategoryReport category={category} search={search} />
          </TrendsGate>
        ) : (
          <>
            <TrendsBackLink search={search} title='Category not found' />
            <h1 className='mb-3 text-page-title max-md:hidden'>Category not found</h1>
            <StateMessage
              icon={FileQuestion}
              title='No category at this address'
              description='Check the address, or choose a category in Trends.'
            >
              <Button variant='outline' asChild>
                <Link to='/trends' search={trendsSearch(search, startDay)}>
                  Open Trends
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
  search: TrendsSubPageSearch;
  span?: string | null;
}) {
  return (
    <header className='grid justify-items-start gap-1'>
      <TrendsBackLink search={search} title={categoryLabel(category)} />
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
  search: TrendsSubPageSearch;
}) {
  const today = useLocalDate();
  const startDay = useMonthStartDay();
  const thisMonth = today.slice(0, 7);
  const {history} = useHistoryMonths(today);
  const navigate = useNavigate();
  const router = useRouter();
  const wide = useWide();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const lastMerchant = useRef(search.merchant);
  useEffect(() => {
    if (search.merchant) lastMerchant.current = search.merchant;
  }, [search.merchant]);
  const closeMerchant = () => {
    holdPageScroll();
    if (router.history.location.state.merchantOpened) return router.history.back();
    void navigate({
      to: '.',
      search: {...search, merchant: undefined},
      replace: true,
      resetScroll: false,
    });
  };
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
  const through = (calendar && counted.spending?.through) ?? lastDay;
  const waiting = !history || (!!calendar && !counted.spending);
  const read = useTrendsHistory(today, through < lastDay ? through : undefined);
  const categories = waiting ? null : read.categories;
  usePageContent(categories !== null);
  const kept = {...subPagePeriod(period), compare: search.compare, tab: search.tab};
  const monthSearch = (month: string): TrendsSearch => ({
    ...spendingSearch(month, startDay),
    compare: search.compare,
  });
  const oneMonth = calendar?.interval === 'month';
  const range = waiting ? null : {from: `${from}-01`, to: through};
  const figures = categories
    ? categoryBars(categories, category, from, to, {
        monthHref: (month) =>
          router.buildLocation({to: '/trends', search: monthSearch(month)}).href,
        yearHref: (year) =>
          router.buildLocation({
            to: '/trends/categories/$category',
            params: {category},
            search: {...kept, ...subPagePeriod(year)},
          }).href,
      })
    : null;
  const open = (bar: CategoryBar) =>
    void navigate(
      bar.unit === 'month'
        ? {to: '/trends', search: monthSearch(bar.key)}
        : {
            to: '/trends/categories/$category',
            params: {category},
            search: {...kept, ...subPagePeriod(bar.key)},
          },
    );
  const setPeriod = (next: string) =>
    void navigate({
      to: '/trends/categories/$category',
      params: {category},
      search: {...subPagePeriod(next), compare: search.compare, tab: search.tab},
    });
  const merchants = (
    <CategoryMerchants
      category={category}
      range={range}
      opened={search.merchant}
      linkTo={(merchant) => ({
        to: '/trends/categories/$category',
        params: {category},
        search: {...search, merchant},
      })}
    />
  );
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
      spendingPeriod(calendar.interval === 'year' ? Number(period) : from, today),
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
      <PageColumns
        main={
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
            {!wide && merchants}
          </div>
        }
        side={
          wide && (
            <SidePlace
              list={merchants}
              panel={{ref: setHost, isOpen: search.merchant !== undefined}}
            />
          )
        }
        sideLabel='Category details'
      />
      <MerchantLayer
        id={search.merchant}
        panel={host}
        opener={() => merchantRow(lastMerchant.current)}
        onClose={closeMerchant}
      />
    </div>
  );
}

function Figure({label, children}: {label: string; children: ReactNode}) {
  return (
    <div className='min-w-0'>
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
  opened,
  linkTo,
}: {
  category: BankTransactionCategoryFilterValue;
  range: {from: string; to: string} | null;
  opened: string | undefined;
  linkTo: (merchantId: string) => Pick<LinkProps, 'to' | 'params' | 'search'>;
}) {
  const {data, isPending, isPlaceholderData, error, refetch} = useGetMerchants(
    '',
    range,
    TOP,
    category,
  );
  const accepted = useFiguresAccepted();
  const page = data?.pages[0];
  const waiting =
    !range ||
    isPlaceholderData ||
    (!!page &&
      !accepted({
        hasData: page.merchants.length > 0,
        currency: page.baseCurrency,
        hasAmounts: page.merchants.length > 0,
      }));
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
    const money = (amount: string) => formatMoney(amount, page.baseCurrency);
    return (
      <ul>
        {merchants.map((merchant) => (
          <li key={merchant.id} className='@container/rows min-h-row'>
            <RowLink
              look='list'
              data-merchant-row={merchant.id}
              {...linkTo(merchant.id)}
              state={{merchantOpened: true}}
              resetScroll={false}
              selected={merchant.id === opened}
              leading={<MerchantMark merchant={merchant} />}
              title={merchant.name}
              detail={countLabel(merchant.count, 'transaction')}
              value={
                <CoreFigure size='amount' longest={{text: money(merchant.spent)}}>
                  {money(merchant.spent)}
                </CoreFigure>
              }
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
  return (
    <Card role='region' aria-label='Transactions' className='min-w-0'>
      {range ? (
        <TransactionPages
          drill={categoryDrill(category, range.from, range.to)}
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
  const missingBaseAmounts = useHasMissingBaseAmounts();
  const query = useCategoryTransactions(
    missingBaseAmounts ? {...drill, baseAmount: 'PRESENT'} : drill,
  );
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
