import {useNavigate} from '@tanstack/react-router';
import {ArrowLeft, FileQuestion} from 'lucide-react';

import {ButtonLink} from '@/components/core/button';
import {IconLink} from '@/components/core/icon-button';
import {PageFrame, TitleRow, UnderTitleRow} from '@/components/core/page-columns';
import {LongPageTitle} from '@/components/core/page-title';
import {StateBlock} from '@/components/core/state-block';
import {TitleLine} from '@/components/core/title-line';
import {useWide} from '@/components/core/use-wide';
import {useCalendar} from '@/features/banking/hooks/use-calendar';
import {isBankTransactionCategoryFilterValue} from '@/features/banking/types/bank-transaction';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';
import {type Calendar, periodSearch} from '@/features/banking/utils/shown-period';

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
  const change = (next: Partial<CategorySearch>, {replace = false} = {}) =>
    void navigate({
      replace,
      search: (previous) => ({...previous, ...next}),
      resetScroll: false,
    });
  const wide = useWide();
  const calendar = useCalendar();
  const isCategory = isBankTransactionCategoryFilterValue(category);
  const trends = {to: '/trends', search: trendsOf(search, calendar)} as const;
  const title = (
    <TitleLine
      lead={
        <IconLink
          variant='soft'
          label='Back to Trends'
          icon={<ArrowLeft />}
          {...trends}
          state={{leadsBack: true}}
        />
      }
      tools={
        isCategory && (
          <div className='-mr-1.5'>
            <AccountsButton chosen={search.accounts} onChoose={(accounts) => change({accounts})} />
          </div>
        )
      }
    >
      <LongPageTitle>
        {isCategory ? categoryLabel(category) : "Couldn't find this category"}
      </LongPageTitle>
    </TitleLine>
  );
  return (
    <PageFrame className='mb-6' phoneRow={!wide && title}>
      {isCategory ? (
        <TrendsGate title={wide && <TitleRow>{title}</TitleRow>}>
          <CategoryReport {...{title, category, search, calendar}} onChange={change} />
        </TrendsGate>
      ) : (
        <UnderTitleRow title={title}>
          <StateBlock
            icon={<FileQuestion />}
            title='No category at this address'
            detail='Choose a category in Trends.'
            action={<ButtonLink {...trends}>Open Trends</ButtonLink>}
          />
        </UnderTitleRow>
      )}
    </PageFrame>
  );
}
