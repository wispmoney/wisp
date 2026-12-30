import {deepEqual} from '@tanstack/react-router';
import {FileQuestion} from 'lucide-react';
import {useState} from 'react';
import {createPortal} from 'react-dom';

import {ButtonLink} from '@/components/core/button';
import {PageFrame, TitleRow, UnderTitleRow} from '@/components/core/page-columns';
import {LongPageTitle} from '@/components/core/page-title';
import {StateBlock} from '@/components/core/state-block';
import {TitleLine} from '@/components/core/title-line';
import {useWide} from '@/components/core/use-wide';
import {BackLink} from '@/components/shared/back-link';
import {PartPlace} from '@/components/shared/part-place';
import {AccountsInForce} from '@/features/banking/components/accounts-in-force';
import {useCalendar} from '@/features/banking/hooks/use-calendar';
import {isBankTransactionCategoryFilterValue} from '@/features/banking/types/bank-transaction';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';
import {type Calendar, periodSearch} from '@/features/banking/utils/shown-period';
import {useChangePage} from '@/hooks/use-change-page';
import {movingPart} from '@/utils/moving-part';

import {type CategorySearch, type TrendsSearch, trendsSearchSchema} from '../types/trends-search';
import {ACCOUNTS_BUTTON} from '../utils/accounts-opener';
import {categoryPeriod} from '../utils/category-periods';
import {AccountsButton} from './accounts-button';
import {CategoryReport} from './category-report';
import {PART} from './report-frame';
import {TrendsGate} from './trends-gate';

function trendsOf(
  {accounts, compare, ...search}: CategorySearch,
  calendar: Calendar,
): TrendsSearch {
  const {key, opened} = categoryPeriod(search, calendar);
  const isOtherPeriod = opened && key !== 'month';
  return {...(isOtherPeriod && periodSearch(opened.query)), accounts, compare};
}

export function CategoryPage({category, search}: {category: string; search: CategorySearch}) {
  const changePage = useChangePage<'/trends/categories/$category'>();
  const change = (next: Partial<CategorySearch>, {replace = false} = {}) =>
    void changePage({
      replace,
      search: (previous) => ({...previous, ...next}),
      resetScroll: false,
    });
  const wide = useWide();
  const [accountsButton] = useState(movingPart);
  const calendar = useCalendar();
  const isCategory = isBankTransactionCategoryFilterValue(category);
  const trends = {to: '/trends', search: trendsOf(search, calendar)} as const;
  const isTrendsAsAsked = (before: unknown) => {
    const was = trendsOf(trendsSearchSchema.parse(before), calendar);
    const namesPeriod = categoryPeriod(search, calendar).opened !== undefined;
    const {accounts, compare} = was;
    return deepEqual(namesPeriod ? was : {accounts, compare}, trends.search);
  };
  const title = (
    <TitleLine
      lead={<BackLink label='Back to Trends' leadsTo={isTrendsAsAsked} {...trends} />}
      tools={
        isCategory && (
          <div data-opener-part={ACCOUNTS_BUTTON.part} className='-mr-1.5'>
            <PartPlace part={accountsButton} />
          </div>
        )
      }
    >
      {isCategory && <LongPageTitle>{categoryLabel(category)}</LongPageTitle>}
    </TitleLine>
  );
  return (
    <AccountsInForce part={PART} chosen={search.accounts} allFocus={ACCOUNTS_BUTTON}>
      <PageFrame className='mb-6' phoneRow={!wide && title}>
        {isCategory ? (
          <TrendsGate title={wide && <TitleRow>{title}</TitleRow>}>
            <CategoryReport {...{title, category, search, calendar}} onChange={change} />
          </TrendsGate>
        ) : (
          <UnderTitleRow title={title}>
            <StateBlock
              icon={<FileQuestion />}
              title="Couldn't find this category"
              titleAs='h1'
              detail='Choose a category in Trends.'
              action={<ButtonLink {...trends}>Open Trends</ButtonLink>}
            />
          </UnderTitleRow>
        )}
      </PageFrame>
      {isCategory && createPortal(<AccountsButton />, accountsButton.element)}
    </AccountsInForce>
  );
}
