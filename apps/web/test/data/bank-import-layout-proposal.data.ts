import type {BankImportLayoutProposal} from '@wisp/contracts';

export function layoutProposal(
  fields: Partial<BankImportLayoutProposal> = {},
): BankImportLayoutProposal {
  const row = (date: string, amount: string, counterparty: string, description: string) => ({
    date,
    amount,
    currency: 'EUR',
    counterparty,
    description,
    balanceAfter: null,
  });
  return {
    id: '00000000-0000-4000-8000-000000000701',
    expiresAt: '2026-11-12T10:00:00.000Z',
    bankName: 'Example Bank',
    currencyNeeded: false,
    defaultCurrency: 'EUR',
    mapping: {
      columns: [
        {field: 'date', column: 1, header: 'Buchungstag'},
        {field: 'moneyOut', column: 5, header: 'Soll'},
        {field: 'moneyIn', column: 6, header: 'Haben'},
        {field: 'currency', column: 7, header: 'Währung'},
        {field: 'counterparty', column: 3, header: 'Auftraggeber/Empfänger'},
        {field: 'description', column: 4, header: 'Verwendungszweck'},
      ],
      amount: 'debitCredit',
      direction: null,
      balance: null,
      accountLine: 2,
      dateFormat: 'DD.MM.YYYY',
    },
    fileColumns: [
      {column: 1, header: 'Buchungstag', example: '02.03.2026'},
      {column: 2, header: 'Valuta', example: '02.03.2026'},
      {column: 3, header: 'Auftraggeber/Empfänger', example: 'Example Shop GmbH'},
      {column: 4, header: 'Verwendungszweck', example: 'Card payment Example Shop'},
      {column: 5, header: 'Soll', example: '12,50'},
      {column: 6, header: 'Haben', example: '2.500,00'},
      {column: 7, header: 'Währung', example: 'EUR'},
    ],
    dateExample: {written: '02.03.2026', date: '2026-03-02'},
    dateCheck: null,
    endCheck: null,
    preview: {
      rowCount: 9,
      dateFrom: '2026-03-02',
      dateTo: '2026-03-10',
      firstRows: [
        row('2026-03-02', '-12.50', 'Example Shop GmbH', 'Card payment Example Shop'),
        row('2026-03-03', '-850.00', 'Example Lettings GmbH', 'Rent March'),
        row('2026-03-04', '2500.00', 'Example Employer AG', 'Salary March'),
        row('2026-03-05', '-39.99', 'Example Shop GmbH', 'Card payment Example Shop'),
        row('2026-03-06', '-4.20', 'Example Cafe', 'Coffee'),
      ],
      lastRows: [
        row('2026-03-09', '-18.00', 'Example Cinema', 'Tickets'),
        row('2026-03-10', '45.00', 'Jan Example', 'Dinner share'),
      ],
      totals: [{currency: 'EUR', moneyIn: '2545.00', moneyOut: '944.69'}],
      accounts: ['DE89370400440532013000'],
    },
    ...fields,
  };
}
