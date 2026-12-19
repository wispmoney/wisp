export function showTransactionsLabel(total: number | undefined) {
  if (total === undefined) return 'Show transactions';
  return `Show ${total.toLocaleString()} ${total === 1 ? 'transaction' : 'transactions'}`;
}
