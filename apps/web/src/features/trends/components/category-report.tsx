import {useRouter} from '@tanstack/react-router';
import type {BankTransactionCategoryFilterValue} from '@wisp/contracts';
import {type ReactNode, useEffect, useState} from 'react';

import {TextLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {PageColumns, UnderTitleRow} from '@/components/core/page-columns';
import {SidePlace} from '@/components/core/side-place';
import {TabStrip, TabsBone} from '@/components/core/tabs';
import {useWide} from '@/components/core/use-wide';
import {LoadingTogether} from '@/components/shared/list-section';
import {usePageContent} from '@/components/shared/page-status';
import type {ReportChoice} from '@/features/banking/api/report-scope';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {useSpendingNotes} from '@/features/banking/api/use-spending-notes';
import {useSpendingReading} from '@/features/banking/api/use-spending-reading';
import {wordsOf} from '@/features/banking/components/empty-period-words';
import {SpendingNotes} from '@/features/banking/components/spending-notes';
import {categoryDrill} from '@/features/banking/utils/drill-links';
import {emptyPeriod} from '@/features/banking/utils/empty-period';
import {arrivalOf} from '@/features/banking/utils/first-fetch';
import {joinedDuring} from '@/features/banking/utils/scope-notes';
import {type Calendar, periodSearch, shownPeriod} from '@/features/banking/utils/shown-period';
import {chosenAccounts} from '@/features/banking/utils/spending-days';
import {MerchantLayer} from '@/features/merchants/components/merchant-layer';
import {
  reportingCurrencyKnown,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useIsInTime} from '@/hooks/use-is-in-time';
import {useFocusOpener} from '@/hooks/use-opener';
import {useShownEntry} from '@/hooks/use-shown-entry';
import {toCents} from '@/utils/money';
import {holdPageScroll} from '@/utils/page-scroller';

import {
  type CategoryMerchantsRead,
  useCategoryHistory,
  useCategoryMerchants,
} from '../api/report-reads';
import {useUncountedInCategory} from '../api/use-category-transactions';
import {useFiguresAccepted} from '../api/use-figures-accepted';
import {useWaitsForNotes} from '../hooks/use-waits-for-notes';
import type {CategorySearch} from '../types/trends-search';
import {ACCOUNTS_BUTTON} from '../utils/accounts-opener';
import {categoryFigures} from '../utils/category-figures';
import {categoryPeriod, periodChoices} from '../utils/category-periods';
import {merchantRow} from '../utils/merchant-row';
import {rememberTrendsRows, trendsRows} from '../utils/remembered-rows';
import {CategoryMerchants, MoreMerchantsBone} from './category-merchants';
import {
  CategorySpending,
  EmptyCategorySpending,
  LoadingCategorySpending,
} from './category-spending';
import {
  CategoryTransactions,
  LoadingCategoryTransactions,
  TransactionsHeadingBone,
} from './category-transactions';
import {PART} from './report-frame';

const TRANSACTION_BONES = 8;

export function CategoryReport({
  title,
  category,
  search,
  calendar,
  onChange,
}: {
  title: ReactNode;
  category: BankTransactionCategoryFilterValue;
  search: CategorySearch;
  calendar: Calendar;
  onChange: (next: Partial<CategorySearch>, options?: {replace: boolean}) => void;
}) {
  const {today} = calendar;
  const {accounts, merchant} = search;
  const period = categoryPeriod(search, calendar);
  const choice: ReportChoice = {
    accounts,
    period: (period.opened ?? shownPeriod({}, calendar)).query,
  };
  const round = JSON.stringify([category, choice, period.start, period.end, today]);
  const wide = useWide();
  const router = useRouter();
  const shown = useShownEntry();
  const [merchantPlace, setMerchantPlace] = useState<HTMLElement | null>(null);
  useFocusOpener();

  const reporting = useReportingCurrency();
  const accepted = useFiguresAccepted();
  const connections = useGetAllBankConnections();
  const arrival = arrivalOf(connections.bankConnections);
  const isVisitInTime = useIsInTime('visit');
  const [remembered] = useState(trendsRows);
  const reading = useSpendingReading(today, choice);
  const all = useSpendingReading(today, {...choice, accounts: undefined});
  const {
    coverage,
    pace,
    shown: counted,
    hasNotes,
    isRoomKnown,
    areAnswersIn,
    reachable: reachableNow,
    hasRoom,
    accountNames,
  } = useSpendingNotes({
    today,
    scope: choice,
    periodEnd: period.end,
    reading,
    all,
    isCurrencyKnown: reportingCurrencyKnown(reporting),
    isAccepted: ({lastCoveredDay, baseCurrency}) =>
      accepted({hasData: lastCoveredDay !== null, currency: baseCurrency}),
    hadNotes: remembered.hasNotes > 0,
    areNamesRead: connections.fetchStatus !== 'fetching',
    isInTime: isVisitInTime,
  });
  useEffect(() => {
    if (hasNotes !== undefined) rememberTrendsRows({hasNotes: Number(hasNotes)});
  }, [hasNotes]);

  const history = useCategoryHistory(today, accounts, period);
  const months = pace && history.data;
  const failure = useHeldFailure(history.read, {
    scope: round,
    section: {missing: !months, reads: [reading, reporting, all, coverage]},
  });
  const paceFailure = useHeldFailure(reading, {
    scope: round,
    section: {missing: !pace, reads: [history.read, reporting, all, coverage]},
  });
  const failed = months ? undefined : (failure ?? paceFailure);
  const through = months?.scope.through;
  const figures = months && categoryFigures(months, category, period, calendar);
  const range = figures && through ? {from: figures.from, to: through} : undefined;
  const listedPeriod = JSON.stringify([round, months?.baseCurrency]);
  const merchantsRead: CategoryMerchantsRead = {
    period: listedPeriod,
    asOf: today,
    accounts,
    category,
    range,
  };
  const merchants = useCategoryMerchants(merchantsRead);
  const merchantsFailure = useHeldFailure(merchants.read, {
    scope: round,
    section: {missing: range !== undefined && !merchants.data, reads: [reporting]},
  });
  usePageContent(months !== undefined);

  const isPeriodKnown = period.opened
    ? pace?.spending !== null
    : months?.periods.some(({total}) => total !== null);
  const empty =
    pace && months
      ? emptyPeriod(
          {...pace, isKnown: Boolean(isPeriodKnown)},
          {...period, interval: period.opened?.interval ?? 'month'},
          calendar,
          {arrival},
        )
      : null;
  const {isTogether, names, reachable} = useWaitsForNotes({
    round,
    isRoomKnown,
    hasRoom,
    hasTotal: reading.pace !== undefined && history.data !== undefined,
    hasFigures: months !== undefined,
    hasFailed: failed !== undefined,
    areAnswersIn,
    total: pace,
    accountNames,
    basis: {reachable: reachableNow},
  });

  const closeMerchant = () => {
    if (!shown.merchantOpened) return onChange({merchant: undefined}, {replace: true});
    holdPageScroll();
    router.history.back();
  };

  const allFailure = useHeldFailure(all);
  const [knownStart, setKnownStart] = useState<string>();
  const {data: every} = all;
  const isBelieved =
    every && accepted({hasData: every.lastCoveredDay !== null, currency: every.baseCurrency});
  const dataStart = isBelieved ? (every.firstDate ?? today) : knownStart;
  if (dataStart !== knownStart) setKnownStart(dataStart);
  const firstDate = dataStart ?? (allFailure && today);
  const choices = firstDate ? periodChoices(period, firstDate, calendar) : undefined;
  const drill = range && {
    ...categoryDrill(category, range.from, range.to),
    ...chosenAccounts(months, accounts),
  };
  const hasUncounted = figures?.isPartUncounted ?? false;
  const uncounted = useUncountedInCategory(listedPeriod, drill ?? {}, hasUncounted);
  const hasNoMerchants =
    uncounted.count === 0 &&
    merchants.data?.merchants.every(({spent}) => toCents(spent) <= 0) === true;
  const areMerchantsSettled = Boolean(merchants.data ?? merchantsFailure);

  const strip = (
    <div className='pb-2'>
      {choices ? (
        <TabStrip
          label='Period'
          value={period.key}
          onValueChange={(next) =>
            onChange([...choices.shown, ...choices.earlier].find(({key}) => key === next)!.search)
          }
          items={choices.shown.map(({key, label, spokenLabel}) => ({
            value: key,
            label,
            spokenLabel,
          }))}
          more={
            choices.earlier.length > 0
              ? {
                  label: 'Earlier',
                  title: 'Earlier years',
                  options: choices.earlier.map(({key, label}) => ({value: key, label})),
                }
              : undefined
          }
        />
      ) : (
        <TabsBone />
      )}
    </div>
  );
  const top = !hasNoMerchants && (
    <CategoryMerchants
      answer={merchants.data}
      failure={merchantsFailure}
      read={merchantsRead}
      round={round}
      search={search}
      count={remembered.categoryMerchants}
      hadMore={remembered.moreCategoryMerchants > 0}
    />
  );

  const lists = () => {
    const isReady = drill && !isTogether;
    if (!isReady && wide) return <LoadingCategoryTransactions from={period.start} today={today} />;
    if (!isReady || (!wide && !areMerchantsSettled))
      return (
        <LoadingTogether
          label='Loading merchants and transactions'
          counts={[remembered.categoryMerchants, TRANSACTION_BONES]}
          headings={[undefined, <TransactionsHeadingBone key='transactions' />]}
          ends={[remembered.moreCategoryMerchants > 0 && <MoreMerchantsBone key='merchants' />]}
        />
      );
    return (
      <>
        {!wide && top}
        <CategoryTransactions
          key={round}
          period={listedPeriod}
          category={category}
          filters={drill}
          hasUncounted={hasUncounted}
          uncounted={uncounted}
          months={months!}
          main={reporting.data}
          today={today}
        />
      </>
    );
  };

  const currency = reporting.data?.currency ?? 'EUR';
  const joined = joinedDuring(coverage.data?.accounts ?? [], accounts, period, today);
  const waiting = {period, calendar, currency, joined, names};
  const content = () => {
    if (isTogether) return <LoadingCategorySpending {...waiting} isRoomKnown={false} />;
    if (empty)
      return (
        <EmptyCategorySpending
          {...{period, calendar, currency}}
          words={wordsOf(empty, ({name, query}) => (
            <TextLink
              to='/trends/categories/$category'
              params={{category}}
              resetScroll={false}
              search={{accounts, compare: search.compare, ...periodSearch(query)}}
            >
              Show {name}
            </TextLink>
          ))}
        />
      );
    if (failed) return <FailedLoad title="Couldn't load this category" failure={failed} />;
    if (!figures || !drill) return <LoadingCategorySpending {...waiting} />;
    return (
      <CategorySpending
        key={round}
        {...{category, search, figures, calendar, period, names}}
        months={months}
        uncounted={uncounted.count ?? 0}
        drill={drill}
      />
    );
  };

  const hasSide = !empty && !failed;
  const isOpen = merchant !== undefined;
  return (
    <>
      <PageColumns
        main={
          <UnderTitleRow title={title}>
            {strip}
            <div className='flex flex-col gap-8'>
              <section aria-label='Spending' data-opener-part={PART} className='@container'>
                <SpendingNotes
                  part={PART}
                  allFocus={ACCOUNTS_BUTTON}
                  counted={isTogether || failed ? undefined : counted}
                  reachable={isTogether || failed ? [] : reachable}
                  chosen={accounts}
                  names={names}
                />
                {content()}
              </section>
              {hasSide && lists()}
            </div>
          </UnderTitleRow>
        }
        side={
          wide &&
          ((hasSide && top) || isOpen) && (
            <SidePlace list={hasSide && top} panel={{ref: setMerchantPlace, isOpen}} />
          )
        }
        sideLabel={hasSide && top ? 'Top merchants' : undefined}
      />
      <MerchantLayer
        id={merchant}
        panel={merchantPlace}
        openerOf={merchantRow}
        onClose={closeMerchant}
      />
    </>
  );
}
