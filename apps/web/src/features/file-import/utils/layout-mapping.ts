import {
  type BankImportLayoutField,
  type BankImportLayoutMapping,
  type BankImportLayoutPreview,
  type BankImportLayoutPreviewRow,
  type BankImportLayoutProposal,
  bankNameKey,
} from '@wisp/contracts';

import {realText, withoutIbans} from '@/utils/account-numbers';
import {formatCount} from '@/utils/count';
import {countLabel} from '@/utils/count-label';
import {dotted} from '@/utils/dotted';

import {formatDateRange} from './import-format';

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

export const fieldName = (field: BankImportLayoutField, onlyFor?: keyof typeof ONLY_FOR) =>
  onlyFor ? `${FIELD_NAMES[field]} ${ONLY_FOR[onlyFor]}` : FIELD_NAMES[field];

export type ShownProposal = ReturnType<typeof shownProposal>;
type ShownMapping = ShownProposal['mapping'];

const hasDigits = (text: string | null) => /\d/.test(text ?? '');

export const shownProposal = (proposal: BankImportLayoutProposal) => ({
  ...proposal,
  mapping: {
    ...proposal.mapping,
    columns: proposal.mapping.columns.map((column) => ({
      ...column,
      header: column.header && withoutIbans(column.header),
    })),
  },
  fileColumns: proposal.fileColumns.map((column) => ({
    ...column,
    header: column.header && withoutIbans(column.header),
    example: column.example && withoutIbans(column.example),
    hasDigits: hasDigits(realText(column.example)),
  })),
  dateExample: {
    ...proposal.dateExample,
    written: withoutIbans(proposal.dateExample.written),
    hasDigits: hasDigits(realText(proposal.dateExample.written)),
  },
});

const inWords = ({column, header}: ShownMapping['columns'][number]) =>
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

export function mappingFacts(mapping: ShownMapping): Fact[] {
  const kinds = new Map<string, {field: BankImportLayoutField; columns: ShownMapping['columns']}>();
  for (const column of mapping.columns) {
    const {field, onlyFor} = column;
    const label = fieldName(field, onlyFor);
    const kind = kinds.get(label) ?? {field, columns: []};
    kinds.set(label, {...kind, columns: [...kind.columns, column]});
  }
  const facts = [...kinds].map(([label, {field, columns}]): Fact => {
    const words = sentenceCase(columns.map(inWords).join(' and '));
    return [label, dotted([words, noteOn(field, mapping)])];
  });
  if (mapping.accountLine !== null)
    facts.push(['Account', `Line ${mapping.accountLine} above the table`]);
  facts.push(['Dates', `Written ${mapping.dateFormat}`]);
  return facts;
}

export const previewWords = ({rowCount, dateFrom, dateTo}: BankImportLayoutPreview) =>
  dotted([countLabel(rowCount, 'transaction'), formatDateRange(dateFrom, dateTo)]);

export function previewRowTitle(row: BankImportLayoutPreviewRow) {
  return withoutIbans(row.description || row.counterparty || 'Transaction');
}

type ShownRows = Pick<BankImportLayoutPreview, 'rowCount'> & {first: number; last: number};

export function previewCopy({rowCount, first, last}: ShownRows) {
  if (rowCount === 1) return 'The only transaction in your file, as it would be imported.';
  const which =
    rowCount > first + last
      ? `The first ${first} and last ${last}`
      : `All ${formatCount(rowCount)}`;
  return `${rowCount === 2 ? 'Both' : which} transactions in your file, as they would be imported.`;
}

export const END_CHECK_COPY: Record<NonNullable<BankImportLayoutProposal['endCheck']>, string> = {
  lastLine:
    "The last line of this file isn't read as a transaction. If it should be one, download the file again.",
  lastAmount:
    'This file may stop partway through its last amount. Check that amount in the list, or download the file again.',
};

export const OTHER_BANK = '\u0000other';

export function guessedBankChoice(guess: string | null, banks: readonly string[]): string {
  if (!guess?.trim()) return '';
  return banks.find((bank) => bankNameKey(bank) === bankNameKey(guess)) ?? OTHER_BANK;
}
