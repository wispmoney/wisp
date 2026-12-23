import {
  type BankImportLayoutField,
  type BankImportLayoutMapping,
  type BankImportLayoutPreviewRow,
  type BankImportLayoutProposal,
  bankNameKey,
} from '@wisp/contracts';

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

function columnsInWords(columns: number[]) {
  if (columns.length === 1) return `column ${columns[0]}`;
  return `columns ${columns.slice(0, -1).join(', ')} and ${columns[columns.length - 1]}`;
}

export function mappingInWords(mapping: BankImportLayoutMapping): string[] {
  const fields = new Map<string, {field: BankImportLayoutField; name: string; columns: number[]}>();
  for (const {field, column, onlyFor} of mapping.columns) {
    const key = onlyFor ? `${field} ${onlyFor}` : field;
    const name = onlyFor ? `${FIELD_NAMES[field]} ${ONLY_FOR[onlyFor]}` : FIELD_NAMES[field];
    const entry = fields.get(key) ?? {field, name, columns: []};
    entry.columns.push(column);
    fields.set(key, entry);
  }

  const parts = [...fields.values()].map(({field, name, columns}) => {
    const words = `${name}: ${columnsInWords(columns)}`;
    if (field === 'amount' && mapping.amount === 'signed')
      return `${words}, negative for money out`;
    if (field === 'amount' && mapping.amount === 'positiveOut')
      return `${words}, positive for money out`;
    if (field === 'direction' && mapping.direction)
      return `${words}, "${mapping.direction.moneyOut}" for money out and "${mapping.direction.moneyIn}" for money in`;
    if (field === 'balance' && mapping.balance)
      return `${words}, ${mapping.balance === 'after' ? 'after' : 'before'} each transaction`;
    return words;
  });
  if (mapping.accountLine !== null)
    parts.push(`Account: line ${mapping.accountLine} above the table`);
  parts.push(`Dates written ${mapping.dateFormat}`);
  return parts;
}

export function previewRowTitle(row: BankImportLayoutPreviewRow) {
  return row.description || row.counterparty || 'Transaction';
}

export function dateCheckCopy({written, date}: {written: string; date: string}) {
  const read = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
  return `${written} was read as ${read}`;
}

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
