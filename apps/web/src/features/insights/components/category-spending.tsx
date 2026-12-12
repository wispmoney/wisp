import {Link, useNavigate, useRouter} from '@tanstack/react-router';
import {
  type PeriodSpending,
  type PeriodSpendingCategory,
  type SpendingComparison,
  isBankTransactionCategory,
} from '@wisp/contracts';
import {type ReactNode, useEffect, useState} from 'react';

import {PageSection} from '@/components/shared/page-section';
import {MerchantLogoTile} from '@/features/banking/components/merchant-logo-tile';
import {Bone, LoadingLabel, TextBone} from '@/features/dashboard/components/loading';
import {categoryLabel, signed, wholeCents} from '@/features/dashboard/utils/format';
import {toCents} from '@/features/dashboard/utils/money';
import {cn} from '@/utils/cn';

import type {InsightsSubPageSearch} from '../types/insights-search';
import {OTHER_SLICE, categorySlices, shareLabel, sharedSpending} from '../utils/category-slices';
import {categoryRows, rememberCategoryRows} from '../utils/remembered-rows';
import {biggestChange, categoryChange} from '../utils/spending-changes';
import {SpendingChange} from './spending-change';
import {SpendingDonut} from './spending-donut';

const TITLE = 'By category';

const ROW = 'grid min-h-14 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-2';

export function CategorySpending({
  spending,
  comparison,
  search,
}: {
  spending: PeriodSpending;
  comparison: SpendingComparison;
  /** The shown period and comparison, which a category's page opens with. */
  search: InsightsSubPageSearch;
}) {
  const [active, setActive] = useState<string | null>(null);
  const navigate = useNavigate();
  const router = useRouter();
  const {categories, baseCurrency} = spending;
  useEffect(() => {
    if (categories.length > 0) rememberCategoryRows(categories.length);
  }, [categories.length]);
  if (categories.length === 0)
    return (
      <PageSection title={TITLE}>
        <p className='pt-3 text-body-small text-muted-foreground'>No spending in this period.</p>
      </PageSection>
    );

  const slices = categorySlices(categories);
  const total = sharedSpending(categories);
  const sliceOf = (key: string) => (slices.some((slice) => slice.key === key) ? key : OTHER_SLICE);
  const link = (category: string) =>
    ({to: '/insights/categories/$category', params: {category}, search}) as const;
  return (
    <PageSection title={TITLE}>
      <ShareLayout
        donut={
          slices.length > 0 && (
            <SpendingDonut
              slices={slices}
              currency={baseCurrency}
              active={active && sliceOf(active)}
              onActive={setActive}
              biggest={biggestChange(spending, comparison)}
              hrefOf={(category) => router.buildLocation(link(category)).href}
              onOpen={(category) => void navigate(link(category))}
            />
          )
        }
      >
        {categories.map((category) => (
          <li key={category.category}>
            <Link
              {...link(category.category)}
              onPointerEnter={(event) => {
                if (event.pointerType === 'mouse') setActive(category.category);
              }}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(category.category)}
              onBlur={() => setActive(null)}
              className={cn(
                ROW,
                '-mx-2 w-auto rounded-md px-2 hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                active === category.category && 'wash-hover',
              )}
            >
              <CategoryRow
                category={category}
                share={toCents(category.spending) / total}
                currency={baseCurrency}
                change={<RowChange {...{category, spending, comparison}} />}
              />
            </Link>
          </li>
        ))}
      </ShareLayout>
    </PageSection>
  );
}

/** The donut beside the rows where there is room for both, and over them where there is not. */
function ShareLayout({
  donut,
  busy,
  children,
}: {
  donut: ReactNode;
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <div aria-busy={busy} className='@container'>
      {busy && <LoadingLabel>Loading spending by category</LoadingLabel>}
      <div className='grid grid-cols-1 items-start gap-6 pt-4 @2xl:grid-cols-[13rem_minmax(0,1fr)] @2xl:gap-8'>
        <div className='mx-auto w-full max-w-52'>{donut}</div>
        <ul className='grid grid-cols-1 @4xl:grid-cols-2 @4xl:gap-x-6 [&>li]:border-border/60 [&>li+li]:border-t @4xl:[&>li:nth-child(2)]:border-t-0'>
          {children}
        </ul>
      </div>
    </div>
  );
}

function CategoryRow({
  category: {category, spending},
  share,
  currency,
  change,
}: {
  category: PeriodSpendingCategory;
  share: number;
  currency: string | null;
  change: ReactNode;
}) {
  const cents = toCents(spending);
  return (
    <>
      <MerchantLogoTile
        transaction={{
          merchantLogoUrl: null,
          category: isBankTransactionCategory(category) ? category : null,
          cashFlowTreatment: 'EXPENSE',
        }}
      />
      <span className='min-w-0'>
        <span className='block truncate text-body'>{categoryLabel(category)}</span>
        {cents > 0 && (
          <span className='block numeric text-body-small text-muted-foreground'>
            {shareLabel(share)}
          </span>
        )}
      </span>
      <span className='text-right numeric'>
        <span className='block text-body'>
          {cents < 0 ? signed(cents, currency) : wholeCents(cents, currency)}
        </span>
        {change}
      </span>
    </>
  );
}

function RowChange({
  category,
  spending,
  comparison,
}: {
  category: PeriodSpendingCategory;
  spending: PeriodSpending;
  comparison: SpendingComparison;
}) {
  const change = categoryChange(category, spending, comparison);
  if (!change) return null;
  return (
    <span className='block text-body-small text-muted-foreground'>
      {change.isNew ? (
        'New'
      ) : (
        <SpendingChange cents={change.cents} currency={spending.baseCurrency} />
      )}
    </span>
  );
}

/** As many rows as this device last showed, so what follows them is where it will be. */
export function CategorySpendingLoading() {
  const [rows] = useState(categoryRows);
  return (
    <PageSection title={TITLE}>
      <ShareLayout
        busy
        donut={
          <svg
            aria-hidden='true'
            viewBox='0 0 100 100'
            className='aspect-square w-full animate-pulse motion-reduce:animate-none'
          >
            <circle
              cx='50'
              cy='50'
              r='42'
              fill='none'
              stroke='var(--color-muted)'
              strokeWidth='11'
            />
          </svg>
        }
      >
        {Array.from({length: rows}, (_, index) => (
          <li key={index} aria-hidden='true' className={ROW}>
            <Bone className='size-9 rounded-full' />
            <span className='min-w-0'>
              <span className='block text-body'>
                <TextBone className={index % 3 === 1 ? 'w-[11em]' : 'w-[8em]'} />
              </span>
              <span className='block text-body-small'>
                <TextBone className='w-[2.5em]' />
              </span>
            </span>
            <span className='text-body'>
              <TextBone className='w-[4em]' />
            </span>
          </li>
        ))}
      </ShareLayout>
    </PageSection>
  );
}
