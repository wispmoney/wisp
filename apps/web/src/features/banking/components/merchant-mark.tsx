import type {BankTransaction, MerchantGroupListItem, RecurringSeries} from '@wisp/contracts';
import {ArrowLeftRight} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {LogoMark, Mark, type MarkSize} from '@/components/core/mark';
import {realText} from '@/utils/account-numbers';
import {writeStorage} from '@/utils/storage';

import {categoryMark} from '../utils/bank-transaction-category-meta';
import {toBankTransactionCategory} from '../utils/formatters';
import {markLetter} from '../utils/mark-letter';

type Payment = Pick<BankTransaction, 'merchantLogoUrl' | 'category' | 'cashFlowTreatment'>;
type Merchant = Pick<MerchantGroupListItem, 'name' | 'logoUrl' | 'mainCategory'>;

const TEST_ID = 'merchant-logo-tile';

writeStorage('local', 'merchant-logo-style', null);

function drawingOf({category, cashFlowTreatment}: Omit<Payment, 'merchantLogoUrl'>) {
  const {icon: Icon, tone} =
    cashFlowTreatment === 'INTERNAL'
      ? {icon: ArrowLeftRight, tone: undefined}
      : categoryMark(toBankTransactionCategory(category));
  return {icon: <Icon />, tone};
}

export function CategoryMark({
  transaction,
  size,
}: {
  transaction: Omit<Payment, 'merchantLogoUrl'>;
  size: MarkSize;
}) {
  return <Mark {...drawingOf(transaction)} size={size} />;
}

function LogoOr({
  logoUrl,
  size,
  children,
}: {
  logoUrl: string | null;
  size: MarkSize;
  children: ReactNode;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!logoUrl || logoUrl === failed) return children;
  return (
    <LogoMark
      data-testid={TEST_ID}
      src={`${import.meta.env.VITE_API_URL}${logoUrl}`}
      size={size}
      onError={() => setFailed(logoUrl)}
    />
  );
}

export function PaymentMark({transaction, size = 'row'}: {transaction: Payment; size?: MarkSize}) {
  return (
    <LogoOr logoUrl={transaction.merchantLogoUrl} size={size}>
      <Mark data-testid={TEST_ID} solid {...drawingOf(transaction)} size={size} />
    </LogoOr>
  );
}

export function SeriesMark({
  series: {merchantLogoUrl, category, direction},
  size,
}: {
  series: Pick<RecurringSeries, 'merchantLogoUrl' | 'category' | 'direction'>;
  size?: MarkSize;
}) {
  return (
    <PaymentMark
      transaction={{merchantLogoUrl, category, cashFlowTreatment: direction}}
      size={size}
    />
  );
}

export function MerchantMark({merchant, size = 'row'}: {merchant: Merchant; size?: MarkSize}) {
  const {logoUrl, mainCategory} = merchant;
  const {icon: Icon, tone} = categoryMark(toBankTransactionCategory(mainCategory));
  const letter = markLetter(realText(merchant.name));
  return (
    <LogoOr logoUrl={logoUrl} size={size}>
      <Mark
        data-testid={TEST_ID}
        solid
        tone={tone}
        size={size}
        {...(letter ? {letter} : {icon: <Icon />})}
      />
    </LogoOr>
  );
}
