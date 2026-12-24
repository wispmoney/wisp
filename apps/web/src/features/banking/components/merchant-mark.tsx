import type {BankTransaction, RecurringSeries} from '@wisp/contracts';
import {ArrowLeftRight} from 'lucide-react';

import {Mark} from '@/components/core/mark';
import {cn} from '@/utils/cn';

import {categoryMark} from '../utils/bank-transaction-category-meta';
import {toBankTransactionCategory} from '../utils/formatters';
import {MerchantLogoTile} from './merchant-logo-tile';

type Marked = Pick<BankTransaction, 'merchantLogoUrl' | 'category' | 'cashFlowTreatment'>;

const LOGO_SIZE = {
  row: 'size-mark',
  preview: 'size-preview-mark',
} as const;

export function CategoryMark({
  transaction,
  size,
  testId,
  className,
}: {
  transaction: Pick<Marked, 'category' | 'cashFlowTreatment'>;
  size: 'row' | 'cell' | 'preview';
  testId?: string;
  className?: string;
}) {
  const {icon: Icon, tone} =
    transaction.cashFlowTreatment === 'INTERNAL'
      ? {icon: ArrowLeftRight, tone: undefined}
      : categoryMark(toBankTransactionCategory(transaction.category));
  return (
    <Mark icon={<Icon />} tone={tone} size={size} data-testid={testId} className={className} />
  );
}

export function MerchantMark({
  transaction,
  size = 'row',
}: {
  transaction: Marked;
  size?: keyof typeof LOGO_SIZE;
}) {
  if (transaction.merchantLogoUrl)
    return (
      <MerchantLogoTile transaction={transaction} className={cn(LOGO_SIZE[size], 'border-0')} />
    );
  return <CategoryMark transaction={transaction} size={size} testId='ledger-row-mark' />;
}

export function SeriesMark({
  series: {merchantLogoUrl, category, direction},
}: {
  series: Pick<RecurringSeries, 'merchantLogoUrl' | 'category' | 'direction'>;
}) {
  return <MerchantMark transaction={{merchantLogoUrl, category, cashFlowTreatment: direction}} />;
}
