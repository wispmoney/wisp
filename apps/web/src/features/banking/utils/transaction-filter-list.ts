import {countLabel} from '@/utils/counts';

export function showTransactionsLabel(total: number | undefined) {
  if (total === undefined) return 'Show transactions';
  return `Show ${countLabel(total, 'transaction')}`;
}
