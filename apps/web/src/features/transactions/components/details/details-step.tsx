import type {BankTransaction} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {Button} from '@/components/core/button';
import {LoadErrorState} from '@/components/shared/state-message';
import {useGetMerchant} from '@/features/merchants/api/use-get-merchant';
import {MerchantLogoTile} from '@/features/banking/components/merchant-logo-tile';
import {
  formatBankTransactionCategory,
  formatBankTransactionDate,
  formatBankTransactionType,
  formatOwnTransferEvidence,
  isUncategorized,
  resolveBankTransactionAccountLabel,
  resolveBankTransactionDisplayTitle,
} from '@/features/banking/utils/formatters';
import type {useCategoryCorrection} from '@/features/banking/api/use-category-correction';
import {cn} from '@/utils/cn';

import {signedAmount} from '../../utils/lines';
import {CategoryMark} from '../transaction-row';
import type {Step} from './transaction-details';
import {inTotalsLabel, isMovement, undoMessage} from '../../utils/details';

const FIELD =
  'row-surface flex min-h-property w-full items-center justify-between gap-4 text-left font-text wide:min-h-property-wide';
const FIELD_LABEL = 'shrink-0 text-property text-ink-quiet';
const FIELD_VALUE =
  'flex min-w-0 items-center gap-1.5 text-property-value text-action underline decoration-action/25 underline-offset-4';

function Field({
  label,
  value,
  onClick,
  testId,
}: {
  label: string;
  value: ReactNode;
  onClick?: () => void;
  testId?: string;
}) {
  if (!onClick)
    return (
      <div data-testid={testId} className={cn(FIELD, 'cursor-default')}>
        <span className={FIELD_LABEL}>{label}</span>
        <span className='min-w-0 truncate text-property-value'>{value}</span>
      </div>
    );
  return (
    <button type='button' data-testid={testId} className={FIELD} onClick={onClick}>
      <span className={FIELD_LABEL}>{label}</span>
      <span className={FIELD_VALUE}>{value}</span>
    </button>
  );
}

export function IdentityMark({transaction}: {transaction: BankTransaction}) {
  const size = 'size-identity-mark wide:size-identity-mark-wide';
  if (transaction.merchantLogoUrl)
    return <MerchantLogoTile transaction={transaction} className={cn(size, 'border-0')} />;
  return <CategoryMark transaction={transaction} size='row' className={size} />;
}

function categoryValue(transaction: BankTransaction) {
  if (isUncategorized(transaction)) return 'Choose category';
  return formatBankTransactionCategory(transaction.category);
}

export function DetailsStep({
  transaction,
  correction,
  onStep,
}: {
  transaction: BankTransaction;
  correction: ReturnType<typeof useCategoryCorrection>;
  onStep: (step: Step) => void;
}) {
  const [bankDetails, setBankDetails] = useState(false);
  const movement = isMovement(transaction);
  const exchange = transaction.financialEventType === 'CURRENCY_EXCHANGE';
  const title = resolveBankTransactionDisplayTitle(transaction);
  const account = resolveBankTransactionAccountLabel(transaction);
  const notice = undoMessage(correction.undo);
  return (
    <>
      <p role='status' className='text-detail text-ink-soft empty:hidden'>
        {notice}
      </p>
      {correction.refresh === 'failed' && (
        <p className='flex flex-wrap items-center gap-x-3 text-detail text-ink-soft'>
          {"Saved. Couldn't refresh the rest of your transactions."}
          <Button variant='text' className='mx-0' onClick={() => void correction.retryRefresh()}>
            Try again
          </Button>
        </p>
      )}
      <div className='flex flex-col items-center pt-2 text-center'>
        <IdentityMark transaction={transaction} />
        <h3 className='mt-3 font-display text-identity wrap-anywhere text-ink'>{title}</h3>
        <p className='mt-1 text-detail text-ink-quiet'>
          {[formatBankTransactionDate(transaction.date), account].filter(Boolean).join(' · ')}
        </p>
        <p
          data-testid='transaction-amount'
          className={cn(
            'my-5 font-display text-figure tabular-nums wide:text-figure-wide',
            Number(transaction.amount) > 0 && !movement ? 'text-positive' : 'text-ink',
          )}
        >
          {signedAmount(Number(transaction.amount), transaction.currency)}
        </p>
      </div>
      <div className='flex flex-col border-t border-rule py-2.5'>
        {movement ? (
          <Field label='Type' value={exchange ? 'Currency exchange' : 'Own transfer'} />
        ) : (
          <Field
            label='Category'
            testId='transaction-category'
            value={
              <>
                <CategoryMark transaction={transaction} size='cell' />
                {categoryValue(transaction)}
              </>
            }
            onClick={() => onStep('category')}
          />
        )}
        <Field
          label='Tags'
          testId='transaction-tags'
          value={transaction.tags.map(({name}) => name).join(', ') || 'Add tag'}
          onClick={() => onStep('tags')}
        />
        <Field
          label='Note'
          testId='transaction-note'
          value={<span className='truncate'>{transaction.note || 'Add note'}</span>}
          onClick={() => onStep('note')}
        />
        <Field
          label='In totals'
          testId='transaction-in-totals'
          value={inTotalsLabel(transaction)}
          onClick={exchange || transaction.bankAccountHidden ? undefined : () => onStep('totals')}
        />
      </div>
      {!movement && transaction.merchantGroupId && (
        <MerchantHistoryRow
          merchantGroupId={transaction.merchantGroupId}
          onOpen={() => onStep('history')}
        />
      )}
      <button
        type='button'
        aria-expanded={bankDetails}
        onClick={() => setBankDetails(!bankDetails)}
        className='row-surface flex w-full items-center gap-1 border-t border-rule py-3.5 text-left font-text text-detail text-ink-quiet'
      >
        Bank details
        <ChevronRight
          aria-hidden
          className={cn('size-4 icon-stroke transition-transform', bankDetails && 'rotate-90')}
        />
      </button>
      {bankDetails && (
        <BankDetails transaction={transaction} onTransfer={() => onStep('transfer')} />
      )}
    </>
  );
}

