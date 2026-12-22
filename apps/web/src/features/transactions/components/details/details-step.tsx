import {Link} from '@tanstack/react-router';
import type {BankTransaction} from '@wisp/contracts';
import {ChevronRight, FileQuestion} from 'lucide-react';
import {type ReactNode, useEffect, useId, useState} from 'react';

import {Button} from '@/components/core/button';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import type {useCategoryCorrection} from '@/features/banking/api/use-category-correction';
import {useGetBankTransactionRecurring} from '@/features/banking/api/use-get-bank-transaction-recurring';
import {MerchantLogoTile} from '@/features/banking/components/merchant-logo-tile';
import {RECURRING_CADENCE_LABELS} from '@/features/banking/types/recurring-series';
import {
  formatBankTransactionDate,
  formatBankTransactionExchangeRate,
  formatBankTransactionType,
  formatOwnTransferEvidence,
  resolveBankTransactionAccountLabel,
  resolveBankTransactionDisplayTitle,
} from '@/features/banking/utils/formatters';
import {useGetMerchant} from '@/features/merchants/api/use-get-merchant';
import {useIsOnline} from '@/hooks/use-connection';
import {useLocalDate} from '@/hooks/use-local-date';
import {HttpError} from '@/utils/api';
import {cn} from '@/utils/cn';

import {
  canUndo,
  correctionAnnouncement,
  correctionFlash,
  inTotalsLabel,
  isMovement,
  undoMessage,
} from '../../utils/details';
import {categoryOf, signedAmount} from '../../utils/lines';
import {CategoryMark} from '../transaction-row';
import {OfflineNote} from './offline-note';
import type {Step} from './transaction-details';

const NAV_ROW =
  'row-surface flex w-full items-center gap-3 border-t border-rule py-3.5 text-left font-text';
const FIELD =
  'row-surface flex min-h-property w-full items-center justify-between gap-4 text-left font-text wide:pointer-fine:min-h-property-wide';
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

const FIGURE_SIZE = {
  short: 'text-figure wide:text-figure-wide',
  long: 'text-figure-wide',
  longest: 'text-figure-small',
} as const;

function figureLength(amount: string): keyof typeof FIGURE_SIZE {
  if (amount.length > 15) return 'longest';
  return amount.length > 11 ? 'long' : 'short';
}

const FLASH_MS = 2400;

function useFlash(text: string | null) {
  const [shown, setShown] = useState<string | null>(null);
  const [seen, setSeen] = useState<string | null>(null);
  if (text !== seen) {
    setSeen(text);
    setShown(text);
  }
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setShown(null), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [shown]);
  return shown;
}

function categoryValue(transaction: BankTransaction) {
  const {label, kind} = categoryOf(transaction);
  return kind === 'uncategorized' ? 'Choose category' : label;
}

