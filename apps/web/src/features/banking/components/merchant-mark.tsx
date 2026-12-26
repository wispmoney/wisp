import type {BankTransaction, RecurringSeries} from '@wisp/contracts';
import {ArrowLeftRight} from 'lucide-react';

import {Mark} from '@/components/core/mark';

import {categoryMark} from '../utils/bank-transaction-category-meta';
import {toBankTransactionCategory} from '../utils/formatters';
import {type LogoSize, logoSize} from '../utils/logo-size';
import {MerchantLogoTile} from './merchant-logo-tile';

type Marked = Pick<BankTransaction, 'merchantLogoUrl' | 'category' | 'cashFlowTreatment'>;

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

export function MerchantMark({transaction, size = 'row'}: {transaction: Marked; size?: LogoSize}) {
  if (transaction.merchantLogoUrl)
    return <MerchantLogoTile transaction={transaction} className={logoSize(size)} />;
  return <CategoryMark transaction={transaction} size={size} />;
}

export function SeriesMark({
  series: {merchantLogoUrl, category, direction},
  size,
}: {
  series: Pick<RecurringSeries, 'merchantLogoUrl' | 'category' | 'direction'>;
  size?: LogoSize;
}) {
  return (
    <MerchantMark
      transaction={{merchantLogoUrl, category, cashFlowTreatment: direction}}
      size={size}
    />
  );
}
