import type {StandsOutItem, StandsOut as StandsOutResponse} from '@wisp/contracts';
import {ArrowUpRight, Receipt, Repeat, TrendingDown, TrendingUp} from 'lucide-react';
import {useLayoutEffect, useRef, useState} from 'react';

import {MoneyWords} from '@/components/core/figure';
import {RowLink} from '@/components/core/row';
import {RowList} from '@/components/core/row-list';
import {CategoryMark, MerchantMark, SeriesMark} from '@/features/banking/components/merchant-mark';
import {categoryLabel, categoryMark} from '@/features/banking/utils/bank-transaction-category-meta';
import type {priceChangeWords} from '@/features/banking/utils/recurring-format';
import {cn} from '@/utils/cn';

import {type HomeLink, useHomeLinks} from '../use-home-opener';
import {rememberSectionCounts, roomOf} from '../utils/section-counts';
import {type StandsOutWords, standsOutWords} from '../utils/stands-out';
import {HomeSection} from './home-section';

const END = {
  CATEGORY_ABOVE: {icon: <TrendingUp />, iconTone: 'attention'},
  PRICE_RISE: {icon: <ArrowUpRight />, iconTone: 'attention'},
  NEW_SERIES: {icon: <Repeat />, iconTone: 'quiet'},
  CATEGORY_BELOW: {icon: <TrendingDown />, iconTone: 'positive'},
  ONE_OFF: {icon: <Receipt />, iconTone: 'quiet'},
} as const;

export function StandsOut({standsOut, now}: {standsOut: StandsOutResponse; now: number}) {
  const {items, baseCurrency} = standsOut;
  const linkFrom = useHomeLinks('standsOut');
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    rememberSectionCounts({standsOutRoom: roomOf(list.current)});
  }, [items]);
  if (items.length === 0) return null;
  return (
    <HomeSection part='standsOut'>
      <RowList ref={list} columns={2}>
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

function linkOf(item: StandsOutItem): HomeLink {
  if ('series' in item) return {to: '/upcoming', search: {series: item.series.key}};
  if ('transaction' in item)
    return {to: '/transactions', search: {transactionId: item.transaction.id}};
  return {
    to: '/trends/categories/$category',
    params: {category: item.category},
    search: {period: 'month'},
  };
}

function Title({kind, words}: {kind: StandsOutItem['kind']; words: StandsOutWords['title']}) {
  if (typeof words !== 'string') return <PriceChange {...words} />;
  if (kind === 'NEW_SERIES' || kind === 'ONE_OFF') return words;
  return <MoneyWords size='amount'>{words}</MoneyWords>;
}

function PriceChange({name, change}: ReturnType<typeof priceChangeWords>) {
  const changeLine = useRef<HTMLSpanElement>(null);
  const [isChangeWrapped, setIsChangeWrapped] = useState(false);
  useLayoutEffect(() => {
    const element = changeLine.current!;
    const measure = () => {
      const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
      setIsChangeWrapped(element.getBoundingClientRect().height > lineHeight * 1.5);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <span className='flex flex-wrap gap-x-1'>
      <span className={cn('min-w-0', isChangeWrapped ? 'line-clamp-1' : 'line-clamp-2')}>
        {name}
      </span>{' '}
      <span ref={changeLine}>
        <MoneyWords size='amount'>{change}</MoneyWords>
      </span>
    </span>
  );
}

function OneOffCategory({item}: {item: StandsOutItem}) {
  const category = item.kind === 'ONE_OFF' ? item.transaction.category : null;
  if (!category) return null;
  const {icon: Icon} = categoryMark(category);
  const [first, ...rest] = categoryLabel(category).split(' ');
  return (
    <>
      {' · '}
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
  if ('transaction' in item) return <MerchantMark transaction={item.transaction} />;
  return (
    <CategoryMark
      size='row'
      transaction={{category: item.category, cashFlowTreatment: 'EXPENSE'}}
    />
  );
}
