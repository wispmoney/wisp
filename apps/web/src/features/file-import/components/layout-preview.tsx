import {
  BANK_IMPORT_CURRENCIES,
  type BankImportLayoutPreview,
  type BankImportLayoutPreviewRow,
  type BankImportLayoutProposal,
} from '@wisp/contracts';
import {CalendarCheck, FileText, FileWarning} from 'lucide-react';
import {useId} from 'react';

import {CurrencyAmount} from '@/components/shared/currency-amount';
import {CurrencyList} from '@/components/shared/currency-list';
import {PickerOverlay} from '@/components/shared/picker-overlay';
import {PickerTrigger} from '@/components/shared/picker-trigger';
import {ResponsiveSelect} from '@/components/shared/responsive-select';
import {LoadErrorState} from '@/components/shared/state-message';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {FieldError} from '@/components/ui/field-error';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {currencyLabel} from '@/utils/currency-names';
import {getCurrencyFormatter} from '@/utils/format-currency';

import {formatCount, formatDateRange, plural} from '../utils/import-format';
import {IMPORT_TILE} from '../utils/import-tile';
import {
  END_CHECK_COPY,
  OTHER_BANK,
  dateCheckCopy,
  mappingInWords,
  previewRowTitle,
} from '../utils/layout-mapping';

const ROW = 'grid min-h-15 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-2';

