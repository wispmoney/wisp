import {Link} from '@tanstack/react-router';
import {BANK_TRANSACTION_ERROR_COPY, type BankTransaction} from '@wisp/contracts';
import {ChevronRight, FileQuestion} from 'lucide-react';
import {type ReactNode, useEffect, useId, useState} from 'react';

import {Button} from '@/components/core/button';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import type {useCategoryCorrection} from '@/features/banking/api/use-category-correction';
import {useGetBankTransactionRecurring} from '@/features/banking/api/use-get-bank-transaction-recurring';
import {MerchantLogoTile} from '@/features/banking/components/merchant-logo-tile';
import {RECURRING_CADENCE_LABELS} from '@/features/banking/types/recurring-series';
import {
  formatBankTransactionDate,
  formatBankTransactionExchangeRate,
  formatBankTransactionType,
  formatOwnTransferEvidence,
  resolveBankTransactionDisplayTitle,
} from '@/features/banking/utils/formatters';
import {useGetMerchant} from '@/features/merchants/api/use-get-merchant';
import {useIsOnline} from '@/hooks/use-connection';
import {useLocalDate} from '@/hooks/use-local-date';
import {errorCode} from '@/utils/api';
import {cn} from '@/utils/cn';

import {
  type DetailsMessage,
  correctionAnnouncement,
  correctionFlash,
  detailsMessage,
  inTotalsLabel,
  isMovement,
  messageText,
} from '../../utils/details';
import {categoryOf, signedAmount} from '../../utils/lines';
import {CategoryMark} from '../transaction-row';
import type {Step} from './transaction-details';

const NAV_ROW =
  'row-surface flex w-full items-center gap-3 border-t border-rule py-3.5 text-left font-text';
const FIELD =
  'row-surface flex min-h-property w-full items-center justify-between gap-2 text-left font-text wide:pointer-fine:min-h-property-wide';
const FOLD =
  'row-surface flex min-h-fold w-full items-center justify-between gap-3 border-t border-rule text-left font-text text-fold text-ink-soft';
const IDENTITY = '@container flex flex-col items-center text-center';
const MARK_SPACE = 'flex w-full justify-center pt-2 pb-3';
const PROPERTIES = 'flex flex-col border-t border-rule py-2.5';
const FIELD_LABEL = 'shrink-0 text-property text-ink-quiet';
const FIELD_VALUE =
  'flex min-w-0 items-center gap-1.5 text-property-value text-action underline decoration-action/25 underline-offset-4';

function Field({
  label,
  value,
  onClick,
  busy = false,
  testId,
}: {
  label: string;
  value: ReactNode;
  onClick?: () => void;
  busy?: boolean;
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
    <button
      type='button'
      data-testid={testId}
      aria-disabled={busy || undefined}
      className={cn(FIELD, busy && 'cursor-default')}
      onClick={busy ? undefined : onClick}
    >
      <span className={FIELD_LABEL}>{label}</span>
      <span className={FIELD_VALUE}>{value}</span>
    </button>
  );
}

const IDENTITY_MARK = 'size-identity-mark wide:size-identity-mark-wide';

