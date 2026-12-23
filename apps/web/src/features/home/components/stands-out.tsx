import {Link} from '@tanstack/react-router';
import type {StandsOutItem, StandsOut as StandsOutResponse} from '@wisp/contracts';
import {
  ArrowUpRight,
  type LucideIcon,
  Receipt,
  Repeat,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {type ReactNode, useLayoutEffect, useRef} from 'react';

import {MoneyWords} from '@/components/core/figure';
import {NoteLine} from '@/components/shared/note-line';
import {PageSection, SectionRows} from '@/components/shared/page-section';
import {SECTION_ROW_LINK} from '@/components/shared/section-heading';
import {BankTransactionCategoryIcon} from '@/features/banking/components/bank-transaction-category-icon';
import {MerchantLogoTile} from '@/features/banking/components/merchant-logo-tile';
import {SeriesTile} from '@/features/banking/components/recurring-series-tile';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';

import {rememberSectionCounts} from '../utils/section-counts';
import {standsOutWords} from '../utils/stands-out';

const MARKS: Record<StandsOutItem['kind'], {icon: LucideIcon; tone: string}> = {
  CATEGORY_ABOVE: {icon: TrendingUp, tone: 'text-warning'},
  PRICE_RISE: {icon: ArrowUpRight, tone: 'text-warning'},
  NEW_SERIES: {icon: Repeat, tone: 'text-muted-foreground'},
  CATEGORY_BELOW: {icon: TrendingDown, tone: 'text-success'},
  ONE_OFF: {icon: Receipt, tone: 'text-muted-foreground'},
};

export function StandsOut({standsOut, now}: {standsOut: StandsOutResponse; now: number}) {
  const {items, baseCurrency} = standsOut;
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    rememberSectionCounts({
      standsOut: items.length,
      standsOutHeight: Math.round(list.current?.offsetHeight ?? 0),
    });
  }, [items]);
  if (items.length === 0) return null;
  return (
    <PageSection title='Stands out this month'>
      <SectionRows ref={list}>
        {items.map((item) => {
          const {title, detail} = standsOutWords(item, baseCurrency, now);
          return (
            <li key={keyOf(item)} className='-mx-bleed'>
              <ItemLink item={item}>
                <NoteLine
                  tile={<Tile item={item} />}
                  {...MARKS[item.kind]}
                  title={title}
                  detail={
                    <>
                      <MoneyWords size='body-small'>{detail}</MoneyWords>
                      <OneOffCategory item={item} />
                    </>
                  }
                  endsInName={item.kind === 'NEW_SERIES' || item.kind === 'ONE_OFF'}
                />
              </ItemLink>
            </li>
          );
        })}
      </SectionRows>
    </PageSection>
  );
}

function keyOf(item: StandsOutItem) {
  if ('category' in item) return `${item.kind}-${item.category}`;
  return item.kind === 'ONE_OFF' ? item.transaction.id : item.series.key;
}

function OneOffCategory({item}: {item: StandsOutItem}) {
  const category = item.kind === 'ONE_OFF' ? item.transaction.category : null;
  if (!category) return null;
  return (
    <>
      {' · '}
      <BankTransactionCategoryIcon category={category} inline />
      {categoryLabel(category)}
    </>
  );
}

function Tile({item}: {item: StandsOutItem}) {
  if ('series' in item) return <SeriesTile series={item.series} />;
  return (
    <MerchantLogoTile
      transaction={
        'transaction' in item
          ? item.transaction
          : {merchantLogoUrl: null, category: item.category, cashFlowTreatment: 'EXPENSE'}
      }
    />
  );
}

function ItemLink({item, children}: {item: StandsOutItem; children: ReactNode}) {
  if ('series' in item)
    return (
      <Link to='/upcoming' search={{series: item.series.key}} className={SECTION_ROW_LINK}>
        {children}
      </Link>
    );
  if ('transaction' in item)
    return (
      <Link
        to='/transactions'
        search={{transactionId: item.transaction.id}}
        className={SECTION_ROW_LINK}
      >
        {children}
      </Link>
    );
  return (
    <Link
      to='/trends/categories/$category'
      params={{category: item.category}}
      search={{period: 'month'}}
      className={SECTION_ROW_LINK}
    >
      {children}
    </Link>
  );
}
