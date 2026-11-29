import {Link} from '@tanstack/react-router';
import {BankTransaction, BankTransactionCounterpart} from '@wisp/contracts';
import {ArrowDown, Check, ChevronRight, CircleSlash2} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {CurrencyAmount} from '@/components/shared/currency-amount';
import {TextAction} from '@/components/shared/text-action';
import {Button} from '@/components/ui/button';
import {Switch} from '@/components/ui/switch';
import {useLocalDate} from '@/hooks/use-local-date';
import {formatCurrency} from '@/utils/format-currency';

import {useActiveBankAccounts} from '../api/use-active-bank-accounts';
import {bankLogoKey, useBankLogos} from '../api/use-bank-logos';
import {useGetBankTransactionRecurring} from '../api/use-get-bank-transaction-recurring';
import {useGetOwnTransferRecognition} from '../api/use-get-own-transfer-recognition';
import {useUpdateLeftOutOfTotals} from '../api/use-left-out-of-totals';
import {useUpdateBankTransactionOwnTransfer} from '../api/use-update-bank-transaction-own-transfer';
import {RECURRING_CADENCE_LABELS} from '../types/recurring-series';
import {
  formatBankTransactionDate,
  formatBankTransactionExchangeRate,
  formatBankTransactionType,
  formatOwnTransferEvidence,
  resolveBankTransactionAccountLabel,
} from '../utils/formatters';
import {type BankArtwork, BankLogo} from './bank-logo';
import {BankTransactionCategorySelect} from './bank-transaction-category-select';
import {BankTransactionMerchantSummary} from './bank-transaction-merchant-summary';
import {MerchantLogoTile} from './merchant-logo-tile';

