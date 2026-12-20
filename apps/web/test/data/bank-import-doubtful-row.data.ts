import type {
  BankImportDoubtfulCandidate,
  BankImportDoubtfulRow,
  BankImportFileRow,
} from '@wisp/contracts';

export function fileRow({
  date,
  amount,
  description,
}: {
  date: string;
  amount: string;
  description: string;
}): BankImportFileRow {
  return {
    bookingDate: date,
    valueDate: date,
    amount,
    currency: 'EUR',
    balanceAfter: null,
    bankReference: null,
    counterpartyName: null,
    description,
    remittanceInformation: null,
  };
}

export function doubtfulRow({
  importedTransactionId = null,
  ...row
}: Omit<BankImportDoubtfulRow, 'importedTransactionId'> & {
  importedTransactionId?: string | null;
}): BankImportDoubtfulRow {
  return {...row, importedTransactionId};
}

export function candidate({
  id,
  date,
  amount,
  description,
}: {
  id: string;
  date: string;
  amount: string;
  description: string;
}): BankImportDoubtfulCandidate {
  return {
    id,
    transactionDate: date,
    bookingDate: date,
    valueDate: date,
    amount,
    currency: 'EUR',
    displayDescription: description,
    counterpartyName: null,
  };
}
