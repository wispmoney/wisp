import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';

import type {NavBadge} from './nav-item';

export function useNavBadges() {
  const {reviewCounts} = useGetBankTransactionReviewCounts();
  const review = reviewCounts?.uncategorized ?? 0;
  return (to: string): NavBadge | null => {
    if (to === '/transactions' && review > 0)
      return {count: review, label: `${review} uncategorized`};
    return null;
  };
}