function MerchantHistoryRow({
  merchantGroupId,
  onOpen,
}: {
  merchantGroupId: string;
  onOpen: () => void;
}) {
  const {merchant} = useGetMerchant(merchantGroupId);
  return (
    <button
      type='button'
      onClick={onOpen}
      className='row-surface flex w-full items-center gap-3 border-t border-rule py-3.5 text-left font-text'
    >
      <span className='min-w-0 flex-1'>
        <span className='block text-row text-ink'>Merchant history</span>
        <span className='mt-0.5 block text-detail text-ink-quiet'>
          {merchant
            ? `${merchant.count} ${merchant.count === 1 ? 'transaction' : 'transactions'} · All accounts`
            : 'All accounts'}
        </span>
      </span>
      <ChevronRight aria-hidden className='size-4.25 shrink-0 icon-stroke text-ink-quiet' />
    </button>
  );
}

function BankDetails({
  transaction,
  onTransfer,
}: {
  transaction: BankTransaction;
  onTransfer: () => void;
}) {
  const lines = [
    transaction.description || 'No description from your bank',
    [
      transaction.bankName,
      formatBankTransactionType(transaction.transactionType),
      transaction.bookingDate && `Booked ${formatBankTransactionDate(transaction.bookingDate)}`,
    ]
      .filter(Boolean)
      .join(' · '),
    transaction.counterpartyName && `Other party · ${transaction.counterpartyName}`,
    transaction.referenceNumber && `Reference · ${transaction.referenceNumber}`,
    transaction.ownTransfer && formatOwnTransferEvidence(transaction.ownTransfer.evidence),
  ].filter(Boolean);
  return (
    <div data-testid='bank-details' className='flex flex-col gap-2 pb-3 text-detail text-ink-soft'>
      {lines.map((line) => (
        <p key={line as string} className='wrap-anywhere'>
          {line}
        </p>
      ))}
      {transaction.financialEventType !== 'CURRENCY_EXCHANGE' && (
        <Button variant='text' className='mx-0 self-start' onClick={onTransfer}>
          {transaction.ownTransfer ? 'Unmark own transfer' : 'Mark as own transfer'}
        </Button>
      )}
    </div>
  );
}

export function DetailsUnavailable({
  failed,
  error,
  onRetry,
}: {
  failed: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  if (failed)
    return (
      <LoadErrorState
        size='section'
        title="Couldn't load this transaction"
        error={error}
        onRetry={onRetry}
      />
    );
  return (
    <div role='status' aria-label='Loading transaction' className='flex flex-col items-center gap-3 py-6'>
      <span className='size-identity-mark rounded-full bg-surface' />
      <span className='h-6 w-40 rounded-focus bg-surface' />
      <span className='h-10 w-32 rounded-focus bg-surface' />
    </div>
  );
}
