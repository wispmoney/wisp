import {countLabel} from '@/utils/count-label';

export function showTransactionsLabel(total: number | undefined) {
  if (total === undefined) return 'Show transactions';
  return `Show ${countLabel(total, 'transaction')}`;
}
