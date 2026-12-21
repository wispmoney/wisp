import type {BankImportDoubtfulCandidate} from '@wisp/contracts';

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
