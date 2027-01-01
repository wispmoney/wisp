const EUROS = new Intl.NumberFormat('en', {
  style: 'currency',
  currency: 'EUR',
  trailingZeroDisplay: 'stripIfInteger',
});

export const inEuros = (amount: number) => EUROS.format(amount);

export const FREE = {
  month: 0,
  statementFiles: ['CSV', 'Excel', 'CAMT.053', 'MT940', 'OFX'],
};

export const PLUS = {
  month: 5.99,
  year: 59.99,
  banksIncluded: 3,
  furtherBank: {month: 2, year: 20},
};

export const IN_SHORT = 'Import statement files for free, or sync your bank with Plus.';
