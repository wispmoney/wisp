import {
  type BankImportLayoutColumn,
  type BankImportLayoutField,
  type BankImportLayoutMapping,
  type BankImportLayoutPreview,
  type BankImportLayoutPreviewRow,
  type BankImportLayoutProposal,
  bankNameKey,
} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

import {formatDateRange, plural} from './import-format';

const FIELD_NAMES: Record<BankImportLayoutField, string> = {
  date: 'Date',
  transactionDate: 'Transaction date',
  valueDate: 'Value date',
  settlementDate: 'Settlement date',
  amount: 'Amount',
  direction: 'Money in or out',
  moneyOut: 'Money out',
  moneyIn: 'Money in',
  balance: 'Balance',
  currency: 'Currency',
  account: 'Account',
  counterparty: 'Name',
  counterpartyAccount: 'Their account',
  description: 'Description',
  pending: 'Pending',
};

const ONLY_FOR: Record<'moneyIn' | 'moneyOut', string> = {
  moneyIn: 'on money in',
  moneyOut: 'on money out',
};

const inWords = ({column, header}: BankImportLayoutColumn) =>
  header === null ? `column ${column}` : `column ${column} "${header}"`;

const sentenceCase = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

type Fact = [label: string, value: string];

function noteOn(field: BankImportLayoutField, mapping: BankImportLayoutMapping) {
  const {amount, direction, balance} = mapping;
  if (field === 'amount' && amount === 'signed') return 'negative for money out';
  if (field === 'amount' && amount === 'positiveOut') return 'positive for money out';
  if (field === 'direction' && direction)
    return `"${direction.moneyOut}" for money out, "${direction.moneyIn}" for money in`;
  if (field === 'balance' && balance) return `${balance} each transaction`;
  return null;
}

export function mappingFacts(mapping: BankImportLayoutMapping): Fact[] {
  const kinds = new Map<string, BankImportLayoutColumn[]>();
  for (const column of mapping.columns) {
    const {field, onlyFor} = column;
    const label = onlyFor ? `${FIELD_NAMES[field]} ${ONLY_FOR[onlyFor]}` : FIELD_NAMES[field];
    kinds.set(label, [...(kinds.get(label) ?? []), column]);
  }
  const facts = [...kinds].map(([label, columns]): Fact => {
    const words = sentenceCase(columns.map(inWords).join(' and '));
    return [label, [words, noteOn(columns[0].field, mapping)].filter(Boolean).join(' · ')];
  });
  if (mapping.accountLine !== null)
    facts.push(['Account', `Line ${mapping.accountLine} above the table`]);
  facts.push(['Dates', `Written ${mapping.dateFormat}`]);
  return facts;
}

export const previewWords = ({rowCount, dateFrom, dateTo}: BankImportLayoutPreview) =>
  [plural(rowCount, 'transaction'), formatDateRange(dateFrom, dateTo)].filter(Boolean).join(' · ');

export function previewRowTitle(row: BankImportLayoutPreviewRow) {
  return row.description || row.counterparty || 'Transaction';
}

// Excel: a date cell holds the number of days since 1900, not the date a person sees.
const isExcelDayNumber = (written: string) => /^\d{1,5}(\.\d+)?$/.test(written);

export function dateExampleInWords({written, date}: BankImportLayoutProposal['dateExample']) {
  return {
    written: isExcelDayNumber(written) ? null : written,
    read: format(parseISO(date), 'd MMMM yyyy'),
  };
}

export const DATE_CHECK_COPY =
  "This date can be read two ways. Check it matches your bank's statement before you continue.";

export const END_CHECK_COPY: Record<NonNullable<BankImportLayoutProposal['endCheck']>, string> = {
  lastLine:
    "The last line of this file isn't read as a transaction. If it should be one, download the file again.",
  lastAmount:
    'This file may stop partway through its last amount. Check that amount below, or download the file again.',
};

export const OTHER_BANK = '\u0000other';

export function guessedBankChoice(guess: string | null, banks: readonly string[]): string {
  if (!guess?.trim()) return '';
  return banks.find((bank) => bankNameKey(bank) === bankNameKey(guess)) ?? OTHER_BANK;
}
