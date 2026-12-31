const EUROS = new Intl.NumberFormat('en', {
  style: 'currency',
  currency: 'EUR',
  trailingZeroDisplay: 'stripIfInteger',
});

export const inEuros = (amount: number) => EUROS.format(amount);

export const PLUS = {
  month: 5.99,
  year: 59.99,
  banksIncluded: 3,
  furtherBank: {month: 2, year: 20},
};
