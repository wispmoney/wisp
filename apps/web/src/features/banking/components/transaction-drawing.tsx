import type {BankTransaction} from '@wisp/contracts';
import {StickyNote} from 'lucide-react';
import {Fragment} from 'react';

import {Figure} from '@/components/core/figure';
import {WordsBone} from '@/components/core/line-bone';
import {PendingTitle} from '@/components/core/row';
import {cn} from '@/utils/cn';
import {signedAmount} from '@/utils/format-currency';

import {isPendingBankTransaction, resolveBankTransactionDisplayTitle} from '../utils/formatters';
import {type SecondAmount, categoryOf} from '../utils/transaction-lines';

const leftOutLabel = (hiddenAccount: boolean) => (hiddenAccount ? 'Hidden account' : 'Left out');

export function shownCategoryOf(transaction: BankTransaction, withoutCategory = false) {
  if (transaction.leftOutOfTotals || transaction.bankAccountHidden)
    return leftOutLabel(!transaction.leftOutOfTotals);
  return withoutCategory ? null : categoryOf(transaction).label;
}

export function drawTransaction({
  transaction,
  account,
  isAccountAwaited,
  withoutCategory,
  second,
  dateBefore,
  dateInDetail,
}: {
  transaction: BankTransaction;
  account: string | null;
  isAccountAwaited: boolean;
  withoutCategory?: boolean;
  second: SecondAmount | undefined;
  dateBefore?: string | null;
  dateInDetail?: string;
}) {
  const name = resolveBankTransactionDisplayTitle(transaction);
  const leftOut = transaction.leftOutOfTotals || transaction.bankAccountHidden;
  const amount = Number(transaction.amount);
  const shownAmount = signedAmount(amount, transaction.currency);
  const incoming = amount > 0 && transaction.cashFlowTreatment !== 'INTERNAL';
  const notes = [
    transaction.note ? 'with a note' : null,
    transaction.tags.length > 0
      ? `tagged ${transaction.tags.map(({name}) => name).join(', ')}`
      : null,
  ].filter(Boolean);
  const labels = [dateInDetail, shownCategoryOf(transaction, withoutCategory)].filter(Boolean);
  const detail = [
    ...labels,
    account && (isAccountAwaited ? <WordsBone key='account'>{account}</WordsBone> : account),
    transaction.tags.length > 0 && (
      <span key='tags' aria-hidden>
        {transaction.tags.map(({name}) => name).join(' · ')}
      </span>
    ),
  ].filter(Boolean);

  return {
    title: (
      <>
        {isPendingBankTransaction(transaction) ? <PendingTitle>{name}</PendingTitle> : name}
        {dateBefore && <span className='sr-only'>, {dateBefore}</span>}
        {notes.length > 0 && <span className='sr-only'>, {notes.join(', ')}</span>}
      </>
    ),
    detail: (detail.length > 0 || transaction.note) && (
      <span data-testid='ledger-row-meta'>
        {transaction.note && (
          <StickyNote
            aria-hidden
            data-testid='ledger-row-note'
            className='mr-1 inline size-3 icon-stroke align-[-0.1em]'
          />
        )}
        {detail.map((part, index) => (
          <Fragment key={index}>
            {index > 0 && ' · '}
            {part}
          </Fragment>
        ))}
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
