import {useNavigate} from '@tanstack/react-router';
import {ArrowLeft, FileQuestion} from 'lucide-react';
import {useState} from 'react';

import {ButtonLink} from '@/components/core/button';
import {GroupTop} from '@/components/core/group-top';
import {IconLink} from '@/components/core/icon-button';
import {PageFrame, TitleRow} from '@/components/core/page-columns';
import {PageTitle} from '@/components/core/page-title';
import {StateBlock} from '@/components/core/state-block';
import {useWide} from '@/components/core/use-wide';
import {isBankTransactionCategoryFilterValue} from '@/features/banking/types/bank-transaction';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';
import {type Calendar, periodSearch} from '@/features/banking/utils/shown-period';
import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';

import type {CategorySearch, TrendsSearch} from '../types/trends-search';
import {categoryPeriod} from '../utils/category-periods';
import {AccountsButton} from './accounts-button';
import {CategoryReport} from './category-report';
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
  const navigate = useNavigate({from: '/trends/categories/$category'});
  const change = (next: Partial<CategorySearch>) =>
    void navigate({
      search: (previous) => ({...previous, merchant: undefined, ...next}),
      resetScroll: false,
    });
  const wide = useWide();
  const [titleRow, setTitleRow] = useState<HTMLElement | null>(null);
  const calendar = {today: useLocalDate(), startDay: useMonthStartDay()};
  const isCategory = isBankTransactionCategoryFilterValue(category);
  const trends = {to: '/trends', search: trendsOf(search, calendar)} as const;
  const title = (
    <>
      <IconLink variant='soft' label='Back to Trends' icon={<ArrowLeft />} {...trends} />
      <PageTitle>{isCategory ? categoryLabel(category) : 'Category not found'}</PageTitle>
      {isCategory && (
        <div className='-mr-1.5 ml-auto'>
          <AccountsButton chosen={search.accounts} onChoose={(accounts) => change({accounts})} />
        </div>
      )}
    </>
  );
  return (
    <PageFrame className='mb-6' phoneRow={!wide && title}>
      {wide && <TitleRow ref={setTitleRow}>{title}</TitleRow>}
      <GroupTop below={titleRow}>
        {isCategory ? (
          <TrendsGate title={null}>
            <CategoryReport {...{category, search, calendar}} onChange={change} />
          </TrendsGate>
        ) : (
          <StateBlock
            icon={<FileQuestion />}
            title='No category at this address'
            detail='Check the address, or choose a category in Trends.'
            action={<ButtonLink {...trends}>Open Trends</ButtonLink>}
          />
        )}
      </GroupTop>
    </PageFrame>
  );
}
