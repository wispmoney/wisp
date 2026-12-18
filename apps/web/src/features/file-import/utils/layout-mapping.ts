import {
  type BankImportLayoutField,
  type BankImportLayoutMapping,
  type BankImportLayoutPreviewRow,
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

/** A field read on rows of one direction only, as payer and payee columns are. */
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

/** `Wisp read 03/04/2026 as 3 April 2026`: the date check of a file whose dates read both ways. */
export function dateCheckCopy({written, date}: {written: string; date: string}) {
  const read = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
  return `Wisp read ${written} as ${read}`;
}

/** The bank choice that reveals a field for a bank Wisp does not list; no bank name holds a control character. */
export const OTHER_BANK = '\u0000other';

export function guessedBankChoice(guess: string | null, banks: readonly string[]): string {
  if (!guess?.trim()) return '';
  return banks.find((bank) => bankNameKey(bank) === bankNameKey(guess)) ?? OTHER_BANK;
}
