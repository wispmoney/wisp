export const paymentsLabel = (count: number) =>
  `${count.toLocaleString()} ${count === 1 ? 'payment' : 'payments'}`;
