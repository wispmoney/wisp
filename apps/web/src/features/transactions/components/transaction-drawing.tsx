import type {BankTransaction} from '@wisp/contracts';
import {StickyNote} from 'lucide-react';

import {Figure} from '@/components/core/figure';
import {WordsBone} from '@/components/core/line-bone';
import {PendingTitle} from '@/components/core/row';
import {
  isPendingBankTransaction,
  resolveBankTransactionDisplayTitle,
} from '@/features/banking/utils/formatters';
import {cn} from '@/utils/cn';
import {signedAmount} from '@/utils/format-currency';

import {type SecondAmount, categoryOf} from '../utils/lines';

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
}: {
  transaction: BankTransaction;
  account: string | null;
  isAccountAwaited: boolean;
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
  const detail = [dateInDetail, shownCategoryOf(transaction)].filter(Boolean).join(' · ');
  const tags = transaction.tags.map(({name}) => ` · ${name}`).join('');

  return {
    title: (
      <>
        {isPendingBankTransaction(transaction) ? <PendingTitle>{name}</PendingTitle> : name}
        {dateBefore && <span className='sr-only'>, {dateBefore}</span>}
        {notes.length > 0 && <span className='sr-only'>, {notes.join(', ')}</span>}
      </>
    ),
    detail: (
      <span data-testid='ledger-row-meta'>
        {transaction.note && (
          <StickyNote
            aria-hidden
            data-testid='ledger-row-note'
            className='mr-1 inline size-3 icon-stroke align-[-0.1em]'
          />
        )}
        {detail}
        {account && (
          <>
            {' · '}
            {isAccountAwaited ? <WordsBone>{account}</WordsBone> : account}
          </>
        )}
        {tags && <span aria-hidden>{tags}</span>}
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
