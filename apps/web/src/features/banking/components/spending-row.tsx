import type {LinkProps} from '@tanstack/react-router';
import {type BankTransactionCategoryFilterValue, isBankTransactionCategory} from '@wisp/contracts';
import type {MouseEvent, ReactNode} from 'react';

import {Figure} from '@/components/core/figure';
import {RowLink} from '@/components/core/row';
import {WidestLabel} from '@/components/core/widest-label';
import {cn} from '@/utils/cn';

import {CategoryMark} from './merchant-mark';

export const SpendingCategoryMark = ({
  category,
}: {
  category: BankTransactionCategoryFilterValue;
}) => (
  <CategoryMark
    size='row'
    transaction={{
      category: isBankTransactionCategory(category) ? category : null,
      cashFlowTreatment: 'EXPENSE',
    }}
  />
);

type SpendingRowProps = {
  link: Pick<LinkProps, 'to' | 'params' | 'search'>;
  opener: string;
  onClick: (event: MouseEvent) => void;
  mark?: ReactNode;
  label: ReactNode;
  detail?: ReactNode;
  keepsDetail?: boolean;
  amount: string;
  widestAmount?: string;
  quiet?: boolean;
  secondValue?: ReactNode;
  wholeSecondValue?: ReactNode;
  selected?: boolean;
};

export function SpendingRow({
  link,
  opener,
  onClick,
  mark,
  label,
  detail,
  keepsDetail,
  amount,
  widestAmount,
  quiet = false,
  secondValue,
  wholeSecondValue,
  selected,
}: SpendingRowProps) {
  return (
    <li className='@container/rows min-h-row'>
      <RowLink
        look='list'
        {...link}
        data-report-opener={opener}
        onClick={onClick}
        selected={selected}
        leading={mark}
        title={<bdi className='block truncate clip-room'>{label}</bdi>}
        detail={detail}
        keepsDetail={keepsDetail}
        value={
          <WidestLabel labels={widestAmount === undefined ? [] : [widestAmount]}>
            <Figure
              size='amount'
              longest={{text: widestAmount ?? amount}}
              className={cn(quiet && 'text-ink-quiet')}
            >
              {amount}
            </Figure>
          </WidestLabel>
        }
        secondValue={secondValue}
        wholeSecondValue={wholeSecondValue}
      />
    </li>
  );
}
