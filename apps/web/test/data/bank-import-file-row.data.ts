import type {BankImportFileRow} from '@wisp/contracts';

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
