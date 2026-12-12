import {Link, type LinkProps} from '@tanstack/react-router';
import type {BankTransaction} from '@wisp/contracts';

import {CurrencyAmount} from '@/components/shared/currency-amount';
import {formatMoney} from '@/features/dashboard/utils/money';
import {cn} from '@/utils/cn';

import {BANK_TRANSACTION_UNCATEGORIZED_LABEL} from '../types/bank-transaction';
import {BANK_TRANSACTION_CATEGORY_META} from '../utils/bank-transaction-category-meta';
import {
  formatBankTransactionCompactDate,
  isPendingBankTransaction,
  isUncategorized,
  resolveBankTransactionDisplayTitle,
} from '../utils/formatters';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';
import {MerchantLogoTile} from './merchant-logo-tile';

export function TransactionListRow({
  transaction,
  link,
  current = false,
  flush = false,
  inMainCurrency,
}: {
  transaction: BankTransaction;
  link: Pick<LinkProps, 'to' | 'search' | 'state' | 'resetScroll'>;
  /** The transaction whose details the list was opened from. */
  current?: boolean;
  /** In a card whose rows meet its edges: square hover corners and the card's 16px inset. */
  flush?: boolean;
  /** For a list about totals: the amount in this main currency, unsigned, and the category after the date. */
  inMainCurrency?: string | null;
}) {
  const uncategorized = isUncategorized(transaction);
  const category =
    transaction.category && !uncategorized
      ? BANK_TRANSACTION_CATEGORY_META[transaction.category].label
      : BANK_TRANSACTION_UNCATEGORIZED_LABEL;
  return (
    <Link
      {...link}
      className={cn(
        'grid min-h-15 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 py-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        flush ? 'px-4' : 'rounded-md px-3',
        current ? 'wash-selection hover:wash-selection-hover' : 'hover:wash-hover',
      )}
    >
      <MerchantLogoTile transaction={transaction} />
      {/* With large text an amount that leaves the name no room goes below it. */}
      <div className='flex min-w-0 flex-wrap items-center gap-x-3'>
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
                  className='mr-1 size-3.5 align-[-0.125em]'
                />
                {uncategorized ? <span className='text-warning'>{category}</span> : category}
              </>
            )}
          </p>
        </div>
        <span className='ml-auto text-body'>
          {inMainCurrency === undefined ? (
            <CurrencyAmount amount={Number(transaction.amount)} currency={transaction.currency} />
          ) : (
            <span className='numeric whitespace-nowrap'>
              {formatMoney(Math.abs(Number(transaction.amountInBaseCurrency)), inMainCurrency)}
            </span>
          )}
        </span>
      </div>
    </Link>
  );
}
