import {useBanksToCheck} from '@/features/banking/api/use-banks-to-check';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';

import type {NavBadge} from './nav-item';

export function useNavBadges() {
  const {reviewCounts} = useGetBankTransactionReviewCounts();
  const review = reviewCounts?.uncategorized ?? 0;
  const banksToCheck = useBanksToCheck();
  return (to: string): NavBadge | null => {
    if (to === '/transactions' && review > 0)
      return {count: review, label: `${review} uncategorized`};
    if (to === '/accounts' && banksToCheck) return {count: null, label: banksToCheck};
    return null;
  };
}
