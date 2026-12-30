import {useQuery} from '@tanstack/react-query';
import {
  BANK_TRANSACTION_ERROR_COPY,
  type BankTransaction,
  type RecurringSeries,
  type RecurringSeriesDirection,
} from '@wisp/contracts';
import {CircleSlash2, Clock, EyeOff, FileQuestion} from 'lucide-react';
import {useEffect, useState} from 'react';

import {InlineAction} from '@/components/core/button';
import {FactsList} from '@/components/core/facts-list';
import {FailedLoad} from '@/components/core/failed-load';
import {Figure} from '@/components/core/figure';
import {Fold} from '@/components/core/fold';
import {IDENTITY_MARK, Identity, MarkRoom} from '@/components/core/identity';
import {PropertyGroup, PropertyRow} from '@/components/core/property-row';
import {Row, RowLink} from '@/components/core/row';
import {RowIcon} from '@/components/core/row-icon';
import {StateBlock} from '@/components/core/state-block';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import type {useCategoryCorrection} from '@/features/banking/api/use-category-correction';
import {useGetBankTransactionRecurring} from '@/features/banking/api/use-get-bank-transaction-recurring';
import {CategoryMark, PaymentMark} from '@/features/banking/components/merchant-mark';
import {NoteSign} from '@/features/banking/components/row-signs';
import {TagLabel} from '@/features/banking/components/tag-label';
import {RECURRING_CADENCE_LABELS} from '@/features/banking/types/recurring-series';
import {
  formatBankTransactionCategory,
  formatBankTransactionDate,
  formatBankTransactionExchangeRate,
  formatBankTransactionType,
  isPendingBankTransaction,
  resolveBankTransactionDisplayTitle,
} from '@/features/banking/utils/formatters';
import {recurringName} from '@/features/banking/utils/recurring-format';
import {PENDING_SIGN} from '@/features/banking/utils/spoken-signs';
import {merchantQueryOptions} from '@/features/merchants/api/use-get-merchant';
import {useIsOnline} from '@/hooks/use-connection';
import {type Failure, useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';
import {withoutIbans} from '@/utils/account-numbers';
import {errorCode} from '@/utils/api';
import {cn} from '@/utils/cn';
import {countLabel} from '@/utils/count-label';
import {DOT, dotted} from '@/utils/dotted';
import {signedAmount} from '@/utils/format-currency';
import {formatMoneyWithCode} from '@/utils/money';
import {opensNewTab} from '@/utils/opens-new-tab';

import {usePaymentsAround} from '../../hooks/use-payments-around';
import {
  type DetailsMessage,
  OPENS,
  RECURRING_ROOM,
  canSetCategory,
  categoryValue,
  correctionAnnouncement,
  correctionFlash,
  detailsMessage,
  inTotalsLabel,
  isMovement,
  messageText,
  movementLabel,
  saysMoreInTotals,
} from '../../utils/details';
import {DetailsBones} from './details-bones';
import {PaymentsAround} from './payments-around';
import type {Step} from './transaction-details';
import {HeldDetail, UnreadRow} from './unread-row';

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
    <div className='pointer-events-none absolute inset-0 z-10'>
      <div className='pointer-events-auto pinned-paper -top-(--under-lid) grid items-center text-center text-message text-ink-soft'>
        <MarkRoom className='invisible col-start-1 row-start-1'>
          <span className={IDENTITY_MARK} />
        </MarkRoom>
        <div className='col-start-1 row-start-1 text-balance'>
          <p aria-hidden className='inline'>
            <span className={cn(message.failed && 'text-negative')}>{message.text}</span>
            {message.refreshFailure && ` ${message.refreshFailure}`}
          </p>
          {message.refreshFailure && (
            <InlineAction busy={retrying} onClick={onRetry}>
              Try again
            </InlineAction>
          )}
        </div>
      </div>
    </div>
  );
}

function notCountedMark({bankAccountHidden, leftOutOfTotals}: BankTransaction) {
  if (bankAccountHidden) return <EyeOff aria-hidden className='size-4 shrink-0 icon-stroke' />;
  if (leftOutOfTotals) return <CircleSlash2 aria-hidden className='size-4 shrink-0 icon-stroke' />;
  return undefined;
}