export function DetailsStep({
  transaction,
  correction,
  onStep,
  onOpenTransaction,
}: {
  transaction: BankTransaction;
  correction: ReturnType<typeof useCategoryCorrection>;
  onStep: (step: Step) => void;
  onOpenTransaction: (id: string) => void;
}) {
  const [bankDetails, setBankDetails] = useState(false);
  const bankDetailsId = useId();
  const movement = isMovement(transaction);
  const exchange = transaction.financialEventType === 'CURRENCY_EXCHANGE';
  const title = resolveBankTransactionDisplayTitle(transaction);
  const account = resolveBankTransactionAccountLabel(transaction);
  const amount = signedAmount(Number(transaction.amount), transaction.currency);
  const notice = undoMessage(correction.undo);
  const announced = correctionAnnouncement(correction.undo);
  const flash = useFlash(correctionFlash(correction.undo));
  const online = useIsOnline();
  return (
    <>
      <p role='status' className='sr-only'>
        {announced ?? notice}
      </p>
      {notice && (
        <p aria-hidden className='text-detail text-ink-soft'>
          {notice}
        </p>
      )}
      {(correction.refresh === 'failed' || correction.refresh === 'retrying') && (
        <p role='alert' className='flex flex-wrap items-center gap-x-3 text-detail text-ink-soft'>
          {"Saved. Couldn't refresh the rest of your transactions."}
          <Button
            variant='text'
            className='mx-0'
            busy={correction.refresh === 'retrying'}
            onClick={() => void correction.retryRefresh()}
          >
            Try again
          </Button>
        </p>
      )}
      {!online && canUndo(correction.undo) && (
        <OfflineNote>{"You're offline. Connect to the internet to undo this change."}</OfflineNote>
      )}
      <div className='@container flex flex-col items-center pt-2 text-center'>
        <IdentityMark transaction={transaction} />
        <h3 className='mt-3 line-clamp-2 font-display text-identity wrap-anywhere text-ink'>
          {title}
        </h3>
        <p className='mt-0.5 text-identity-meta wrap-anywhere text-ink-quiet'>
          {[formatBankTransactionDate(transaction.date), account].filter(Boolean).join(' · ')}
        </p>
        <p
          data-testid='transaction-amount'
          className={cn(
            'my-5 font-display whitespace-nowrap tabular-nums',
            FIGURE_SIZE[figureLength(amount)],
            Number(transaction.amount) > 0 && !movement ? 'text-positive' : 'text-ink',
          )}
        >
          {amount}
        </p>
      </div>
      <div className='flex flex-col border-t border-rule py-2.5'>
        {movement ? (
          <>
            <Field label='Type' value={exchange ? 'Currency exchange' : 'Own transfer'} />
            <OtherSide transaction={transaction} onOpen={onOpenTransaction} />
          </>
        ) : (
          <Field
            label={flash ?? 'Category'}
            testId='transaction-category'
            value={
              <>
                <CategoryMark transaction={transaction} size='cell' />
                {categoryValue(transaction)}
              </>
            }
            onClick={correction.undo.kind === 'undoing' ? undefined : () => onStep('category')}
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
      {!movement && <RecurringRow transaction={transaction} />}
      {!movement && transaction.merchantGroupId && (
        <MerchantHistoryRow
          merchantGroupId={transaction.merchantGroupId}
          onOpen={() => onStep('history')}
        />
      )}
      <button
        type='button'
        aria-expanded={bankDetails}
        aria-controls={bankDetailsId}
        onClick={() => setBankDetails(!bankDetails)}
        className='row-surface flex min-h-fold w-full items-center justify-between gap-3 border-t border-rule text-left font-text text-fold text-ink-soft'
      >
        Bank details
        <ChevronRight
          aria-hidden
          className={cn(
            'size-4 icon-stroke text-ink-quiet transition-transform duration-change ease-settle motion-reduce:transition-none',
            bankDetails && 'rotate-90',
          )}
        />
      </button>
      {bankDetails && (
        <BankDetails
          id={bankDetailsId}
          transaction={transaction}
          onTransfer={() => onStep('transfer')}
        />
      )}
    </>
  );
}

function OtherSide({
  transaction,
  onOpen,
}: {
  transaction: BankTransaction;
  onOpen: (id: string) => void;
}) {
  const counterpart =
    transaction.financialEventType === 'CURRENCY_EXCHANGE'
      ? transaction.currencyExchangeCounterpart
      : transaction.ownTransfer?.counterpart;
  if (!counterpart)
    return (
      <Field
        label='Other side'
        value={
          transaction.financialEventType === 'CURRENCY_EXCHANGE'
            ? 'Not matched'
            : 'Account not connected'
        }
      />
    );
  return (
    <Field
      label='Other side'
      testId='movement-counterpart'
      value={
        <span className='truncate'>
          {[
            counterpart.bankName,
            signedAmount(Number(counterpart.amount), counterpart.currency),
          ].join(' · ')}
        </span>
      }
      onClick={() => onOpen(counterpart.id)}
    />
  );
}

function RecurringRow({transaction}: {transaction: BankTransaction}) {
  const asOf = useLocalDate();
  const {data: series} = useGetBankTransactionRecurring(transaction.id, asOf);
  if (!series) return null;
  return (
    <Link
      to='/upcoming'
      search={{series: series.key}}
      data-testid='recurring-series'
      className={NAV_ROW}
    >
      <span className='min-w-0 flex-1'>
        <span className='block text-nav-title text-ink'>Recurring payment</span>
        <span className='mt-0.5 block text-detail text-ink-quiet'>
          {RECURRING_CADENCE_LABELS[series.cadence]} ·{' '}
          {series.status === 'ENDED'
            ? 'Ended'
            : `Next expected ${formatBankTransactionDate(series.nextExpectedDate)}`}
        </span>
      </span>
      <ChevronRight aria-hidden className='size-4.25 shrink-0 icon-stroke text-ink-quiet' />
    </Link>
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
    <button type='button' onClick={onOpen} className={NAV_ROW}>
      <span className='min-w-0 flex-1'>
        <span className='block text-nav-title text-ink'>Merchant history</span>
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
  id,
  transaction,
  onTransfer,
}: {
  id: string;
  transaction: BankTransaction;
  onTransfer: () => void;
}) {
  const exchangeRate = formatBankTransactionExchangeRate(transaction);
  const money = (amount: string | null, currency: string | null) =>
    amount && currency ? `${Number(amount).toFixed(2)} ${currency}` : null;
  const withScheme = (value: string | null, scheme: string | null) =>
    value && (scheme ? `${value} · ${scheme}` : value);
  const facts: [string, string | null][] = [
    ['Original description', transaction.description || 'Not provided by your bank'],
    [
      'Transaction date',
      transaction.transactionDate && formatBankTransactionDate(transaction.transactionDate),
    ],
    ['Booking date', transaction.bookingDate && formatBankTransactionDate(transaction.bookingDate)],
    ['Value date', transaction.valueDate && formatBankTransactionDate(transaction.valueDate)],
    ['Other party', transaction.counterpartyName],
    ['Transaction type', formatBankTransactionType(transaction.transactionType)],
    ['Account', resolveBankTransactionAccountLabel(transaction)],
    ['Bank', [transaction.bankName, transaction.bankCountry].filter(Boolean).join(' · ')],
    ['Merchant category code', transaction.merchantCategoryCode],
    ['Provider classification', transaction.providerTransactionDescription],
    [
      'Balance after transaction',
      money(transaction.balanceAfterAmount, transaction.balanceAfterCurrency),
    ],
    ['Instructed amount', money(transaction.instructedAmount, transaction.instructedCurrency)],
    ['Exchange rate', withScheme(exchangeRate, transaction.exchangeRateType)],
    [
      'Payment reference',
      withScheme(transaction.referenceNumber, transaction.referenceNumberScheme),
    ],
  ];
  return (
    <div id={id} data-testid='bank-details' className='flex flex-col gap-3 pb-3'>
      <dl className='grid grid-cols-1 gap-y-3'>
        {facts
          .filter((fact): fact is [string, string] => Boolean(fact[1]))
          .map(([label, value]) => (
            <div key={label} className='min-w-0'>
              <dt className='text-detail text-ink-quiet'>{label}</dt>
              <dd className='mt-0.5 text-property-value font-normal wrap-anywhere text-ink'>
                {value}
              </dd>
            </div>
          ))}
      </dl>
      {transaction.ownTransfer && (
        <p className='text-detail text-ink-soft'>
          {formatOwnTransferEvidence(transaction.ownTransfer.evidence)}
        </p>
      )}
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
  if (error instanceof HttpError && error.status === 404)
    return (
      <StateMessage
        size='section'
        icon={FileQuestion}
        title='Transaction not found'
        description='It may have been removed, or the link is out of date.'
      />
    );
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
    <div
      role='status'
      aria-label='Loading transaction'
      className='flex flex-col items-center gap-3 py-6'
    >
      <span className='size-identity-mark rounded-full bg-surface' />
      <span className='h-6 w-40 rounded-focus bg-surface' />
      <span className='h-10 w-32 rounded-focus bg-surface' />
    </div>
  );
}
