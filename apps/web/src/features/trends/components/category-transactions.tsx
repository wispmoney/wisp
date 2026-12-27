import type {BankTransactionCategoryFilterValue} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';

import {Button, TextLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {BoneOver, WordBone} from '@/components/core/line-bone';
import {ListEnd} from '@/components/core/list-end';
import {RowList} from '@/components/core/row-list';
import {SectionHeading} from '@/components/core/section-heading';
import {useWide} from '@/components/core/use-wide';
import {ListSection} from '@/components/shared/list-section';
import {LoadingLabel} from '@/components/shared/loading';
import {useListedAmounts} from '@/features/banking/api/use-listed-amounts';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';
import type {TransactionsSearch} from '@/features/banking/utils/spending-days';
import {useKnownCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {DatedRoom} from '@/features/transactions/components/dated-room';
import {DatedRowBones, NextRowBones} from '@/features/transactions/components/dated-row-bones';
import {TransactionRow} from '@/features/transactions/components/transaction-row';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useOpenerLinks} from '@/hooks/use-opener';
import {wasToasted} from '@/utils/api';

import {useCategoryTransactions} from '../api/use-category-transactions';
import {BreakdownText} from './report-rows';
import {UncountedLink} from './uncounted-note';

const PART = 'transactions';
const BONES = 8;
const TITLE = 'Transactions';
const OPEN = 'Open in Transactions';

const isOtherYear = (from: string | undefined, today: string) =>
  from?.slice(0, 4) !== today.slice(0, 4);

export const TransactionsHeadingBone = () => (
  <SectionHeading
    title={<WordBone words={TITLE} />}
    action={
      <BoneOver>
        <Button variant='text' trailingIcon={<ChevronRight />}>
          {OPEN}
        </Button>
      </BoneOver>
    }
  />
);

export function LoadingCategoryTransactions({from, today}: {from: string; today: string}) {
  return (
    <div aria-busy>
      <LoadingLabel>Loading transactions</LoadingLabel>
      <div aria-hidden>
        <TransactionsHeadingBone />
        <DatedRowBones withoutCategory count={BONES} withYear={isOtherYear(from, today)} />
      </div>
    </div>
  );
}

export function CategoryTransactions({
  category,
  filters,
  hasUncounted,
  uncounted,
  baseCurrency,
  today,
}: {
  category: BankTransactionCategoryFilterValue;
  filters: TransactionsSearch;
  hasUncounted: boolean;
  uncounted: number;
  baseCurrency: string | null;
  today: string;
}) {
  const wide = useWide();
  const linkFrom = useOpenerLinks(PART);
  const pages = useCategoryTransactions(
    hasUncounted ? {...filters, baseAmount: 'PRESENT'} : filters,
  );
  const failure = useHeldFailure(pages);
  const transactions = [
    ...new Map(
      (pages.data?.pages ?? []).flatMap((page) => page.transactions).map((row) => [row.id, row]),
    ).values(),
  ];
  const {items, longest} = useListedAmounts(transactions, useKnownCurrency());
  const thisYear = today.slice(0, 4);
  const withYear = isOtherYear(filters.date?.from, today);

  const rows = () => {
    if (!pages.data && failure)
      return <FailedLoad showsCode title="Couldn't load transactions" failure={failure} />;
    if (!pages.data)
      return (
        <div aria-busy>
          <LoadingLabel>Loading transactions</LoadingLabel>
          <DatedRowBones withoutCategory onSecondLine={!wide} count={BONES} withYear={withYear} />
        </div>
      );
    if (transactions.length === 0)
      return (
        <BreakdownText>
          No {categoryLabel(category)} transactions {uncounted > 0 && 'counted '}in this period.
        </BreakdownText>
      );
    return (
      <>
        <DatedRoom withYear={withYear} longest={longest}>
          <RowList>
            {items.map(({transaction, ...drawn}) => (
              <TransactionRow
                key={transaction.id}
                withoutCategory
                transaction={transaction}
                {...drawn}
                dated={{withYear: !transaction.date?.startsWith(thisYear), onSecondLine: !wide}}
                link={linkFrom(transaction.id, {
                  to: '/transactions',
                  search: {...filters, transactionId: transaction.id},
                })}
              />
            ))}
          </RowList>
        </DatedRoom>
        <ListEnd
          pages={pages}
          loaded={transactions.length}
          noun='transactions'
          bones={
            <NextRowBones
              withoutCategory
              onSecondLine={!wide}
              after={transactions}
              byDay={false}
              withYear={withYear}
            />
          }
          failure={
            pages.isFetchNextPageError && !wasToasted(pages.error)
              ? "Couldn't load more transactions."
              : null
          }
        />
      </>
    );
  };
  return (
    <ListSection
      title={TITLE}
      part={PART}
      action={
        <TextLink {...linkFrom('all', {to: '/transactions', search: filters})}>
          {OPEN}
          <ChevronRight aria-hidden />
        </TextLink>
      }
    >
      {rows()}
      {!wide && (pages.data ?? failure) && (
        <UncountedLink
          endsList
          count={uncounted}
          currency={baseCurrency}
          search={filters}
          part={PART}
        />
      )}
    </ListSection>
  );
}
