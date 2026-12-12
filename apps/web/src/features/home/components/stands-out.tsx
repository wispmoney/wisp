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

import {PageSection, SectionRows} from '@/components/shared/page-section';
import {MerchantLogoTile} from '@/features/banking/components/merchant-logo-tile';
import {SeriesTile} from '@/features/banking/components/recurring-series-tile';
import {cn} from '@/utils/cn';

import {rememberSectionCounts} from '../utils/section-counts';
import {standsOutWords} from '../utils/stands-out';

// The rows' hover reaches past the text on both sides, which keeps the text on the headings' edges.
const ROW =
  'grid min-h-15 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-3 py-2 hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';

const MARKS: Record<StandsOutItem['kind'], {icon: LucideIcon; tone: string}> = {
  CATEGORY_ABOVE: {icon: TrendingUp, tone: 'text-warning'},
  PRICE_RISE: {icon: ArrowUpRight, tone: 'text-warning'},
  NEW_SERIES: {icon: Repeat, tone: 'text-muted-foreground'},
  CATEGORY_BELOW: {icon: TrendingDown, tone: 'text-success'},
  ONE_OFF: {icon: Receipt, tone: 'text-muted-foreground'},
};

/** What is unusual for the owner this month, in the API's order. */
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
          const {icon: Icon, tone} = MARKS[item.kind];
          return (
            <li key={keyOf(item)} className='-mx-3'>
              <ItemLink item={item}>
                <Tile item={item} />
                <span className='min-w-0 break-words'>
                  <span className={cn('text-body', endsInName(item) ? 'line-clamp-3' : 'block')}>
                    {title}
                  </span>
                  <span className='block text-body-small text-muted-foreground'>{detail}</span>
                </span>
                <Icon aria-hidden='true' className={cn('size-4', tone)} />
              </ItemLink>
            </li>
          );
        })}
      </SectionRows>
    </PageSection>
  );
}

/** A long name may be cut at the end of a title; the figure another title ends in may not. */
const endsInName = ({kind}: StandsOutItem) => kind === 'NEW_SERIES' || kind === 'ONE_OFF';

function keyOf(item: StandsOutItem) {
  if ('category' in item) return `${item.kind}-${item.category}`;
  return item.kind === 'ONE_OFF' ? item.transaction.id : item.series.key;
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
      <Link to='/recurring' search={{series: item.series.key}} className={ROW}>
        {children}
      </Link>
    );
  if ('transaction' in item)
    return (
      <Link to='/transactions' search={{transactionId: item.transaction.id}} className={ROW}>
        {children}
      </Link>
    );
  return (
    <Link
      to='/insights/categories/$category'
      params={{category: item.category}}
      search={{period: 'month'}}
      className={ROW}
    >
      {children}
    </Link>
  );
}