export function LayoutPreview({
  proposal,
  banks,
  bankChoice,
  onBankChoice,
  otherBankName,
  onOtherBankName,
  bankError,
  currency,
  onCurrency,
  disabled,
}: {
  proposal: BankImportLayoutProposal;
  banks: readonly string[] | 'pending' | {error: unknown; retry: () => unknown};
  bankChoice: string;
  onBankChoice: (value: string) => void;
  otherBankName: string;
  onOtherBankName: (value: string) => void;
  bankError: string | null;
  currency: string;
  onCurrency: (value: string) => void;
  disabled: boolean;
}) {
  const {preview, mapping, dateCheck, endCheck, currencyNeeded} = proposal;
  const bankField = useId();
  const otherBankField = useId();
  const failed = typeof banks !== 'string' && 'error' in banks ? banks : null;
  const listed = typeof banks === 'string' || failed ? [] : (banks as readonly string[]);
  const currencyField = useId();
  const bankHint = useId();
  const {bankConnections = []} = useGetAllBankConnections();
  const connectedCurrencies = bankConnections
    .flatMap(({bankAccounts}) => bankAccounts)
    .filter(({isActive}) => isActive)
    .map((account) => account.currency);
  let bankShown: string | undefined;
  if (banks === 'pending') bankShown = 'Loading your banks…';
  else if (!bankChoice) bankShown = 'Choose a bank';

  return (
    <div role='group' aria-label='Preview' className='grid grid-cols-1 gap-5'>
      <section aria-labelledby='bank-import-layout-columns' className='grid grid-cols-1 gap-1.5'>
        <h3 id='bank-import-layout-columns' className='text-label text-muted-foreground'>
          How this file is read
        </h3>
        <p className='text-body text-pretty wrap-anywhere'>{mappingInWords(mapping).join(' · ')}</p>
      </section>

      {dateCheck && (
        <Alert variant='warning' role='note' aria-label='Date check'>
          <CalendarCheck aria-hidden='true' />
          <AlertDescription>
            {dateCheckCopy(dateCheck)}. Check this matches your bank&apos;s statement before you
            continue.
          </AlertDescription>
        </Alert>
      )}

      {endCheck && (
        <Alert variant='warning' role='note' aria-label='End of file check'>
          <FileWarning aria-hidden='true' />
          <AlertDescription>{END_CHECK_COPY[endCheck]}</AlertDescription>
        </Alert>
      )}

      <PreviewRows preview={preview} currency={currencyNeeded ? currency : null} />

      <div className='grid grid-cols-1 gap-4'>
        {failed ? (
          <LoadErrorState
            size='section'
            title="Couldn't load your banks"
            error={failed.error}
            onRetry={failed.retry}
          />
        ) : (
          <div className='grid gap-1.5'>
            <Label htmlFor={bankField}>Bank</Label>
            <ResponsiveSelect
              id={bankField}
              title='Bank'
              description='The bank this file comes from'
              value={banks === 'pending' ? '' : bankChoice}
              shown={bankShown}
              options={[
                ...listed.map((bank) => ({value: bank, label: bank})),
                {value: OTHER_BANK, label: 'Other', startsGroup: listed.length > 0},
              ]}
              onValueChange={onBankChoice}
              disabled={disabled || banks === 'pending'}
              aria-busy={banks === 'pending' ? true : undefined}
              aria-invalid={bankError && bankChoice !== OTHER_BANK ? true : undefined}
              aria-describedby={bankChoice === OTHER_BANK ? undefined : bankHint}
            />
            {banks !== 'pending' && bankChoice === OTHER_BANK && (
              <>
                <Label htmlFor={otherBankField} className='mt-2.5'>
                  Bank name
                </Label>
                <Input
                  id={otherBankField}
                  value={otherBankName}
                  maxLength={60}
                  autoComplete='off'
                  disabled={disabled}
                  aria-invalid={bankError ? true : undefined}
                  aria-describedby={bankHint}
                  onChange={(event) => onOtherBankName(event.target.value)}
                />
              </>
            )}
            {bankError ? (
              <FieldError id={bankHint} role='alert'>
                {bankError}
              </FieldError>
            ) : (
              <p id={bankHint} className='text-body-small text-muted-foreground'>
                Files of this layout are listed under this name.
              </p>
            )}
          </div>
        )}
        {currencyNeeded && (
          <div className='grid gap-1.5'>
            <Label htmlFor={currencyField}>Currency</Label>
            <PickerOverlay
              title='Currency'
              description='The currency of the amounts in this file.'
              trigger={(open) => (
                <PickerTrigger
                  id={currencyField}
                  variant='outline'
                  aria-expanded={open}
                  busy={disabled}
                >
                  <span className='min-w-0 truncate'>{currencyLabel(currency)}</span>
                </PickerTrigger>
              )}
            >
              {(close) => (
                <CurrencyList
                  searchClassName='-mx-3'
                  settings={{
                    options: [...new Set([...BANK_IMPORT_CURRENCIES, proposal.defaultCurrency])],
                    connectedCurrencies,
                  }}
                  value={currency}
                  onSelect={(code) => {
                    close();
                    onCurrency(code);
                  }}
                />
              )}
            </PickerOverlay>
            <p className='text-body-small text-muted-foreground'>The file doesn&apos;t say.</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function PreviewRows({
  preview,
  currency,
}: {
  preview: BankImportLayoutPreview;
  currency: string | null;
}) {
  const heading = useId();
  const range = formatDateRange(preview.dateFrom, preview.dateTo);
  const rowCurrency = (row: BankImportLayoutPreviewRow) => currency ?? row.currency;
  const hiddenRows = preview.rowCount - preview.firstRows.length - preview.lastRows.length;
  const totals = preview.totals.map((total) => ({...total, currency: currency ?? total.currency}));
  return (
    <section aria-labelledby={heading} className='grid grid-cols-1 gap-1.5'>
      <h3 id={heading} className='text-label text-muted-foreground'>
        {plural(preview.rowCount, 'transaction')}
        {range && ` · ${range}`}
      </h3>
      <ol aria-labelledby={heading} className='grid grid-cols-1 divide-y'>
        {preview.firstRows.map((row, index) => (
          <PreviewRow key={`first-${index}`} row={row} currency={rowCurrency(row)} />
        ))}
        {hiddenRows > 0 && (
          <li className='py-2 text-center text-body-small text-muted-foreground'>
            {formatCount(hiddenRows)} more
          </li>
        )}
        {preview.lastRows.map((row, index) => (
          <PreviewRow key={`last-${index}`} row={row} currency={rowCurrency(row)} />
        ))}
      </ol>
      <dl role='group' aria-label='Totals' className='grid grid-cols-1 gap-1 text-body'>
        {totals.flatMap((total) => {
          const formatter = getCurrencyFormatter(total.currency);
          const format = (value: string) => formatter.format(Number(value));
          return [
            <div key={`${total.currency}-in`} className='flex justify-between gap-4'>
              <dt className='text-muted-foreground'>Money in</dt>
              <dd className='numeric text-success'>{format(total.moneyIn)}</dd>
            </div>,
            <div key={`${total.currency}-out`} className='flex justify-between gap-4'>
              <dt className='text-muted-foreground'>Money out</dt>
              <dd className='numeric'>{format(`-${total.moneyOut}`)}</dd>
            </div>,
          ];
        })}
      </dl>
      {preview.accounts.length > 0 && (
        <p className='text-body-small wrap-anywhere text-muted-foreground'>
          Account {preview.accounts.join(', ')}
        </p>
      )}
    </section>
  );
}

function PreviewRow({row, currency}: {row: BankImportLayoutPreviewRow; currency: string}) {
  const amount = Number(row.amount);
  return (
    <li className={ROW}>
      <span aria-hidden='true' className={IMPORT_TILE}>
        <FileText strokeWidth={2} />
      </span>
      <span className='min-w-0'>
        <span className='block truncate text-body'>{previewRowTitle(row)}</span>
        <span className='block truncate text-body-small text-muted-foreground'>
          {[
            formatBankTransactionCompactDate(row.date),
            row.description && row.counterparty,
            row.balanceAfter !== null &&
              `Balance ${getCurrencyFormatter(currency).format(Number(row.balanceAfter))}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
      <span className='grid justify-items-end text-body'>
        <CurrencyAmount amount={amount} currency={currency} />
        <span className='sr-only'>{amount < 0 ? 'money out' : 'money in'}</span>
      </span>
    </li>
  );
}
