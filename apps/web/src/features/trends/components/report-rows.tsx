import type {NavigateOptions} from '@tanstack/react-router';
import type {MouseEvent, ReactNode} from 'react';

import {FigureRoom} from '@/components/core/figure';
import {LoadedListEnd} from '@/components/core/list-end';
import {RowList} from '@/components/core/row-list';
import {SpendingRow} from '@/features/banking/components/spending-row';
import type {GrownRows} from '@/hooks/use-grown-list';
import {useOpenerLinks} from '@/hooks/use-opener';
import {longestOf} from '@/utils/figure-text';
import {opensNewTab} from '@/utils/opens-new-tab';

export const PART = 'breakdown';

export type ReportRow = {
  key: string;
  label: ReactNode;
  mark?: ReactNode;
  share?: string;
  detail?: string;
  amount: string;
  secondValue?: ReactNode;
  wholeSecondValue?: ReactNode;
  link: Pick<NavigateOptions, 'to' | 'params' | 'search'>;
  isOpen?: boolean;
  onOpen?: () => void;
};

type ReportRowsProps<Item> = {
  items: Item[];
  rowOf: (item: Item) => ReportRow;
  grown?: GrownRows;
};

export function BreakdownText({children}: {children: ReactNode}) {
  return (
    <p className='py-3 font-text text-detail text-balance text-ink-quiet tabular-nums'>
      {children}
    </p>
  );
}

export function ReportRows<Item>({items, rowOf, grown}: ReportRowsProps<Item>) {
  const linkFrom = useOpenerLinks(PART);
  const rows = items.slice(0, grown?.count).map(rowOf);
  const longest = longestOf(rows.map(({amount}) => ({text: amount})));
  const press = (event: MouseEvent, {key, link, onOpen}: ReportRow) => {
    if (!onOpen) return linkFrom(key, link).onClick(event);
    if (opensNewTab(event)) return;
    event.preventDefault();
    onOpen();
  };
  return (
    <>
      <FigureRoom as='column' longest={longest}>
        <RowList>
          {rows.map((row) => (
            <SpendingRow
              key={row.key}
              link={row.link}
              opener={row.key}
              onClick={(event) => press(event, row)}
              selected={row.isOpen}
              mark={row.mark}
              label={row.label}
              detail={row.share ?? row.detail}
              keepsDetail={row.share !== undefined}
              amount={row.amount}
              secondValue={row.secondValue}
              wholeSecondValue={row.wholeSecondValue}
            />
          ))}
        </RowList>
      </FigureRoom>
      {grown && <LoadedListEnd shown={grown.count} total={items.length} onMore={grown.showMore} />}
    </>
  );
}
