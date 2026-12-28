import {Link, type LinkProps} from '@tanstack/react-router';
import type {BankTransaction} from '@wisp/contracts';

import {Figure} from '@/components/core/figure';
import {CurrencyAmount} from '@/components/shared/currency-amount';
import {cn} from '@/utils/cn';
import {withSign} from '@/utils/format-currency';
import {formatMoney} from '@/utils/money';

import {BANK_TRANSACTION_UNCATEGORIZED_LABEL} from '../types/bank-transaction';
import {BANK_TRANSACTION_CATEGORY_META} from '../utils/bank-transaction-category-meta';
import {
  formatBankTransactionCompactDate,
  isPendingBankTransaction,
  isUncategorized,
  resolveBankTransactionDisplayTitle,
} from '../utils/formatters';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';
import {PaymentMark} from './merchant-mark';

const INSET = {
  padded: 'rounded-md px-3',
  bleed: '-mx-bleed rounded-md px-bleed',
  flush: 'px-4',
} as const;

export function TransactionListRow({
  transaction,
  link,
  current = false,
  inset = 'padded',
  inMainCurrency,
}: {
  transaction: BankTransaction;
  link: Pick<LinkProps, 'to' | 'search' | 'state' | 'resetScroll'>;
  current?: boolean;
  inset?: keyof typeof INSET;
  inMainCurrency?: string | null;
}) {
  const uncategorized = isUncategorized(transaction);
  const category =
    transaction.category && !uncategorized
      ? BANK_TRANSACTION_CATEGORY_META[transaction.category].label
      : BANK_TRANSACTION_UNCATEGORIZED_LABEL;
  const converted =
    inMainCurrency !== undefined &&
    formatMoney(Math.abs(Number(transaction.amountInBaseCurrency)), inMainCurrency);
  const lengthOnly = withSign(
    '+',
    formatMoney(Math.abs(Number(transaction.amount)), transaction.currency),
  );
  return (
    <Link
      {...link}
      className={cn(
        'grid min-h-15 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 py-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        INSET[inset],
        current ? 'wash-selection hover:wash-selection-hover' : 'hover:wash-hover',
      )}
    >
      <PaymentMark transaction={transaction} size='older' />
      <div className='@container flex min-w-0 flex-wrap items-center gap-x-3'>
        <div className='min-w-0 flex-[1_1_6rem]'>
          <p className='truncate text-body'>{resolveBankTransactionDisplayTitle(transaction)}</p>
          <p className='truncate text-body-small text-muted-foreground'>
            {formatBankTransactionCompactDate(transaction.date)}
            {isPendingBankTransaction(transaction) && ' · Pending'}
            {current && ' · This payment'}
            {inMainCurrency !== undefined && (
              <>
                {' · '}
                <BankTransactionCategoryIcon
                  category={transaction.category}
                  uncategorized={uncategorized}
                  inline
                />
                {uncategorized ? <span className='text-warning'>{category}</span> : category}
              </>
            )}
          </p>
        </div>
        <Figure size='body' longest={{text: converted || lengthOnly}} className='ml-auto numeric'>
          {converted || (
            <CurrencyAmount amount={Number(transaction.amount)} currency={transaction.currency} />
          )}
        </Figure>
      </div>
    </Link>
  );
}