export function DetailsStep({
  transaction,
  correction,
  hint,
  onStep,
  onOpenTransaction,
  seriesInView,
}: {
  transaction: BankTransaction;
  correction: ReturnType<typeof useCategoryCorrection>;
  hint: string | null;
  onStep: (step: Step) => void;
  onOpenTransaction: (id: string) => void;
  seriesInView: SeriesInView | undefined;
}) {
  const movement = isMovement(transaction);
  const around = usePaymentsAround(transaction, {enabled: !movement});
  const title = resolveBankTransactionDisplayTitle(transaction);
  const account = useActiveBankAccounts().accountNameOf(transaction);
  const amount = signedAmount(Number(transaction.amount), transaction.currency);
  const announced = correctionAnnouncement(correction.undo);
  const flash = useFlash(correctionFlash(correction.undo));
  const message = detailsMessage({...correction, online: useIsOnline(), hint});
  const canChoose =
    transaction.financialEventType !== 'CURRENCY_EXCHANGE' && !transaction.bankAccountHidden;
  const totals = {
    'data-testid': 'transaction-in-totals',
    'data-opens': 'totals',
    ...(canChoose && {onClick: () => onStep('totals')}),
  };
  const undoing = correction.undo.kind === 'undoing';
  return (
    <>
      <p role='status' className='sr-only'>
        {message && !undoing ? messageText(message) : announced}
      </p>
      {message && (
        <PinnedMessage
          message={message}
          retrying={correction.refresh === 'retrying'}
          onRetry={() => void correction.retryRefresh()}
        />
      )}
      <div className={cn('flex flex-col', message && '**:scroll-mt-20')}>
        <Identity
          mark={
            <span className={cn('flex', message && 'invisible')}>
              <PaymentMark transaction={transaction} size='identity' />
            </span>
          }
          title={title}
          caption={
            <>
              {dotted([formatBankTransactionDate(transaction.date), account])}
              {isPendingBankTransaction(transaction) && (
                <>
                  {DOT}
                  <span className='whitespace-nowrap'>
                    <Clock
                      aria-hidden
                      className='mr-1 inline size-sign icon-stroke align-[-0.15em]'
                    />
                    {PENDING_SIGN}
                  </span>
                </>
              )}
            </>
          }
          amount={
            <Figure
              size='figure'
              longest={{text: amount}}
              data-testid='transaction-amount'
              className={Number(transaction.amount) > 0 && !movement ? 'text-positive' : 'text-ink'}
            >
              {amount}
            </Figure>
          }
        />
        <PropertyGroup>
          {movement && (
            <>
              <PropertyRow
                label='Type'
                mark={<CategoryMark transaction={transaction} size='cell' />}
                value={movementLabel(transaction)}
                {...(!saysMoreInTotals(transaction) && totals)}
              />
              <OtherSide transaction={transaction} onOpen={onOpenTransaction} />
            </>
          )}
          {canSetCategory(transaction) && (
            <PropertyRow
              label={flash ?? 'Category'}
              data-testid='transaction-category'
              data-opens='category'
              {...(movement
                ? {value: formatBankTransactionCategory(transaction.category)}
                : {
                    mark: <CategoryMark transaction={transaction} size='cell' />,
                    value: categoryValue(transaction),
                  })}
              busy={correction.undo.kind === 'undoing'}
              onClick={() => onStep('category')}
            />
          )}
          <PropertyRow
            label='Tags'
            data-testid='transaction-tags'
            data-opens='tags'
            {...(transaction.tags.length > 0
              ? {
                  look: 'labels' as const,
                  value: transaction.tags.map((tag) => <TagLabel key={tag.id} tag={tag} />),
                }
              : {value: 'Add tag'})}
            onClick={() => onStep('tags')}
          />
          <PropertyRow
            label='Note'
            data-testid='transaction-note'
            data-opens='note'
            {...(transaction.note
              ? {
                  look: 'note' as const,
                  mark: <NoteSign />,
                  value: transaction.note,
                }
              : {value: 'Add note'})}
            onClick={() => onStep('note')}
          />
          {saysMoreInTotals(transaction) && (
            <PropertyRow
              label='In totals'
              mark={notCountedMark(transaction)}
              markSize='icon'
              value={inTotalsLabel(transaction)}
              {...totals}
            />
          )}
        </PropertyGroup>
        {!movement && <RecurringRow transaction={transaction} inView={seriesInView} />}
        {!movement && transaction.merchantGroupId && (
          <MerchantRow
            merchantGroupId={transaction.merchantGroupId}
            name={title}
            count={around.merchantCount}
            onOpen={() => onStep('merchant')}
          />
        )}
        <Fold
          name='bank details'
          leading={<RowIcon icon={OPENS.bankDetails} />}
          title='Bank details'
        >
          <BankDetails transaction={transaction} />
        </Fold>
        {!movement && (
          <PaymentsAround transaction={transaction} read={around} onOpen={onOpenTransaction} />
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
      <PropertyRow
        label='Other side'
        value={
          transaction.financialEventType === 'CURRENCY_EXCHANGE'
            ? 'Not matched'
            : 'Account not connected'
        }
      />
    );
  return (
    <PropertyRow
      label='Other side'
      data-testid='movement-counterpart'
      data-opens='other side'
      value={
        <>
          <bdi>{accountNameOf(counterpart)}</bdi>
          {DOT}
          {signedAmount(Number(counterpart.amount), counterpart.currency)}
        </>
      }
      onClick={() => onOpen(counterpart.id)}
    />
  );
}

export type SeriesInView = Pick<RecurringSeries, 'key' | 'direction'> & {onBack: () => void};

function RecurringRow({
  transaction,
  inView,
}: {
  transaction: BankTransaction;
  inView: SeriesInView | undefined;
}) {
  const asOf = useLocalDate();
  const reading = useGetBankTransactionRecurring(transaction, asOf);
  const failure = useHeldFailure(reading);
  const {data: series} = reading;
  const title = recurringName(transaction.direction);
  if (series)
    return (
      <RowLink
        look='ruled'
        to='/upcoming'
        search={{series: series.key}}
        onClick={(event) => {
          if (inView?.key !== series.key || opensNewTab(event)) return;
          event.preventDefault();
          inView.onBack();
        }}
        data-testid='recurring-series'
        leading={<RowIcon icon={OPENS.recurring} />}
        title={title}
        detail={
          <HeldDetail room={RECURRING_ROOM.room}>
            {dotted([
              RECURRING_CADENCE_LABELS[series.cadence],
              series.status === 'ENDED'
                ? 'Ended'
                : `Next expected ${formatBankTransactionDate(series.nextExpectedDate)}`,
            ])}
          </HeldDetail>
        }
      />
    );
  if (series === null || !transaction.recurring) return null;
  return (
    <UnreadRow
      {...RECURRING_ROOM}
      icon={OPENS.recurring}
      title={title}
      loading={`Loading ${title.toLowerCase()}`}
      failure={failure}
      failed={`Couldn't load this ${title.toLowerCase()}`}
    />
  );
}

function MerchantRow({
  merchantGroupId,
  name,
  count,
  onOpen,
}: {
  merchantGroupId: string;
  name: string;
  count: number | null;
  onOpen: () => void;
}) {
  const read = useQuery(merchantQueryOptions(merchantGroupId));
  const failure = useHeldFailure(read);
  const {data: merchant} = read;
  const room = dotted([name, '100\u00a0transactions']);
  if (failure || !merchant)
    return (
      <UnreadRow
        icon={OPENS.merchant}
        title='Merchant'
        words={room}
        loading='Loading merchant'
        failure={failure}
        failed="Couldn't load this merchant"
      />
    );
  return (
    <Row
      look='ruled'
      data-opens='merchant'
      leading={<RowIcon icon={OPENS.merchant} />}
      title='Merchant'
      detail={
        <HeldDetail room={[room]}>
          <bdi>{withoutIbans(merchant.name)}</bdi>
          {DOT}
          <span className='whitespace-nowrap'>
            {countLabel(count ?? merchant.count, 'transaction')}
          </span>
        </HeldDetail>
      }
      onClick={onOpen}
    />
  );
}

function BankDetails({transaction}: {transaction: BankTransaction}) {
  const {accountNameOf} = useActiveBankAccounts();
  const exchangeRate = formatBankTransactionExchangeRate(transaction);
  const money = (amount: string | null, currency: string | null) =>
    amount && currency ? formatMoneyWithCode(amount, currency) : null;
  const withScheme = (value: string | null, scheme: string | null) =>
    value && dotted([value, scheme]);
  const facts: [string, string | null][] = [
    ['Original description', withoutIbans(transaction.description || 'Not provided by your bank')],
    [
      'Transaction date',
      transaction.transactionDate && formatBankTransactionDate(transaction.transactionDate),
    ],
    ['Booking date', transaction.bookingDate && formatBankTransactionDate(transaction.bookingDate)],
    ['Value date', transaction.valueDate && formatBankTransactionDate(transaction.valueDate)],
    ['Other party', withoutIbans(transaction.counterpartyName ?? '')],
    ['Transaction type', formatBankTransactionType(transaction.transactionType)],
    ['Account', accountNameOf(transaction)],
    ['Bank', dotted([transaction.bankName, transaction.bankCountry])],
    ['Merchant category code', transaction.merchantCategoryCode],
    ['Provider classification', withoutIbans(transaction.providerTransactionDescription ?? '')],
    [
      'Balance after transaction',
      money(transaction.balanceAfterAmount, transaction.balanceAfterCurrency),
    ],
    ['Original amount', money(transaction.instructedAmount, transaction.instructedCurrency)],
    ['Exchange rate', withScheme(exchangeRate, transaction.exchangeRateType)],
    [
      'Payment reference',
      withScheme(
        transaction.referenceNumber && withoutIbans(transaction.referenceNumber),
        transaction.referenceNumberScheme,
      ),
    ],
  ];
  return (
    <FactsList
      data-testid='bank-details'
      facts={facts.filter((fact): fact is [string, string] => Boolean(fact[1]))}
    />
  );
}

export function DetailsUnavailable({
  failure,
  recurring,
}: {
  failure: Failure | undefined;
  recurring: RecurringSeriesDirection | undefined;
}) {
  const refusal = errorCode(failure?.error, ['transaction_not_found']);
  if (refusal)
    return (
      <StateBlock
        icon={<FileQuestion />}
        title={BANK_TRANSACTION_ERROR_COPY[refusal].title}
        titleAs='h3'
        detail={BANK_TRANSACTION_ERROR_COPY[refusal].description}
      />
    );
  if (failure)
    return (
      <FailedLoad
        size='page'
        titleAs='h3'
        title="Couldn't load this transaction"
        failure={failure}
      />
    );
  return <DetailsBones recurring={recurring} />;
}
