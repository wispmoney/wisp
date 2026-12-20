import type {BankConnection, BankImportDoubtfulRow, BankImportSummary} from '@wisp/contracts';

import {MOCK_CONNECTION} from './bank-connection.data';

let next = 0x600;

export function bankImport(
  accountId: string,
  fields: Partial<BankImportSummary> = {},
): BankImportSummary {
  next += 1;
  return {
    id: `00000000-0000-4000-8000-000000000${next.toString(16)}`,
    bankId: null,
    format: 'camt053',
    layout: null,
    filesCount: 1,
    rowsParsed: 31,
    rowsAdded: 31,
    rowsAlreadyPresent: 0,
    rowsMatchedByReference: 0,
    rowsMatchedByBalance: 0,
    rowsMatchedByDate: 0,
    rowsDoubtful: 0,
    rowsNotInBank: 0,
    rowsRemovedBySync: 0,
    dateFrom: '2026-10-01',
    dateTo: '2026-11-20',
    accounts: [
      {id: accountId, name: null, currency: 'EUR', created: false, removedWithImport: false},
    ],
    accountsWithoutBalance: [],
    statementGaps: [],
    createdAt: new Date().toISOString(),
    ...fields,
  };
}

export function importedFiles(bankAccounts: BankConnection['bankAccounts']): BankConnection {
  return {
    ...MOCK_CONNECTION,
    id: '00000000-0000-4000-8000-000000000400',
    provider: 'file',
    aspspName: 'Imported files',
    aspspCountry: 'ZZ',
    consentValidUntil: null,
    lastSyncedAt: null,
    lastSuccessfulSyncAt: null,
    nextSyncAt: null,
    syncStatus: 'IDLE',
    bankAccounts,
  };
}

export function doubtfulRow(
  id: string,
  description: string,
  amount: string,
  candidates: BankImportDoubtfulRow['candidates'],
  importedTransactionId: string | null = null,
): BankImportDoubtfulRow {
  return {
    id,
    bankAccountId: MOCK_CONNECTION.bankAccounts[0].id,
    importedTransactionId,
    row: {
      bookingDate: '2026-10-01',
      valueDate: '2026-10-01',
      amount,
      currency: 'EUR',
      balanceAfter: null,
      bankReference: null,
      counterpartyName: null,
      description,
      remittanceInformation: null,
    },
    candidates,
  };
}

export function candidate(id: string, description: string, amount: string, date = '2026-10-01') {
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
