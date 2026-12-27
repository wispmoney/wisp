import type {BankTransaction} from '@wisp/contracts';
import type {ReactNode} from 'react';

import {Figure} from '@/components/core/figure';
import {WordsBone} from '@/components/core/line-bone';
import {cn} from '@/utils/cn';
import {signedAmount} from '@/utils/format-currency';

import {resolveBankTransactionDisplayTitle} from '../utils/formatters';
import {spokenSigns} from '../utils/spoken-signs';
import {type SecondAmount, categoryOf} from '../utils/transaction-lines';
import {RowSigns, SignedTitle} from './row-signs';

const leftOutLabel = (hiddenAccount: boolean) => (hiddenAccount ? 'Hidden account' : 'Left out');

export function shownCategoryOf(transaction: BankTransaction) {
  if (transaction.leftOutOfTotals || transaction.bankAccountHidden)
    return leftOutLabel(!transaction.leftOutOfTotals);
  return categoryOf(transaction).label;
}

export function drawTransaction({
  transaction,
  account,
  isAccountAwaited,
  second,
  dateBefore,
  dateInDetail,
  name = resolveBankTransactionDisplayTitle(transaction),
  withoutRecurring = false,
}: {
  transaction: BankTransaction;
  name?: string;
  account: string | null;
  isAccountAwaited: boolean;
  second: SecondAmount | undefined;
  dateBefore?: string | null;
  dateInDetail?: ReactNode;
  withoutRecurring?: boolean;
}) {
  const leftOut = transaction.leftOutOfTotals || transaction.bankAccountHidden;
  const amount = Number(transaction.amount);
  const shownAmount = signedAmount(amount, transaction.currency);
  const incoming = amount > 0 && transaction.cashFlowTreatment !== 'INTERNAL';
  const signed = withoutRecurring ? {...transaction, recurring: false} : transaction;
  const spoken = spokenSigns(signed);

  return {
    title: (
      <>
        <SignedTitle name={name} transaction={signed} />
        {dateBefore && <span className='sr-only'>, {dateBefore}</span>}
        {spoken && <span className='sr-only'>{spoken}</span>}
      </>
    ),
    detail: (
      <span data-testid='ledger-row-meta'>
        <RowSigns transaction={signed} tagsAs='count'>
          <span className='min-w-0 truncate'>
            {dateInDetail && <>{dateInDetail} · </>}
            {shownCategoryOf(transaction)}
          </span>
          {account && (
            <span className='flex h-lh min-w-0 gives-way flex-wrap overflow-hidden'>
              <span className='w-px' />
              <span className='max-w-max min-w-0 flex-1 basis-14 truncate whitespace-pre'>
                {' · '}
                {isAccountAwaited ? <WordsBone>{account}</WordsBone> : account}
              </span>
            </span>
          )}
        </RowSigns>
      </span>
    ),
    value: (
      <Figure
        size='amount'
        longest={{text: shownAmount}}
        data-testid='ledger-row-amount'
        className={cn(leftOut && 'text-ink-quiet line-through')}
      >
        {shownAmount}
      </Figure>
    ),
    secondValue: second && (
      <>
        {second.state === 'known' && <span className='sr-only'>{second.label} </span>}
        <Figure
          size='detail'
          longest={{text: second.text}}
          className={cn(leftOut && 'line-through', second.state === 'waiting' && 'invisible')}
        >
          {second.text}
        </Figure>
      </>
    ),
    incoming: incoming && !leftOut,
  };
}
