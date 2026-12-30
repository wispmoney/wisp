import type {BankImportLayoutPreview, BankImportLayoutPreviewRow} from '@wisp/contracts';
import {type ComponentProps, useId} from 'react';

import {PreviewRow} from '@/components/core/preview-row';
import {PropertyGroup, PropertyRow} from '@/components/core/property-row';
import {PaymentMark} from '@/features/banking/components/merchant-mark';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {withoutAccountNumbers, withoutIbans} from '@/utils/account-numbers';
import {formatCount} from '@/utils/count';
import {dotted} from '@/utils/dotted';
import {
  formatAmountInFile,
  formatCurrency,
  signedAmount,
  signedAmountInFile,
} from '@/utils/format-currency';

import {previewRowTitle, previewWords} from '../utils/layout-mapping';

type Preview = {preview: BankImportLayoutPreview; currency: string | null};

export function PreviewRows(props: Preview) {
  const heading = useId();
  return (
    <section aria-labelledby={heading} className='pb-4.5 font-text'>
      <h3 id={heading} className='pb-1 text-detail text-ink-quiet tabular-nums'>
        {previewWords(props.preview)}
      </h3>
      <PreviewList labelledBy={heading} {...props} />
      <PreviewTotals {...props} />
    </section>
  );
}

export function PreviewList({
  preview: {rowCount, firstRows, lastRows},
  currency,
  labelledBy,
  asInFile = false,
}: Preview & {labelledBy: string; asInFile?: boolean}) {
  const hidden = rowCount - firstRows.length - lastRows.length;
  const line = (row: BankImportLayoutPreviewRow, key: string) => (
    <li key={key}>
      <PreviewLine row={row} currency={currency ?? row.currency} asInFile={asInFile} />
    </li>
  );
  return (
    <ol aria-labelledby={labelledBy}>
      {firstRows.map((row, index) => line(row, `first-${index}`))}
      {hidden > 0 && (
        <li className='py-1.5 text-center font-text text-detail text-ink-quiet tabular-nums'>
          {formatCount(hidden)} more
        </li>
      )}
      {lastRows.map((row, index) => line(row, `last-${index}`))}
    </ol>
  );
}

function PreviewLine({
  row,
  currency,
  asInFile,
}: {
  row: BankImportLayoutPreviewRow;
  currency: string;
  asInFile: boolean;
}) {
  const balance = asInFile ? formatAmountInFile : formatCurrency;
  return (
    <PaymentPreview
      amount={row.amount}
      asInFile={asInFile}
      currency={currency}
      title={previewRowTitle(row)}
      detail={dotted([
        formatBankTransactionCompactDate(row.date),
        row.description && row.counterparty && withoutIbans(row.counterparty),
        row.balanceAfter !== null && `Balance ${balance(Number(row.balanceAfter), currency)}`,
      ])}
    />
  );
}

export function PaymentPreview({
  payment,
  title,
  detail,
  amount: text,
  currency,
  asInFile = false,
}: {
  payment?: ComponentProps<typeof PaymentMark>['transaction'];
  title: string;
  detail: string;
  amount: string;
  currency: string;
  asInFile?: boolean;
}) {
  const amount = Number(text);
  return (
    <PreviewRow
      leading={payment && <PaymentMark transaction={payment} size='preview' />}
      title={title}
      detail={detail}
      value={
        <>
          {(asInFile ? signedAmountInFile : signedAmount)(amount, currency)}
          <span className='sr-only'>{amount < 0 ? ' money out' : ' money in'}</span>
        </>
      }
    />
  );
}

export function PreviewTotals({
  preview: {totals, accounts},
  currency,
  ruled = true,
  asInFile = false,
}: Preview & {ruled?: boolean; asInFile?: boolean}) {
  const signed = asInFile ? signedAmountInFile : signedAmount;
  return (
    <div role='group' aria-label='Totals'>
      <PropertyGroup ruled={ruled}>
        {totals.flatMap((total) => {
          const unit = currency ?? total.currency;
          return [
            <PropertyRow
              key={`${total.currency}-in`}
              label='Money in'
              value={signed(Number(total.moneyIn), unit)}
            />,
            <PropertyRow
              key={`${total.currency}-out`}
              label='Money out'
              value={signed(-Number(total.moneyOut), unit)}
            />,
          ];
        })}
        {accounts.length > 0 && (
          <PropertyRow
            label={accounts.length === 1 ? 'Account' : 'Accounts'}
            value={accounts.map(withoutAccountNumbers).join(', ')}
          />
        )}
      </PropertyGroup>
    </div>
  );
}
