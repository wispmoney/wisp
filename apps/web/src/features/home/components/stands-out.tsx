import type {StandsOutItem, StandsOut as StandsOutResponse} from '@wisp/contracts';
import {ArrowUpRight, Repeat, ShoppingCart, TrendingDown, TrendingUp} from 'lucide-react';

import {MoneyWords} from '@/components/core/figure';
import {RowLink} from '@/components/core/row';
import {RowList} from '@/components/core/row-list';
import {CategoryMark, PaymentMark, SeriesMark} from '@/features/banking/components/merchant-mark';
import {PriceChange} from '@/features/banking/components/price-change';
import {categoryLabel, categoryMark} from '@/features/banking/utils/bank-transaction-category-meta';
import {type PageLink, useOpenerLinks} from '@/hooks/use-opener';
import {DOT} from '@/utils/dotted';

import {useRememberedRoom} from '../hooks/use-remembered-room';
import {STANDS_OUT_ROWS} from '../utils/section-counts';
import {type StandsOutWords, standsOutWords} from '../utils/stands-out';
import {HomeSection} from './home-section';

const END = {
  CATEGORY_ABOVE: {icon: <TrendingUp />, iconTone: 'negative'},
  PRICE_RISE: {icon: <ArrowUpRight />, iconTone: 'negative'},
  NEW_SERIES: {icon: <Repeat />, iconTone: 'quiet'},
  CATEGORY_BELOW: {icon: <TrendingDown />, iconTone: 'positive'},
  ONE_OFF: {icon: <ShoppingCart />, iconTone: 'quiet'},
} as const;

export function StandsOut({standsOut, now}: {standsOut: StandsOutResponse; now: number}) {
  const {baseCurrency} = standsOut;
  const items = standsOut.items.slice(0, STANDS_OUT_ROWS);
  const linkFrom = useOpenerLinks('standsOut');
  const list = useRememberedRoom<HTMLUListElement>('standsOutRoom', items.length > 0);
  if (items.length === 0) return null;
  return (
    <HomeSection part='standsOut'>
      <RowList ref={list}>
        {items.map((item) => {
          const {title, detail} = standsOutWords(item, baseCurrency, now);
          return (
            <li key={keyOf(item)}>
              <RowLink
                {...linkFrom(keyOf(item), linkOf(item))}
                {...END[item.kind]}
                leading={<ItemMark item={item} />}
                title={<Title kind={item.kind} words={title} />}
                detail={
                  <>
                    <MoneyWords size='detail'>{detail}</MoneyWords>
                    <OneOffCategory item={item} />
                  </>
                }
              />
            </li>
          );
        })}
      </RowList>
    </HomeSection>
  );
}

function keyOf(item: StandsOutItem) {
  if ('category' in item) return `${item.kind}-${item.category}`;
  return item.kind === 'ONE_OFF' ? item.transaction.id : `${item.kind}-${item.series.key}`;
}

function linkOf(item: StandsOutItem): PageLink {
  if ('series' in item) return {to: '/upcoming', search: {series: item.series.key}};
  if ('transaction' in item)
    return {to: '/transactions', search: {transactionId: item.transaction.id}};
  return {
    to: '/trends/categories/$category',
    params: {category: item.category},
    search: {span: 'month'},
  };
}

function Title({kind, words}: {kind: StandsOutItem['kind']; words: StandsOutWords['title']}) {
  if (typeof words !== 'string') return <PriceChange {...words} />;
  if (kind === 'NEW_SERIES' || kind === 'ONE_OFF') return words;
  return <MoneyWords size='amount'>{words}</MoneyWords>;
}

function OneOffCategory({item}: {item: StandsOutItem}) {
  const category = item.kind === 'ONE_OFF' ? item.transaction.category : null;
  if (!category) return null;
  const {icon: Icon} = categoryMark(category);
  const [first, ...rest] = categoryLabel(category).split(' ');
  return (
    <>
      {DOT}
      <span className='whitespace-nowrap'>
        <Icon aria-hidden />
        {first}
      </span>
      {rest.map((word) => ` ${word}`)}
    </>
  );
}

function ItemMark({item}: {item: StandsOutItem}) {
  if ('series' in item) return <SeriesMark series={item.series} />;
  if ('transaction' in item) return <PaymentMark transaction={item.transaction} />;
  return (
    <CategoryMark
      size='row'
      transaction={{category: item.category, cashFlowTreatment: 'EXPENSE'}}
    />
  );
}
