import type {BankTransaction, RecurringSeries} from '@wisp/contracts';
import {ArrowLeftRight} from 'lucide-react';

import {Mark} from '@/components/core/mark';
import {cn} from '@/utils/cn';

import {categoryMark} from '../utils/bank-transaction-category-meta';
import {toBankTransactionCategory} from '../utils/formatters';
import {LogoImage, MerchantLogoTile} from './merchant-logo-tile';

type Marked = Pick<BankTransaction, 'merchantLogoUrl' | 'category' | 'cashFlowTreatment'>;

const LOGO_SIZE = {
  row: 'size-mark',
  cell: 'size-cell-mark',
  preview: 'size-preview-mark',
} as const;

export function CategoryMark({
  transaction,
  size,
  className,
}: {
  transaction: Pick<Marked, 'category' | 'cashFlowTreatment'>;
  size: 'row' | 'cell' | 'preview';
  className?: string;
}) {
  const {icon: Icon, tone} =
    transaction.cashFlowTreatment === 'INTERNAL'
      ? {icon: ArrowLeftRight, tone: undefined}
      : categoryMark(toBankTransactionCategory(transaction.category));
  return <Mark icon={<Icon />} tone={tone} size={size} className={className} />;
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
  return <CategoryMark transaction={transaction} size={size} />;
}

export const LogoMark = ({src, size = 'row'}: {src: string; size?: keyof typeof LOGO_SIZE}) => (
  <LogoImage src={src} className={cn(LOGO_SIZE[size], 'border-0')} />
);

export function SeriesMark({
  series: {merchantLogoUrl, category, direction},
  size,
}: {
  series: Pick<RecurringSeries, 'merchantLogoUrl' | 'category' | 'direction'>;
  size?: keyof typeof LOGO_SIZE;
}) {
  return (
    <MerchantMark
      transaction={{merchantLogoUrl, category, cashFlowTreatment: direction}}
      size={size}
    />
  );
}
