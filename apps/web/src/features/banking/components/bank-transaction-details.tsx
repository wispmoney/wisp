import {Link} from '@tanstack/react-router';
import {BankTransaction, BankTransactionCounterpart} from '@wisp/contracts';
import {ArrowDown, Check, ChevronRight} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {CurrencyAmount} from '@/components/shared/currency-amount';
import {PropertyList, PropertyRow, PropertySwitchRow} from '@/components/shared/property-list';
import {TextAction} from '@/components/shared/text-action';
import {formatCurrency} from '@/utils/format-currency';

import {useActiveBankAccounts} from '../api/use-active-bank-accounts';
import {bankLogoKey, useBankLogos} from '../api/use-bank-logos';
import {useGetOwnTransferRecognition} from '../api/use-get-own-transfer-recognition';
import {useUpdateLeftOutOfTotals} from '../api/use-left-out-of-totals';
import {useUpdateBankTransactionOwnTransfer} from '../api/use-update-bank-transaction-own-transfer';
import {
  formatBankTransactionDate,
  formatBankTransactionExchangeRate,
  formatBankTransactionType,
  formatOwnTransferEvidence,
  resolveBankTransactionAccountLabel,
} from '../utils/formatters';
import {type BankArtwork, BankLogo} from './bank-logo';
import {BankTransactionCategorySelect} from './bank-transaction-category-select';
import {BankTransactionHistory} from './bank-transaction-history';
import {BankTransactionNoteAndTags} from './bank-transaction-note-and-tags';