export function BankTransactionDetails({transaction}: {transaction: BankTransaction}) {
  const [bankDetailsOpen, setBankDetailsOpen] = useState(false);
  const exchangeRate = formatBankTransactionExchangeRate(transaction);
  const bankDetailsId = `bank-details-${transaction.id}`;
  const isExchange = transaction.financialEventType === 'CURRENCY_EXCHANGE';
  const isMovement = isExchange || Boolean(transaction.ownTransfer);
  const counterpart = isExchange
    ? transaction.currencyExchangeCounterpart
    : transaction.ownTransfer?.counterpart;

  return (
    <div data-testid='bank-transaction-details' className='@container grid min-w-0 gap-4'>
      {isMovement ? (
        <div className={GROUP}>
          <Movement transaction={transaction} counterpart={counterpart} />
        </div>
      ) : (
        <div className={GROUP}>
          <section aria-label='Category' className='p-4'>
            <dl>
              <BankTransactionCategorySelect key={transaction.id} transaction={transaction} />
            </dl>
          </section>
          <Account transaction={transaction} />
        </div>
      )}
      {!isMovement && (
        // The payee over time and the series it repeats in; a row with neither leaves the group out.
        <section
          aria-labelledby={`history-${transaction.id}`}
          className='grid gap-2 has-[>div:empty]:hidden'
        >
          <h3 id={`history-${transaction.id}`} className='px-1 text-card-title'>
            History
          </h3>
          <div className={GROUP}>
            {transaction.merchantGroupId ? (
              <BankTransactionMerchantSummary merchantGroupId={transaction.merchantGroupId}>
                <Recurring transaction={transaction} />
              </BankTransactionMerchantSummary>
            ) : (
              <Recurring transaction={transaction} />
            )}
          </div>
        </section>
      )}
      <div className={GROUP}>
        <LeftOutSetting transaction={transaction} />
        {!isExchange && <TransferSetting transaction={transaction} />}
      </div>
      <section className={GROUP} data-testid='bank-details-fold'>
        <DisclosureButton
          expanded={bankDetailsOpen}
          controls={bankDetailsId}
          onClick={() => setBankDetailsOpen(!bankDetailsOpen)}
        >
          Bank details
        </DisclosureButton>
        {bankDetailsOpen && (
          <div id={bankDetailsId} className='space-y-5 border-t px-4 pt-4 pb-4'>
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
              <Detail label='Counterparty' value={transaction.counterpartyName} />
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

/** Grouped rows, as in settings: one bordered card per group, its rows split by hairlines. */
const GROUP = 'divide-y overflow-hidden rounded-lg border bg-card';

/** A row that opens the part under it, the whole width of its group. */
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
      className='flex min-h-12 w-full items-center gap-2 px-4 text-left text-body text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
    >
      <ChevronRight
        className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-90' : ''}`}
        aria-hidden='true'
      />
      {children}
    </button>
  );
}

/** Where the money came from or went: the account with its bank's logo, and the bank and currency. */
function Account({transaction}: {transaction: BankTransaction}) {
  const bankLogos = useBankLogos(true);
  return (
    <section aria-label='Account' className='flex min-h-14 items-center gap-3 px-4 py-3'>
      <BankLogo
        bank={{
          name: transaction.bankName,
          ...bankLogos[bankLogoKey(transaction.bankName, transaction.bankCountry)],
        }}
        className='size-8 shrink-0'
      />
      <div className='min-w-0 flex-1'>
        <p className='text-label text-muted-foreground'>
          {transaction.direction === 'INCOME' ? 'Received into' : 'Paid from'}
        </p>
        <p className='truncate font-medium'>{resolveBankTransactionAccountLabel(transaction)}</p>
      </div>
      <p
        className='max-w-[40%] shrink-0 truncate text-right text-body-small text-muted-foreground'
        title={transaction.bankName}
      >
        {transaction.bankName}
      </p>
    </section>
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
      className='block hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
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
    <section aria-label='Money movement'>
      <h2 className='px-4 pt-4 text-card-title'>
        {isExchange ? 'One currency to another' : 'Between your accounts'}
      </h2>
      <div className='py-1'>
        {incoming ? other : own}
        {/* Under the logos, so the two accounts read as one route from top to bottom. */}
        <ArrowDown className='ml-7 size-4 text-muted-foreground' aria-hidden='true' />
        {incoming ? own : other}
      </div>
      <div className='grid gap-1 border-t px-4 py-3 text-body-small text-muted-foreground'>
        {isExchange && (
          <p>{formatBankTransactionExchangeRate(transaction) ?? 'Exchange rate unavailable'}</p>
        )}
        <p className='flex items-start gap-2'>
          <Check className='mt-0.5 size-4 shrink-0' aria-hidden='true' />
          {transaction.cashFlowTreatment === 'INTERNAL'
            ? 'Excluded from income and spending'
            : transaction.cashFlowTreatment === 'INCOME'
              ? 'Counts toward income'
              : 'Counts toward spending'}
        </p>
      </div>
      {isExchange && transaction.categorySource === 'MANUAL' && (
        <dl className='border-t p-4'>
          <BankTransactionCategorySelect transaction={transaction} />
        </dl>
      )}
    </section>
  );
}

/** The other side's account and amount, which name the link to it. */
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

/** One side of the movement: the account as its alias, else its bank, over From or To and its currency. */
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

function Recurring({transaction}: {transaction: BankTransaction}) {
  const [expanded, setExpanded] = useState(false);
  const asOf = useLocalDate();
  const {data: recurring, isError, refetch} = useGetBankTransactionRecurring(transaction.id, asOf);
  const historyId = `recurring-history-${transaction.id}`;
  if (isError)
    return (
      <div className='flex items-center gap-2 px-4 py-2 text-body-small text-muted-foreground'>
        <span>Recurring details unavailable.</span>
        <Button variant='ghost' size='sm' onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    );
  if (!recurring) return null;
  return (
    <section className='pb-3' data-testid='recurring-fold'>
      <DisclosureButton
        expanded={expanded}
        controls={historyId}
        onClick={() => setExpanded(!expanded)}
      >
        Recurring payment
      </DisclosureButton>
      <p
        data-testid='recurring-summary'
        className='mx-4 -mt-1 text-body-small text-muted-foreground'
      >
        {RECURRING_CADENCE_LABELS[recurring.cadence]} ·{' '}
        {recurring.status === 'ENDED'
          ? 'Ended'
          : `Next expected ${formatBankTransactionDate(recurring.nextExpectedDate)}`}
      </p>
      {expanded && (
        <div id={historyId} className='px-4 pt-3'>
          <p className='mb-3 text-label text-muted-foreground'>Recent payments</p>
          <ul aria-label='Recent payments'>
            {recurring.payments.map((payment) => {
              const current = payment.id === transaction.id;
              const content = (
                <>
                  <MerchantLogoTile transaction={transaction} className='size-9' />
                  <span className='min-w-0 flex-1 text-body'>
                    <span className='block'>
                      {formatBankTransactionDate(payment.transactionDate || payment.bookingDate)}
                    </span>
                    {current && (
                      <span className='mt-0.5 block text-label text-muted-foreground'>
                        This payment
                      </span>
                    )}
                  </span>
                  <span className='numeric text-body'>
                    <CurrencyAmount amount={Number(payment.amount)} currency={payment.currency} />
                  </span>
                </>
              );
              // Dividers stay at the content edge; a link's hover fill reaches past it like the series details' payments.
              const rowClassName = 'flex h-15 items-center gap-3';
              return (
                <li key={payment.id} className='border-t'>
                  {current ? (
                    <div data-testid='recurring-payment' className={rowClassName}>
                      {content}
                    </div>
                  ) : (
                    <Link
                      to='.'
                      search={(prev) => ({...prev, transactionId: payment.id})}
                      state={(prev) => ({transactionOpenedAt: prev.transactionOpenedAt})}
                      data-testid='recurring-payment'
                      className={`${rowClassName} -mx-4 px-4 hover:bg-accent/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring`}
                    >
                      {content}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
          <TextAction asChild className='mt-2 -ml-2'>
            {/* The series opens on the Recurring page; Back brings this transaction back. */}
            <Link to='/recurring' search={{series: recurring.key}}>
              All payments
            </Link>
          </TextAction>
        </div>
      )}
    </section>
  );
}

/** The switch that leaves the row out of every total, and counts it again; the row and balances keep it. */
function LeftOutSetting({transaction}: {transaction: BankTransaction}) {
  const {updateLeftOutOfTotals, isPending, pendingValue} = useUpdateLeftOutOfTotals();
  const id = `left-out-${transaction.id}`;
  const leftOut =
    isPending && pendingValue !== undefined ? pendingValue : transaction.leftOutOfTotals;
  // Always one line under the label, so turning it on or off moves nothing.
  // With the switch off, a hidden account or a move between the owner's accounts still keeps the row out of totals.
  const status = isPending
    ? 'Saving…'
    : leftOut
      ? 'Balances still include it.'
      : transaction.bankAccountHidden
        ? 'Its account is hidden from totals.'
        : transaction.cashFlowTreatment === 'INTERNAL'
          ? 'Outside income and spending already.'
          : 'Counted in every total.';
  return (
    // The whole row is the switch's label, so it is a large enough target on phones.
    <label
      htmlFor={id}
      className='flex min-h-14 cursor-pointer items-center gap-3 px-4 py-3'
      data-testid='left-out-setting'
    >
      <CircleSlash2 className='size-5 shrink-0 text-muted-foreground' aria-hidden='true' />
      <span className='min-w-0 flex-1'>
        <span className='block font-medium'>Leave out of totals</span>
        <span
          id={`${id}-status`}
          aria-live='polite'
          className='mt-0.5 block truncate text-body-small text-muted-foreground'
        >
          {status}
        </span>
      </span>
      <Switch
        id={id}
        checked={leftOut}
        disabled={isPending}
        aria-describedby={`${id}-status`}
        onCheckedChange={(next) =>
          updateLeftOutOfTotals({id: transaction.id, leftOutOfTotals: next})
        }
      />
    </label>
  );
}

function TransferSetting({transaction}: {transaction: BankTransaction}) {
  const {updateBankTransactionOwnTransfer, isPending} = useUpdateBankTransactionOwnTransfer();
  const [expanded, setExpanded] = useState(false);
  const own = Boolean(transaction.ownTransfer);
  const override = transaction.ownTransferOverride;
  // Asked as soon as the owner has decided, so the answer is there before the section opens.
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
  return (
    <div>
      <DisclosureButton
        expanded={expanded}
        controls={`transfer-settings-${transaction.id}`}
        onClick={() => setExpanded(!expanded)}
      >
        Transfer settings
      </DisclosureButton>
      {expanded && (
        <div
          id={`transfer-settings-${transaction.id}`}
          className='space-y-3 border-t px-4 pt-4 pb-4'
        >
          <p className='text-body-small text-muted-foreground' data-testid='transfer-decision'>
            {transferDecision(override, own, recognition?.automatic, pairsElsewhere)}
          </p>
          <div className='flex flex-wrap gap-2'>
            <Button
              variant='outline'
              disabled={isPending}
              onClick={() =>
                void updateBankTransactionOwnTransfer({
                  id: transaction.id,
                  override: own ? 'UNMARKED' : 'MARKED',
                  counterpartId: transaction.ownTransfer?.counterpart?.id,
                }).catch(() => undefined)
              }
            >
              {isPending ? 'Saving…' : own ? 'Not my own transfer' : 'Mark as own transfer'}
            </Button>
            {/* Only when handing it back would change it: otherwise it reads as a second undo. */}
            {differs && (
              <Button
                variant='ghost'
                disabled={isPending}
                onClick={() =>
                  void updateBankTransactionOwnTransfer({id: transaction.id, override: null}).catch(
                    () => undefined,
                  )
                }
              >
                Let Wisp decide
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Who decided whether the payment is an own transfer and, once the owner has, what Wisp would make of it alone. */
function transferDecision(
  override: BankTransaction['ownTransferOverride'],
  own: boolean,
  automatic: boolean | undefined,
  pairsElsewhere: boolean,
): string {
  if (override === 'MARKED') {
    if (automatic === undefined) return 'You marked this as an own transfer.';
    if (pairsElsewhere)
      return 'You marked this as an own transfer. Wisp would pair it with another payment.';
    return automatic
      ? 'You marked this as an own transfer. Wisp recognises it too.'
      : 'You marked this as an own transfer. Wisp wouldn’t recognise it on its own.';
  }
  if (override === 'UNMARKED') {
    if (automatic === undefined) return 'You marked this as not an own transfer.';
    return automatic
      ? 'You marked this as not an own transfer. Wisp would count it as one.'
      : 'You marked this as not an own transfer. Wisp wouldn’t count it as one either.';
  }
  return own
    ? 'Wisp recognised this as movement between your own accounts.'
    : 'Wisp doesn’t count this as an own transfer. Mark it to exclude it from income and spending.';
}