export function IdentityMark({transaction}: {transaction: BankTransaction}) {
  if (transaction.merchantLogoUrl)
    return <MerchantLogoTile transaction={transaction} className={cn(IDENTITY_MARK, 'border-0')} />;
  return <CategoryMark transaction={transaction} size='row' className={IDENTITY_MARK} />;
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

function PinnedMessage({
  message,
  retrying,
  onRetry,
}: {
  message: DetailsMessage;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div className='pointer-events-none absolute -inset-x-1.5 inset-y-0 z-10'>
      <div className='pointer-events-auto sticky top-0 grid items-center bg-paper px-1.5 text-center text-message text-ink-soft'>
        <span className={cn(MARK_SPACE, 'invisible col-start-1 row-start-1')}>
          <span className={IDENTITY_MARK} />
        </span>
        <div className='col-start-1 row-start-1 text-balance'>
          <p aria-hidden className='inline'>
            <span className={cn(message.failed && 'text-negative')}>{message.text}</span>
            {message.refreshFailure && ` ${message.refreshFailure}`}
          </p>
          {message.refreshFailure && (
            <Button variant='inline' busy={retrying} onClick={onRetry}>
              Try again
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export function DetailsStep({
  transaction,
  correction,
  hint,
  onStep,
  onOpenTransaction,
}: {
  transaction: BankTransaction;
  correction: ReturnType<typeof useCategoryCorrection>;
  hint: string | null;
  onStep: (step: Step) => void;
  onOpenTransaction: (id: string) => void;
}) {
  const [bankDetails, setBankDetails] = useState(false);
  const bankDetailsId = useId();
  const movement = isMovement(transaction);
  const exchange = transaction.financialEventType === 'CURRENCY_EXCHANGE';
  const title = resolveBankTransactionDisplayTitle(transaction);
  const account = useActiveBankAccounts().accountNameOf(transaction);
  const amount = signedAmount(Number(transaction.amount), transaction.currency);
  const announced = correctionAnnouncement(correction.undo);
  const flash = useFlash(correctionFlash(correction.undo));
  const message = detailsMessage({...correction, online: useIsOnline(), hint});
  return (
    <>
      <p role='status' className='sr-only'>
        {message ? messageText(message) : announced}
      </p>
      {message && (
        <PinnedMessage
          message={message}
          retrying={correction.refresh === 'retrying'}
          onRetry={() => void correction.retryRefresh()}
        />
      )}
      <div className={cn('flex flex-col', message && '**:scroll-mt-20')}>
        <div className={IDENTITY}>
          <div className={MARK_SPACE}>
            <span className={cn('flex', message && 'invisible')}>
              <IdentityMark transaction={transaction} />
            </span>
          </div>
          <h3 className='line-clamp-2 font-display text-identity wrap-anywhere text-ink'>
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
        <div className={PROPERTIES}>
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
              busy={correction.undo.kind === 'undoing'}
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
          className={FOLD}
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
      </div>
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
  const {accountNameOf} = useActiveBankAccounts();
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
        <span className='text-right wrap-anywhere'>
          {[
            accountNameOf(counterpart),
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
  const {accountNameOf} = useActiveBankAccounts();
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
    ['Account', accountNameOf(transaction)],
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
  const refusal = errorCode(error, ['transaction_not_found']);
  if (refusal)
    return (
      <StateMessage
        size='section'
        icon={FileQuestion}
        title={BANK_TRANSACTION_ERROR_COPY[refusal].title}
        description={BANK_TRANSACTION_ERROR_COPY[refusal].description}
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
  return <DetailsBones />;
}

function Bone({className}: {className: string}) {
  return (
    <span className={cn('block', className)}>
      <span className='inline-block h-[0.7em] w-full rounded-full bg-surface' />
    </span>
  );
}

function DetailsBones() {
  return (
    <div role='status' aria-label='Loading transaction' className='motion-safe:animate-breathe'>
      <div className={IDENTITY}>
        <span className={MARK_SPACE}>
          <span className={cn(IDENTITY_MARK, 'rounded-full bg-surface')} />
        </span>
        <Bone className='w-40 text-identity' />
        <Bone className='mt-0.5 w-32 text-identity-meta' />
        <Bone className={cn('my-5 w-36', FIGURE_SIZE.short)} />
      </div>
      <div className={PROPERTIES}>
        {['w-16', 'w-8', 'w-9', 'w-14'].map((label) => (
          <div key={label} className={FIELD}>
            <Bone className={cn('text-property', label)} />
            <Bone className='w-20 text-property-value' />
          </div>
        ))}
      </div>
      <div className={NAV_ROW}>
        <span>
          <Bone className='w-32 text-nav-title' />
          <Bone className='mt-0.5 w-40 text-detail' />
        </span>
      </div>
      <div className={FOLD}>
        <Bone className='w-20 text-fold' />
      </div>
    </div>
  );
}