export function BankTransactionDetails({
  transaction,
  onPaymentHistory,
}: {
  transaction: BankTransaction;
  onPaymentHistory: (merchantGroupId: string, from: HTMLElement) => void;
}) {
  const [bankDetailsOpen, setBankDetailsOpen] = useState(false);
  const exchangeRate = formatBankTransactionExchangeRate(transaction);
  const bankDetailsId = `bank-details-${transaction.id}`;
  const isExchange = transaction.financialEventType === 'CURRENCY_EXCHANGE';
  const isMovement = isExchange || Boolean(transaction.ownTransfer);
  const counterpart = isExchange
    ? transaction.currencyExchangeCounterpart
    : transaction.ownTransfer?.counterpart;

  const date = transaction.transactionDate || transaction.bookingDate;

  return (
    <div
      data-testid='bank-transaction-details'
      className='@container grid min-w-0 grid-cols-1 gap-5'
    >
      {isMovement && (
        <div className='-mx-4'>
          <Movement transaction={transaction} counterpart={counterpart} />
        </div>
      )}
      <div data-testid='transaction-properties'>
        <PropertyList>
          {!isMovement && (
            <>
              <BankTransactionCategorySelect key={transaction.id} transaction={transaction} />
              <PropertyRow
                label={transaction.direction === 'INCOME' ? 'Received into' : 'Paid from'}
                data-testid='transaction-account'
              >
                <span className='flex min-w-0 gap-1.5'>
                  <span className='truncate'>
                    {resolveBankTransactionAccountLabel(transaction)}
                  </span>
                  <span className='max-w-1/2 shrink-0 truncate text-muted-foreground'>
                    · {transaction.bankName}
                  </span>
                </span>
              </PropertyRow>
            </>
          )}
          <PropertyRow label='Date'>
            {date ? formatBankTransactionDate(date) : 'Unavailable'}
          </PropertyRow>
          <PropertyRow label='Type'>{movementLabel(transaction) ?? 'Unknown'}</PropertyRow>
        </PropertyList>
        <BankTransactionNoteAndTags transaction={transaction} />
        <PropertyList>
          <LeftOutSetting transaction={transaction} />
          {!isExchange && <TransferSetting transaction={transaction} />}
        </PropertyList>
      </div>
      {!isMovement && (
        <section
          aria-labelledby={`history-${transaction.id}`}
          className='grid grid-cols-1 gap-1 has-[>div:empty]:hidden'
        >
          <h3 id={`history-${transaction.id}`} className='text-label text-muted-foreground'>
            History
          </h3>
          <div className='-mx-4'>
            <BankTransactionHistory transaction={transaction} onPaymentHistory={onPaymentHistory} />
          </div>
        </section>
      )}
      <section className='-mx-4' data-testid='bank-details-fold'>
        <DisclosureButton
          expanded={bankDetailsOpen}
          controls={bankDetailsId}
          onClick={() => setBankDetailsOpen(!bankDetailsOpen)}
        >
          Bank details
        </DisclosureButton>
        {bankDetailsOpen && (
          <div id={bankDetailsId} className='space-y-5 px-4 pt-2 pb-4'>
            <div>
              <p className='text-label text-muted-foreground'>Original description</p>
              <p className='mt-2 text-body leading-relaxed wrap-anywhere'>
                {transaction.description || 'Not provided by your bank'}
              </p>
            </div>
            <dl className='grid grid-cols-1 gap-x-6 gap-y-4 @md:grid-cols-2'>
              <Detail
                label='Transaction date'
                value={
                  transaction.transactionDate
                    ? formatBankTransactionDate(transaction.transactionDate)
                    : null
                }
              />
              <Detail
                label='Booking date'
                value={
                  transaction.bookingDate
                    ? formatBankTransactionDate(transaction.bookingDate)
                    : null
                }
              />
              <Detail
                label='Value date'
                value={
                  transaction.valueDate ? formatBankTransactionDate(transaction.valueDate) : null
                }
              />
              <Detail label='Other party' value={transaction.counterpartyName} />
              <Detail
                label='Transaction type'
                value={formatBankTransactionType(transaction.transactionType)}
              />
              {/* In full, for a name cut short in the rows above. */}
              <Detail label='Account' value={resolveBankTransactionAccountLabel(transaction)} />
              <Detail label='Bank' value={`${transaction.bankName} (${transaction.bankCountry})`} />
              <Detail label='Merchant category code' value={transaction.merchantCategoryCode} />
              <Detail
                label='Provider classification'
                value={transaction.providerTransactionDescription}
              />
              <Detail
                label='Balance after transaction'
                value={
                  transaction.balanceAfterAmount && transaction.balanceAfterCurrency
                    ? `${Number(transaction.balanceAfterAmount).toFixed(2)} ${transaction.balanceAfterCurrency}`
                    : null
                }
              />
              <Detail
                label='Instructed amount'
                value={
                  transaction.instructedAmount && transaction.instructedCurrency
                    ? `${Number(transaction.instructedAmount).toFixed(2)} ${transaction.instructedCurrency}`
                    : null
                }
              />
              <Detail
                label='Exchange rate'
                value={
                  exchangeRate
                    ? `${exchangeRate}${transaction.exchangeRateType ? ` (${transaction.exchangeRateType})` : ''}`
                    : null
                }
              />
              <Detail
                label='Payment reference'
                value={
                  transaction.referenceNumber
                    ? `${transaction.referenceNumber}${transaction.referenceNumberScheme ? ` (${transaction.referenceNumberScheme})` : ''}`
                    : null
                }
              />
            </dl>
            {transaction.ownTransfer && (
              <p className='text-body-small text-muted-foreground'>
                {formatOwnTransferEvidence(transaction.ownTransfer.evidence)}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

const movementLabel = (transaction: BankTransaction) => {
  if (transaction.financialEventType === 'CURRENCY_EXCHANGE') return 'Currency exchange';
  if (transaction.ownTransfer) return 'Own transfer';
  return formatBankTransactionType(transaction.transactionType);
};

function DisclosureButton({
  expanded,
  controls,
  onClick,
  children,
}: {
  expanded: boolean;
  controls: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type='button'
      aria-expanded={expanded}
      aria-controls={controls}
      onClick={onClick}
      className='flex min-h-12 w-full items-center gap-2 px-4 text-left text-body text-muted-foreground hover:wash-hover hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
    >
      <ChevronRight
        className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-90' : ''}`}
        aria-hidden='true'
      />
      {children}
    </button>
  );
}

function Detail({label, value}: {label: string; value: string | null}) {
  if (!value) return null;
  return (
    <div className='min-w-0'>
      <dt className='text-label text-muted-foreground'>{label}</dt>
      <dd className='mt-1 text-body wrap-anywhere'>{value}</dd>
    </div>
  );
}

function Movement({
  transaction,
  counterpart,
}: {
  transaction: BankTransaction;
  counterpart: BankTransactionCounterpart | null | undefined;
}) {
  const incoming = transaction.direction === 'INCOME';
  const isExchange = transaction.financialEventType === 'CURRENCY_EXCHANGE';
  const bankLogos = useBankLogos(true);
  const {accounts, needsAccountName} = useActiveBankAccounts();
  // Both sides are the owner's, so the holder's name tells them apart no better than nothing: an account is its alias,
  // else its bank, with the currency under it, and its own name only where another account shares bank and currency.
  // The other side comes without its account id, so it is matched among the active accounts by bank and currency.
  const sharesBankAndCurrency = (bankName: string, currency: string) =>
    accounts.filter((account) => account.bankName === bankName && account.currency === currency)
      .length > 1;
  // The counterpart supplies no country: use its exact bank name only when the saved logos agree.
  const otherLogos = new Set(
    Object.entries(bankLogos)
      .filter(
        ([key]) => key.slice(key.indexOf(':') + 1) === counterpart?.bankName.trim().toLowerCase(),
      )
      .map(([, url]) => url),
  );
  const own = (
    <MovementAccount
      testId='movement-own'
      label={incoming ? 'To' : 'From'}
      account={{
        bankName: transaction.bankName,
        currency: transaction.currency,
        amount: transaction.amount,
        alias: transaction.bankAccountAlias,
        name: transaction.bankAccountName,
      }}
      showName={needsAccountName(transaction.bankAccountId)}
      showAmount={isExchange}
      artwork={bankLogos[bankLogoKey(transaction.bankName, transaction.bankCountry)]}
    />
  );
  const other = counterpart ? (
    <Link
      to='.'
      search={(prev) => ({...prev, transactionId: counterpart.id})}
      state={(prev) => ({transactionOpenedAt: prev.transactionOpenedAt})}
      data-testid='movement-counterpart'
      aria-label={`Open the other side: ${counterpartLabel(counterpart)}`}
      className='block hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
    >
      <MovementAccount
        label={incoming ? 'From' : 'To'}
        account={{
          bankName: counterpart.bankName,
          currency: counterpart.currency,
          amount: counterpart.amount,
          alias: counterpart.bankAccountAlias,
          name: counterpart.bankAccountName,
        }}
        showName={sharesBankAndCurrency(counterpart.bankName, counterpart.currency)}
        showAmount={isExchange}
        artwork={otherLogos.size === 1 ? otherLogos.values().next().value : undefined}
        trailing={
          <ChevronRight className='size-4 shrink-0 text-muted-foreground' aria-hidden='true' />
        }
      />
    </Link>
  ) : (
    <div
      data-testid='movement-unmatched'
      className='grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-x-3 px-4 py-3'
    >
      <span
        aria-hidden='true'
        className='size-10 rounded-full border-2 border-dashed border-muted-foreground/40'
      />
      <span className='min-w-0'>
        <span className='block font-medium text-muted-foreground'>
          {isExchange ? 'Other side not matched' : 'Account not connected'}
        </span>
        <span className='block text-body-small text-muted-foreground'>
          {incoming ? 'From' : 'To'}
        </span>
      </span>
    </div>
  );
  return (
    <section aria-label='Internal movement'>
      <h2 className='px-4 text-card-title'>
        {isExchange ? 'One currency to another' : 'Own transfer'}
      </h2>
      <div className='py-1'>
        {incoming ? other : own}
        {/* Under the logos, so the two accounts read as one route from top to bottom. */}
        <ArrowDown className='ml-7 size-4 text-muted-foreground' aria-hidden='true' />
        {incoming ? own : other}
      </div>
      <div className='grid gap-1 px-4 pb-3 text-body-small text-muted-foreground'>
        {isExchange && (
          <p>{formatBankTransactionExchangeRate(transaction) ?? 'Exchange rate unavailable'}</p>
        )}
        <p className='flex items-start gap-2'>
          <Check className='mt-0.5 size-4 shrink-0' aria-hidden='true' />
          {treatmentLabel(transaction.cashFlowTreatment)}
        </p>
      </div>
      {isExchange && transaction.categorySource === 'MANUAL' && (
        <PropertyList className='px-4'>
          <BankTransactionCategorySelect transaction={transaction} />
        </PropertyList>
      )}
    </section>
  );
}

function treatmentLabel(treatment: BankTransaction['cashFlowTreatment']) {
  if (treatment === 'INTERNAL') return 'Excluded from income and spending';
  if (treatment === 'INCOME') return 'Counts toward income';
  return 'Counts toward spending';
}

function counterpartLabel(counterpart: BankTransactionCounterpart) {
  const account = counterpart.bankAccountAlias || counterpart.bankName;
  return `${account}, ${formatCurrency(Number(counterpart.amount), counterpart.currency)}`;
}

type MovementAccountParts = {
  bankName: string;
  currency: string;
  amount: string;
  alias: string | null;
  name: string | null;
};

function MovementAccount({
  testId,
  label,
  account,
  showName,
  showAmount,
  artwork,
  trailing,
}: {
  testId?: string;
  label: 'From' | 'To';
  account: MovementAccountParts;
  showName: boolean;
  showAmount: boolean;
  artwork?: BankArtwork;
  trailing?: ReactNode;
}) {
  const title = account.alias || account.bankName;
  const details = [
    label,
    account.alias && account.alias !== account.bankName ? account.bankName : null,
    !account.alias && showName ? account.name : null,
    account.currency,
  ].filter(Boolean);
  return (
    <div
      data-testid={testId}
      className='grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3'
    >
      <BankLogo bank={{name: account.bankName, ...artwork}} className='size-10' />
      <span className='min-w-0'>
        <span data-testid='movement-account' className='block truncate font-medium' title={title}>
          {title}
        </span>
        <span
          data-testid='movement-bank'
          className='block truncate text-body-small text-muted-foreground'
          title={details.join(' · ')}
        >
          {details.join(' · ')}
        </span>
      </span>
      <span className='flex items-center gap-2'>
        {showAmount && (
          <span data-testid='movement-amount' className='numeric font-medium whitespace-nowrap'>
            <CurrencyAmount amount={Number(account.amount)} currency={account.currency} />
          </span>
        )}
        {trailing}
      </span>
    </div>
  );
}

/** The switch that leaves the row out of every total, and counts it again; the row and balances keep it. */
function LeftOutSetting({transaction}: {transaction: BankTransaction}) {
  const {updateLeftOutOfTotals, isPending, pendingValue} = useUpdateLeftOutOfTotals();
  const leftOut =
    isPending && pendingValue !== undefined ? pendingValue : transaction.leftOutOfTotals;
  return (
    <PropertySwitchRow
      data-testid='left-out-setting'
      label='Leave out of totals'
      // With the switch off, a hidden account or a move between the owner's accounts still keeps the row out of totals.
      status={leftOutStatus(transaction, leftOut, isPending)}
      checked={leftOut}
      disabled={isPending}
      onCheckedChange={(next) => updateLeftOutOfTotals({id: transaction.id, leftOutOfTotals: next})}
    />
  );
}

function leftOutStatus(transaction: BankTransaction, leftOut: boolean, isPending: boolean) {
  if (isPending) return 'Saving…';
  if (leftOut) return 'Balances still include it.';
  if (transaction.bankAccountHidden) return 'Its account is hidden from totals.';
  if (transaction.cashFlowTreatment === 'INTERNAL') return 'Outside income and spending already.';
  return 'Counted in every total.';
}

function TransferSetting({transaction}: {transaction: BankTransaction}) {
  const {updateBankTransactionOwnTransfer, isPending} = useUpdateBankTransactionOwnTransfer();
  const own = Boolean(transaction.ownTransfer);
  const override = transaction.ownTransferOverride;
  const {data: recognition, isError: recognitionFailed} = useGetOwnTransferRecognition(
    transaction.id,
    {
      enabled: override !== null,
    },
  );
  // Handing it back changes something when Wisp's answer differs from the owner's, or when Wisp would pair the
  // payment with another one than the owner's mark did. Without Wisp's answer it stays on offer.
  const pairsElsewhere =
    override === 'MARKED' &&
    recognition?.automatic === true &&
    recognition.counterpartId !== (transaction.ownTransfer?.counterpart?.id ?? null);
  const differs =
    override !== null &&
    (recognitionFailed ||
      (recognition !== undefined &&
        (recognition.automatic !== (override === 'MARKED') || pairsElsewhere)));
  const save = (next: BankTransaction['ownTransferOverride']) =>
    void updateBankTransactionOwnTransfer({
      id: transaction.id,
      override: next,
      counterpartId: transaction.ownTransfer?.counterpart?.id,
    }).catch(() => undefined);
  return (
    <PropertySwitchRow
      data-testid='own-transfer-setting'
      label='Own transfer'
      status={isPending ? 'Saving…' : transferStatus(override, own, pairsElsewhere)}
      // Only when handing it back would change it: otherwise it reads as a second undo.
      action={
        differs && !isPending && <TextAction onClick={() => save(null)}>Let Wisp decide</TextAction>
      }
      checked={own}
      disabled={isPending}
      onCheckedChange={(next) => save(next ? 'MARKED' : 'UNMARKED')}
    />
  );
}

function transferStatus(
  override: BankTransaction['ownTransferOverride'],
  own: boolean,
  pairsElsewhere: boolean,
): string {
  if (override === 'MARKED')
    return pairsElsewhere
      ? 'Marked by you. Wisp would pair it with another payment.'
      : 'Marked by you.';
  if (override === 'UNMARKED') return 'Unmarked by you.';
  return own ? 'Recognized by Wisp.' : 'Turn on to keep it out of income and spending.';
}
