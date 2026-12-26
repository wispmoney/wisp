import type {ScopedSpendingPace} from '@wisp/contracts';
import {Ellipsis} from 'lucide-react';

import {FigureRoom} from '@/components/core/figure';
import {Mark} from '@/components/core/mark';
import {RowList} from '@/components/core/row-list';
import {ShareBar} from '@/components/core/share-bar';
import {SpendingCategoryMark, SpendingRow} from '@/features/banking/components/spending-row';
import {categoryLabel, categoryMark} from '@/features/banking/utils/bank-transaction-category-meta';
import {categoryLink} from '@/features/banking/utils/category-link';
import {type ShownPeriod, periodSearch} from '@/features/banking/utils/shown-period';
import {chosenAccounts} from '@/features/banking/utils/spending-days';
import {useOpenerLinks} from '@/hooks/use-opener';
import {longestOf} from '@/utils/figure-text';
import {centsMoney} from '@/utils/money';

import type {CountedDays, PeriodDays} from '../utils/counted-days';
import {categoryRowCount} from '../utils/section-counts';
import {CountedRange} from './counted-range';
import {HomeSection, SectionNote} from './home-section';
import {RememberedRoom} from './remembered-room';

const sum = (cents: (number | null)[]) =>
  cents.some((one) => one === null) ? null : cents.reduce<number>((all, one) => all + one!, 0);

function widestAmount(rows: PeriodDays['categories'], money: (cents: number) => string) {
  const ends = (pick: (...cents: number[]) => number) =>
    rows.reduce((all, {byDay}) => all + pick(0, ...byDay), 0);
  return longestOf([ends(Math.min), ends(Math.max)].map((cents) => ({text: money(cents)})));
}

export function ByCategory({
  pace,
  period,
  periodDays,
  counted,
  chosen,
  onReset,
  remembersAs,
  usualRoom,
}: {
  pace: ScopedSpendingPace;
  period: ShownPeriod;
  periodDays: PeriodDays;
  counted: CountedDays;
  chosen: string[] | undefined;
  onReset: () => void;
  remembersAs: 'categories' | 'chosenCategories';
  usualRoom: number;
}) {
  const linkFrom = useOpenerLinks('categories');
  const {categories, through, isPicked, share} = counted;
  const money = (cents: number) => centsMoney(cents, pace.baseCurrency ?? 'EUR');
  const amountOf = (cents: number | null) => (cents === null ? '—' : money(cents));
  const isQuiet = (cents: number | null) => !cents;
  const rows = categoryRowCount(categories.length);
  const shown = categories.slice(0, rows.shown);
  const rest = categories.slice(rows.shown);
  const widest = (rows: PeriodDays['categories']) => widestAmount(rows, money);
  const widestOf = Object.fromEntries(
    periodDays.categories.map((row) => [row.category, widest([row]).text]),
  );
  const restCents = sum(rest.map(({cents}) => cents));
  const accounts = chosenAccounts(pace, chosen);
  const trends = {
    to: '/trends',
    search: {
      ...periodSearch(period.query),
      accounts: chosen,
      day: isPicked ? through.date : undefined,
    },
  } as const;
  return (
    <HomeSection
      part='categories'
      note={
        <CountedRange
          period={period}
          through={through.date}
          onReset={isPicked ? onReset : undefined}
        />
      }
    >
      <RememberedRoom as={`${remembersAs}Room`} height={usualRoom}>
        {categories.length === 0 ? (
          <SectionNote>No spending in this period.</SectionNote>
        ) : (
          <>
            <div className='pt-1 pb-2'>
              <ShareBar
                filled={share}
                parts={categories.map(({category, cents}) => ({
                  key: category,
                  size: cents ?? 0,
                  tone: category === 'UNCATEGORIZED' ? undefined : categoryMark(category).tone,
                }))}
              />
            </div>
            <FigureRoom as='column' longest={widest(periodDays.categories)}>
              <RowList>
                {shown.map(({category, cents}) => {
                  const link = categoryLink(category, {
                    period,
                    from: pace.start,
                    to: through.date,
                    accounts,
                    isPart: isPicked,
                  });
                  return (
                    <SpendingRow
                      key={category}
                      link={link}
                      opener={category}
                      onClick={linkFrom(category, link).onClick}
                      mark={<SpendingCategoryMark category={category} />}
                      label={categoryLabel(category)}
                      amount={amountOf(cents)}
                      widestAmount={widestOf[category]}
                      quiet={isQuiet(cents)}
                    />
                  );
                })}
                {rest.length > 0 && (
                  <SpendingRow
                    link={trends}
                    opener='more'
                    onClick={linkFrom('more', trends).onClick}
                    mark={<Mark icon={<Ellipsis />} />}
                    label={`${rest.length} more`}
                    amount={amountOf(restCents)}
                    widestAmount={widest(periodDays.categories.slice(rows.shown)).text}
                    quiet={isQuiet(restCents)}
                  />
                )}
              </RowList>
            </FigureRoom>
          </>
        )}
      </RememberedRoom>
    </HomeSection>
  );
}
